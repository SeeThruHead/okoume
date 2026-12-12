import { Array, Context, Effect, Layer, Option, Schema } from "effect"
import { complete, type CompositionClash, files } from "../compose/Compose.ts"
import { Loaded, ranked } from "../compose/Loaded.ts"
import {
  appliesTo,
  type FileContribution,
  type FragmentContribution,
  type GeneratedContribution,
  type MergedContribution,
  type MirrorContribution
} from "../domain/Contribution.ts"
import { type DesiredFiles, Entry, textOrEmpty, withMode, withPrivateDirectories } from "../domain/Desired.ts"
import * as FileMode from "../domain/FileMode.ts"
import * as HomePath from "../domain/HomePath.ts"
import type { LayerName } from "../domain/Ids.ts"
import {
  contextOf,
  type Context as TemplateContext,
  type LayerManifest,
  privateDirectories
} from "../domain/Manifest.ts"
import * as Source from "../domain/Source.ts"
import * as RuleIndex from "../generators/RuleIndex.ts"
import { type LayerMissing, LayerStore, type ManifestInvalid } from "../layers/LayerStore.ts"
import { Machine } from "../machine/Machine.ts"

export class TemplateHoleUnfilled extends Schema.TaggedError<TemplateHoleUnfilled, { readonly brand: unique symbol }>()(
  "TemplateHoleUnfilled",
  { layer: Schema.String, path: Schema.String, holes: Schema.Array(Schema.String) }
) {
  override get message() {
    return `${this.path} in layer ${this.layer} uses ${this.holes.join(", ")}, which no layer provides`
  }
}

export class SourceNotAllowed extends Schema.TaggedError<SourceNotAllowed, { readonly brand: unique symbol }>()(
  "SourceNotAllowed",
  { layer: Schema.String, path: Schema.String, reason: Schema.String }
) {
  override get message() {
    return `${this.path} in layer ${this.layer}: ${this.reason}`
  }
}

export type BuildError =
  | CompositionClash
  | LayerMissing
  | ManifestInvalid
  | Schema.SchemaError
  | SourceNotAllowed
  | TemplateHoleUnfilled

type LayerInMachine = { readonly name: LayerName; readonly rank: number; readonly manifest: LayerManifest }

type Scope = {
  readonly layer: LayerInMachine
  readonly context: TemplateContext
  readonly present: ReadonlySet<LayerName>
}

type Sourced = { readonly scope: Scope; readonly path: string; readonly source: Source.Source }

const encoder = new TextEncoder()

const decodeJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json))

export class DesiredState extends Context.Service<
  DesiredState,
  { readonly build: Effect.Effect<DesiredFiles, BuildError> }
>()("okoume/desired/DesiredState") {
  static readonly layer = Layer.effect(
    DesiredState,
    Effect.gen(function* () {
      const store = yield* LayerStore
      const machine = yield* Machine

      const sourceText = ({ scope, path, source }: Sourced): Effect.Effect<string, LayerMissing | SourceNotAllowed> =>
        Source.match(source, {
          text: (text) => Effect.succeed(text),
          output: () =>
            Effect.fail(
              new SourceNotAllowed({ layer: scope.layer.name, path, reason: "an output source works only in merged" })
            ),
          content: (content) => Effect.map(store.read(scope.layer.name, content), textOrEmpty)
        })

      const filled = Effect.fnUntraced(function* (options: Sourced & { readonly template: boolean | undefined }) {
        const raw = yield* sourceText(options)

        if (options.template !== true) return raw

        const unfilled = Array.filter(Source.holes(raw), (hole) => !Object.hasOwn(options.scope.context, hole))

        if (unfilled.length > 0) {
          return yield* new TemplateHoleUnfilled({
            layer: options.scope.layer.name,
            path: options.path,
            holes: unfilled
          })
        }

        return Source.fill(raw, options.scope.context)
      })

      const mirrored = (scope: Scope) => (mirror: MirrorContribution) =>
        Effect.flatMap(store.list(scope.layer.name, mirror.from), (leaves) =>
          Effect.forEach(leaves, (leaf) =>
            Effect.map(store.read(scope.layer.name, `${mirror.from}/${leaf}`), (entry) =>
              Loaded.Place({ path: HomePath.join(mirror.to ?? "", leaf), entry })
            )
          )
        )

      const placedFile = (scope: Scope) =>
        Effect.fnUntraced(function* (file: FileContribution) {
          const verbatim = Option.filter(Source.contentPath(file.source), () => file.template !== true)

          const entry = yield* Option.match(verbatim, {
            onSome: (path) => store.read(scope.layer.name, path),
            onNone: () =>
              Effect.map(filled({ scope, path: file.path, source: file.source, template: file.template }), (text) =>
                Entry.File({ bytes: encoder.encode(text), mode: file.mode ?? FileMode.regular })
              )
          })

          return Loaded.Place({ path: file.path, entry: file.mode === undefined ? entry : withMode(entry, file.mode) })
        })

      const piece = (scope: Scope) => (fragment: FragmentContribution) =>
        Effect.map(
          filled({ scope, path: fragment.path, source: fragment.source, template: fragment.template }),
          (text) => Loaded.Piece({ path: fragment.path, order: fragment.order, text, mode: fragment.mode })
        )

      const fileLevel = Effect.fnUntraced(function* (scope: Scope) {
        const manifest = scope.layer.manifest
        const applies = appliesTo(scope.present)
        const mirrors = yield* Effect.forEach(Array.filter(manifest.mirror ?? [], applies), mirrored(scope))
        const placed = yield* Effect.forEach(Array.filter(manifest.file ?? [], applies), placedFile(scope))
        const pieces = yield* Effect.forEach(Array.filter(manifest.fragment ?? [], applies), piece(scope))

        const links = Array.map(Array.filter(manifest.link ?? [], applies), (link) =>
          Loaded.Place({ path: link.path, entry: Entry.Link({ target: link.target }) })
        )

        const removes = Array.map(Array.filter(manifest.remove ?? [], applies), (remove) =>
          Loaded.Remove({ path: remove.path })
        )

        const trees = Array.map(Array.filter(manifest.tree ?? [], applies), (tree) =>
          Loaded.Tree({ path: tree.path, from: tree.from })
        )

        return Array.map(
          [...Array.flatten(mirrors), ...placed, ...links, ...pieces, ...removes, ...trees],
          ranked(scope.layer)
        )
      })

      const patchJson = (options: Sourced & { readonly composed: DesiredFiles }) =>
        Effect.flatMap(
          Source.match(options.source, {
            output: (path) => Effect.succeed(textOrEmpty(options.composed.get(path)) || "{}"),
            text: (text) => Effect.succeed(text),
            content: () => sourceText(options)
          }),
          decodeJson
        )

      const mergeItem =
        (options: { readonly scope: Scope; readonly composed: DesiredFiles }) => (merged: MergedContribution) =>
          Effect.map(
            Effect.forEach(merged.patches, (source) => patchJson({ ...options, path: merged.path, source })),
            (patches) => Loaded.Merge({ path: merged.path, patches, retire: merged.retire ?? [] })
          )

      const generateItem = (scope: Scope) => (generated: GeneratedContribution) =>
        Effect.map(sourceText({ scope, path: generated.path, source: generated.header }), (header) =>
          Loaded.Generate({
            path: generated.path,
            generate: (desired) =>
              RuleIndex.render({
                header: Source.fill(header, scope.context),
                row: generated.row,
                directory: generated.directory,
                desired
              })
          })
        )

      const laterLevel = Effect.fnUntraced(function* (options: {
        readonly scope: Scope
        readonly composed: DesiredFiles
      }) {
        const manifest = options.scope.layer.manifest
        const applies = appliesTo(options.scope.present)
        const merges = yield* Effect.forEach(Array.filter(manifest.merged ?? [], applies), mergeItem(options))

        const generated = yield* Effect.forEach(
          Array.filter(manifest.generated ?? [], applies),
          generateItem(options.scope)
        )

        return Array.map([...merges, ...generated], ranked(options.scope.layer))
      })

      const layersOfMachine = Effect.gen(function* () {
        const machineManifest = yield* store.machine(machine.name)

        const layers = yield* Effect.forEach(machineManifest.layers, (name, rank) =>
          Effect.map(store.manifest(name), (manifest): LayerInMachine => ({ name, rank, manifest }))
        )

        return { layers, machineManifest }
      })

      const build = Effect.gen(function* () {
        const { layers, machineManifest } = yield* layersOfMachine
        const manifests = Array.map(layers, (layer) => layer.manifest)
        const present = new Set(Array.map(layers, (layer) => layer.name))
        const builtIn = { home: machine.home, user: machine.user, hostname: machine.hostname, os: machine.os }
        const context = contextOf({ builtIn, layers: manifests, machine: machineManifest })
        const scopes = Array.map(layers, (layer): Scope => ({ layer, context, present }))
        const fileContributions = Array.flatten(yield* Effect.forEach(scopes, fileLevel))
        const composed = yield* files(fileContributions)
        const later = Array.flatten(yield* Effect.forEach(scopes, (scope) => laterLevel({ scope, composed })))
        const contributions = [...fileContributions, ...later]
        const completed = yield* complete({ files: composed, contributions, home: machine.home })

        return withPrivateDirectories(completed, privateDirectories({ layers: manifests, present }))
      }).pipe(Effect.withSpan("DesiredState.build"))

      return DesiredState.of({ build })
    })
  )
}
