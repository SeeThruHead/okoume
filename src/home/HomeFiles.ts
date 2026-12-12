import { Context, Data, Effect, FileSystem, Layer, Option, Path, Schema } from "effect"
import { Entry, type FileEntry, type LinkEntry } from "../domain/Desired.ts"
import * as FileMode from "../domain/FileMode.ts"
import type { HomePath } from "../domain/HomePath.ts"

export type Actual = Data.TaggedEnum<{
  File: { readonly bytes: Uint8Array; readonly mode: FileMode.FileMode }
  Link: {
    readonly target: string
    readonly further: ReadonlyArray<string>
    readonly pointsAt: Option.Option<FileContent>
  }
  Directory: {}
}>

export type FileContent = { readonly bytes: Uint8Array; readonly mode: FileMode.FileMode }

export const Actual = Data.taggedEnum<Actual>()

const maxLinkHops = 8

export class HomeWriteFailed extends Schema.TaggedError<HomeWriteFailed, { readonly brand: unique symbol }>()(
  "HomeWriteFailed",
  { path: Schema.String, action: Schema.String, cause: Schema.Defect() }
) {
  override get message() {
    return `could not ${this.action} ${this.path}: ${globalThis.String(this.cause)}`
  }
}

export class HomeFiles extends Context.Service<
  HomeFiles,
  {
    readonly root: string
    read(path: HomePath): Effect.Effect<Option.Option<Actual>, HomeWriteFailed>
    write(path: HomePath, entry: FileEntry | LinkEntry): Effect.Effect<void, HomeWriteFailed>
    remove(path: HomePath): Effect.Effect<void, HomeWriteFailed>
  }
>()("okoume/home/HomeFiles") {
  static readonly at = (root: string) =>
    Layer.effect(
      HomeFiles,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const absolute = (relative: HomePath) => path.join(root, relative)

        const failed = (relative: HomePath, action: string) => (cause: unknown) =>
          new HomeWriteFailed({ path: relative, action, cause })

        const fileBehindLink = Effect.fnUntraced(
          function* (at: string) {
            const targetStat = yield* fs.stat(at)

            if (targetStat.type !== "File") return Option.none<FileContent>()

            return Option.some({ bytes: yield* fs.readFile(at), mode: FileMode.fromStat(targetStat.mode) })
          },
          Effect.orElseSucceed(() => Option.none<FileContent>())
        )

        const linkTargetsFrom: (at: string, hopsLeft: number) => Effect.Effect<ReadonlyArray<string>> =
          Effect.fnUntraced(
            function* (at: string, hopsLeft: number) {
              if (hopsLeft === 0) return []

              const target = yield* fs.readLink(at)
              const beyond = yield* linkTargetsFrom(path.resolve(path.dirname(at), target), hopsLeft - 1)

              return [target, ...beyond]
            },
            Effect.orElseSucceed(() => [])
          )

        const readAt = Effect.fnUntraced(function* (at: string) {
          const linkStat = yield* fs.lstat(at)

          if (linkStat.type === "SymbolicLink") {
            const [target = "", ...further] = yield* linkTargetsFrom(at, maxLinkHops)

            return Actual.Link({ target, further, pointsAt: yield* fileBehindLink(at) })
          }

          if (linkStat.type === "Directory") return Actual.Directory()

          return Actual.File({ bytes: yield* fs.readFile(at), mode: FileMode.fromStat(linkStat.mode) })
        })

        const read = Effect.fn("HomeFiles.read")(function* (relative: HomePath) {
          const at = absolute(relative)
          const exists = yield* fs.exists(at).pipe(Effect.mapError(failed(relative, "check")))

          const linkExists = yield* fs.readLink(at).pipe(
            Effect.as(true),
            Effect.orElseSucceed(() => false)
          )

          if (!exists && !linkExists) return Option.none()

          return Option.some(yield* readAt(at).pipe(Effect.mapError(failed(relative, "read"))))
        })

        const replaceWith = Effect.fnUntraced(function* (at: string, entry: FileEntry | LinkEntry) {
          const staged = path.join(path.dirname(at), `.${path.basename(at)}.oku-staged`)
          yield* fs.makeDirectory(path.dirname(at), { recursive: true })
          yield* fs.remove(staged, { force: true })
          yield* Entry.$match(entry, {
            Link: ({ target }) => fs.symlink(target, staged),
            File: ({ bytes, mode }) => Effect.andThen(fs.writeFile(staged, bytes), fs.chmod(staged, mode)),
            Merge: () => Effect.void
          })
          yield* fs.rename(staged, at)
        })

        const write = Effect.fn("HomeFiles.write")(function* (relative: HomePath, entry: FileEntry | LinkEntry) {
          yield* replaceWith(absolute(relative), entry).pipe(Effect.mapError(failed(relative, "write")))
        })

        const remove = Effect.fn("HomeFiles.remove")(function* (relative: HomePath) {
          yield* fs.remove(absolute(relative), { force: true }).pipe(Effect.mapError(failed(relative, "remove")))
        })

        return HomeFiles.of({ root, read, write, remove })
      })
    )
}
