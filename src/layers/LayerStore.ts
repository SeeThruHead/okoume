import { Array, Context, Effect, FileSystem, Layer, Order, Path, Schema } from "effect"
import * as Toml from "smol-toml"
import { Entry, type FileEntry, type LinkEntry } from "../domain/Desired.ts"
import * as FileMode from "../domain/FileMode.ts"
import type { LayerName, MachineName } from "../domain/Ids.ts"
import { LayerManifest, MachineManifest } from "../domain/Manifest.ts"

export class LayerMissing extends Schema.TaggedError<LayerMissing, { readonly brand: unique symbol }>()(
  "LayerMissing",
  { what: Schema.String, path: Schema.String, cause: Schema.Defect() }
) {
  override get message() {
    return `cannot read ${this.what} at ${this.path}`
  }
}

export class ManifestInvalid extends Schema.TaggedError<ManifestInvalid, { readonly brand: unique symbol }>()(
  "ManifestInvalid",
  { path: Schema.String, cause: Schema.Defect() }
) {
  override get message() {
    return `${this.path} is not a valid manifest: ${globalThis.String(this.cause)}`
  }
}

export type ContentEntry = FileEntry | LinkEntry

export class LayerStore extends Context.Service<
  LayerStore,
  {
    machine(name: MachineName): Effect.Effect<MachineManifest, LayerMissing | ManifestInvalid>
    manifest(layer: LayerName): Effect.Effect<LayerManifest, LayerMissing | ManifestInvalid>
    read(layer: LayerName, path: string): Effect.Effect<ContentEntry, LayerMissing>
    list(layer: LayerName, directory: string): Effect.Effect<ReadonlyArray<string>, LayerMissing>
  }
>()("okoume/layers/LayerStore") {
  static readonly directory = (root: string) =>
    Layer.effect(
      LayerStore,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const inLayer = (layer: LayerName, relative: string) => path.join(root, "layers", layer, relative)

        const missing = (options: { readonly what: string; readonly at: string }) => (cause: unknown) =>
          new LayerMissing({ what: options.what, path: options.at, cause })

        const readToml = Effect.fnUntraced(function* <S extends Schema.Top & { readonly DecodingServices: never }>(
          schema: S,
          at: string
        ) {
          const text = yield* fs.readFileString(at).pipe(Effect.mapError(missing({ what: "manifest", at })))

          const parsed = yield* Effect.try({
            try: () => Toml.parse(text),
            catch: (cause) => new ManifestInvalid({ path: at, cause })
          })

          return yield* Schema.decodeUnknownEffect(schema)(parsed).pipe(
            Effect.mapError((cause) => new ManifestInvalid({ path: at, cause }))
          )
        })

        const readEntry = Effect.fnUntraced(function* (absolute: string) {
          const linkStat = yield* fs.lstat(absolute)

          if (linkStat.type === "SymbolicLink") return Entry.Link({ target: yield* fs.readLink(absolute) })

          return Entry.File({ bytes: yield* fs.readFile(absolute), mode: FileMode.fromStat(linkStat.mode) })
        })

        const isLeaf = (absolute: string) => Effect.map(fs.lstat(absolute), (linkStat) => linkStat.type !== "Directory")

        const leavesUnder = Effect.fnUntraced(function* (base: string) {
          const entries = yield* fs.readDirectory(base, { recursive: true })
          const leaves = yield* Effect.filter(entries, (entry) => isLeaf(path.join(base, entry)))

          return Array.sort(leaves, Order.String)
        })

        const machine = Effect.fn("LayerStore.machine")(function* (name: MachineName) {
          return yield* readToml(MachineManifest, path.join(root, "machines", `${name}.toml`))
        })

        const manifest = Effect.fn("LayerStore.manifest")(function* (layer: LayerName) {
          return yield* readToml(LayerManifest, inLayer(layer, "layer.toml"))
        })

        const read = Effect.fn("LayerStore.read")(function* (layer: LayerName, relative: string) {
          return yield* readEntry(inLayer(layer, relative)).pipe(
            Effect.mapError(missing({ what: `content of ${layer}`, at: relative }))
          )
        })

        const list = Effect.fn("LayerStore.list")(function* (layer: LayerName, directory: string) {
          return yield* leavesUnder(inLayer(layer, directory)).pipe(
            Effect.mapError(missing({ what: `directory of ${layer}`, at: directory }))
          )
        })

        return LayerStore.of({ machine, manifest, read, list })
      })
    )
}
