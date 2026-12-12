import { Context, Effect, FileSystem, Layer, Path, Schema } from "effect"
import * as HomePathModule from "../domain/HomePath.ts"
import { HomePath } from "../domain/HomePath.ts"

export const Fingerprint = Schema.String.pipe(Schema.brand("Fingerprint"))

export type Fingerprint = typeof Fingerprint.Type

const JournalFile = Schema.fromJsonString(
  Schema.Struct({ version: Schema.Literal(1), applied: Schema.Record(HomePath, Fingerprint) })
)

export type Applied = ReadonlyMap<HomePath, Fingerprint>

export class JournalRepoError extends Schema.TaggedError<JournalRepoError, { readonly brand: unique symbol }>()(
  "JournalRepoError",
  { path: Schema.String, cause: Schema.Defect() }
) {
  override get message() {
    return `the journal at ${this.path} could not be read or written: ${globalThis.String(this.cause)}`
  }
}

export class Journal extends Context.Service<
  Journal,
  {
    readonly load: Effect.Effect<Applied, JournalRepoError>
    save(applied: Applied): Effect.Effect<void, JournalRepoError>
  }
>()("okoume/journal/Journal") {
  static readonly file = (location: string) =>
    Layer.effect(
      Journal,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const failed = (cause: unknown) => new JournalRepoError({ path: location, cause })

        const readExisting = Effect.gen(function* () {
          const text = yield* fs.readFileString(location)
          const journal = yield* Schema.decodeEffect(JournalFile)(text)

          return new Map(
            Object.entries(journal.applied).map(([key, value]) => [HomePathModule.make(key), value] as const)
          )
        })

        const load = Effect.gen(function* () {
          const exists = yield* fs.exists(location)

          if (!exists) return new Map<HomePath, Fingerprint>()

          return yield* readExisting
        }).pipe(Effect.mapError(failed), Effect.withSpan("Journal.load"))

        const save = Effect.fn("Journal.save")(function* (applied: Applied) {
          const text = yield* Schema.encodeEffect(JournalFile)({ version: 1, applied: Object.fromEntries(applied) })
          yield* fs.makeDirectory(path.dirname(location), { recursive: true })
          yield* fs.writeFileString(`${location}.staged`, text)
          yield* fs.rename(`${location}.staged`, location)
        }, Effect.mapError(failed))

        return Journal.of({ load, save })
      })
    )
}

export const makeFingerprint = Schema.decodeSync(Fingerprint)
