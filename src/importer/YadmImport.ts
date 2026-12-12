import { Array, type Data, Effect, FileSystem, Order, Path, Schema } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import * as Toml from "smol-toml"
import type { LayerName } from "../domain/Ids.ts"
import * as LayerDraft from "./LayerDraft.ts"
import * as ManifestParts from "./ManifestParts.ts"
import { agentsAssembly, settingsMerge, yadmPermissions } from "./SetupPorts.ts"
import {
  alternate,
  isAlternate,
  leftOutNames,
  machineOf,
  overlaysOf,
  parseListing,
  type Tracked
} from "./YadmLayout.ts"

export class ImportFailed extends Schema.TaggedError<ImportFailed, { readonly brand: unique symbol }>()(
  "ImportFailed",
  { reason: Schema.String, cause: Schema.Defect() }
) {
  override get message() {
    return `import failed: ${this.reason}`
  }
}

const RetiredKeys = Schema.fromJsonString(Schema.Array(Schema.Array(Schema.String)))

const failed = (reason: string) => (cause: unknown) => new ImportFailed({ reason, cause })

export const importYadm = Effect.fn("YadmImport.importYadm")(function* (options: {
  readonly repo: string
  readonly out: string
  readonly machines: ReadonlyArray<string>
}) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const inRepo = (relative: string) => path.join(options.repo, relative)
  const inLayer = (layer: LayerName, relative: string) => path.join(options.out, "layers", layer, relative)

  const readRepo = (relative: string) =>
    fs.readFileString(inRepo(relative)).pipe(Effect.mapError(failed(`read ${relative}`)))

  const listing = yield* spawner
    .string(ChildProcess.make("git", ["-C", options.repo, "ls-files", "-s", "-z"]))
    .pipe(Effect.mapError(failed("git ls-files")))

  const tracked = parseListing(listing)
  const byPath = new Map(Array.map(tracked, (file) => [file.path, file] as const))

  const additionsOf = Effect.fnUntraced(function* (file: Tracked) {
    if (!isAlternate(file.path)) return [LayerDraft.plainFile(file)]

    const alt = yield* Effect.fromResult(alternate(file.path)).pipe(Effect.mapError(failed("alternate")))

    if (!alt.template) return [LayerDraft.alternateFile({ alt, file })]

    const text = yield* readRepo(file.path)

    return yield* Effect.fromResult(LayerDraft.templateFile({ alt, file, text, byPath })).pipe(
      Effect.mapError(failed("template"))
    )
  })

  const drafts = LayerDraft.fold(Array.flatten(yield* Effect.forEach(tracked, additionsOf)))
  const overlays = overlaysOf(tracked)

  const overlaysWithLeftOut = Array.filter(overlays, (overlay) =>
    byPath.has(`.agents/overlays/${overlay}/skills-left-out.txt`)
  )

  const leftOut = new Map(
    yield* Effect.forEach(overlaysWithLeftOut, (overlay) =>
      Effect.map(
        readRepo(`.agents/overlays/${overlay}/skills-left-out.txt`),
        (text) => [overlay, leftOutNames(text)] as const
      )
    )
  )

  const retire = byPath.has(".claude/settings.retired.json")
    ? yield* Effect.flatMap(readRepo(".claude/settings.retired.json"), (text) =>
        Schema.decodeEffect(RetiredKeys)(text).pipe(Effect.mapError(failed("settings.retired.json")))
      )
    : []

  const ports = ManifestParts.combineByLayer([
    yadmPermissions,
    ...(byPath.has(".agents/utils/assemble.sh") ? [agentsAssembly({ overlays, leftOut })] : []),
    ...(byPath.has(".config/yadm/merge-settings.sh") ? [settingsMerge(retire)] : [])
  ])

  const layerNames = Array.dedupe([...drafts.keys(), ...ports.keys()])

  const writeExact = Effect.fnUntraced(function* (
    target: string,
    copy: Data.TaggedEnum.Value<LayerDraft.Copy, "Exact">
  ) {
    if (copy.isLink) return yield* fs.symlink(yield* fs.readLink(inRepo(copy.from)), target)

    yield* fs.copyFile(inRepo(copy.from), target)
    yield* fs.chmod(target, copy.executable ? 0o755 : 0o644)
  })

  const writeCopy = (layer: LayerName) =>
    Effect.fnUntraced(function* (copy: LayerDraft.Copy) {
      const target = inLayer(layer, copy.to)

      yield* fs.makeDirectory(path.dirname(target), { recursive: true })
      yield* LayerDraft.Copy.$match(copy, {
        Exact: (exact) => writeExact(target, exact),
        Resolved: ({ from }) => Effect.flatMap(fs.readFile(inRepo(from)), (bytes) => fs.writeFile(target, bytes))
      })
    })

  const writeLayer = Effect.fnUntraced(function* (layer: LayerName) {
    const draft = drafts.get(layer) ?? LayerDraft.empty
    const manifest = LayerDraft.toManifest({ draft, parts: ports.get(layer) ?? ManifestParts.empty })

    yield* Effect.forEach(
      Array.dedupeWith(draft.copies, (left, right) => left.to === right.to),
      writeCopy(layer),
      { discard: true }
    )
    yield* fs.makeDirectory(inLayer(layer, ""), { recursive: true })
    yield* fs.writeFileString(inLayer(layer, "layer.toml"), Toml.stringify(manifest))
  })

  yield* Effect.forEach(layerNames, (layer) => writeLayer(layer).pipe(Effect.mapError(failed(`write layer ${layer}`))))

  const existing = new Set(layerNames)
  const machines = Array.map(options.machines, (spec) => machineOf(spec, existing))

  yield* fs
    .makeDirectory(path.join(options.out, "machines"), { recursive: true })
    .pipe(Effect.mapError(failed("machines dir")))
  yield* Effect.forEach(machines, ({ name, layers }) =>
    fs
      .writeFileString(path.join(options.out, "machines", `${name}.toml`), Toml.stringify({ layers }))
      .pipe(Effect.mapError(failed(`write machine ${name}`)))
  )

  return [
    `Imported ${tracked.length} tracked files into ${layerNames.length} layers: ${Array.sort(layerNames, Order.String).join(", ")}.`,
    ...Array.map(machines, ({ name, layers }) => `machine ${name}: ${layers.join(" < ")}`)
  ].join("\n")
})
