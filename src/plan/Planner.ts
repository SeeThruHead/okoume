import { Array, Context, type Data, Effect, Layer, Option, Order } from "effect"
import { Digest } from "effect/crypto"
import { type Entry, type FileEntry, type LinkEntry, Entry as EntryCases } from "../domain/Desired.ts"
import type { HomePath } from "../domain/HomePath.ts"
import { type BuildError, DesiredState } from "../desired/DesiredState.ts"
import { Actual, HomeFiles, type HomeWriteFailed } from "../home/HomeFiles.ts"
import { type Applied, Journal, type JournalRepoError, makeFingerprint } from "../journal/Journal.ts"
import * as MergedJson from "./MergedJson.ts"
import { type Change, decide, type Found, type Wanted } from "./Plan.ts"

export type PlanError = BuildError | HomeWriteFailed | JournalRepoError

export type MachinePlan = { readonly changes: ReadonlyArray<Change>; readonly journal: Applied }

export class Planner extends Context.Service<Planner, { readonly plan: Effect.Effect<MachinePlan, PlanError> }>()(
  "okoume/plan/Planner"
) {
  static readonly layer = Layer.effect(
    Planner,
    Effect.gen(function* () {
      const desiredState = yield* DesiredState
      const home = yield* HomeFiles
      const journal = yield* Journal
      const digest = yield* Digest.Digest

      const ofFile = (bytes: Uint8Array, mode: number) =>
        Effect.map(digest.digestHex(Digest.sha256, bytes), (hex) => makeFingerprint(`file:${mode.toString(8)}:${hex}`))

      const ofLink = (target: string) => Effect.succeed(makeFingerprint(`link:${target}`))

      const ofEntry = (entry: FileEntry | LinkEntry) =>
        EntryCases.$match(entry, {
          File: ({ bytes, mode }) => ofFile(bytes, mode),
          Link: ({ target }) => ofLink(target),
          Merge: () => Effect.die("a merge is resolved before it is fingerprinted")
        })

      const ofActual = Actual.$match({
        File: ({ bytes, mode }) => ofFile(bytes, mode),
        Link: ({ target }) => ofLink(target),
        Directory: () => Effect.succeed(makeFingerprint("directory"))
      })

      const writableEntry = (entry: Entry, live: Option.Option<Actual>): FileEntry | LinkEntry =>
        EntryCases.$match(entry, {
          File: (file) => file,
          Link: (link) => link,
          Merge: (merge) => MergedJson.resolve({ live, ...merge })
        })

      const wantedOf = (entry: Entry, live: Option.Option<Actual>) => {
        const writable = writableEntry(entry, live)

        return Effect.map(ofEntry(writable), (fingerprint): Wanted => ({
          entry: writable,
          fingerprint,
          appOwned: EntryCases.$is("Merge")(entry)
        }))
      }

      const linkReaches = Effect.fnUntraced(function* (link: Data.TaggedEnum.Value<Actual, "Link">) {
        const furtherLinks = Array.map(link.further, (target) => makeFingerprint(`link:${target}`))

        const fileAtEnd = yield* Effect.transposeOption(
          Option.map(link.pointsAt, ({ bytes, mode }) => ofFile(bytes, mode))
        )

        return [...furtherLinks, ...Option.toArray(fileAtEnd)]
      })

      const reachesOf = Actual.$match({
        File: ({ bytes, mode }) => Effect.map(ofFile(bytes, mode), Array.of),
        Link: linkReaches,
        Directory: () => Effect.succeed([])
      })

      const foundOf = Effect.fnUntraced(function* (actual: Actual) {
        const found: Found = { actual, fingerprint: yield* ofActual(actual), reaches: yield* reachesOf(actual) }

        return found
      })

      const changeFor = Effect.fnUntraced(function* (options: {
        readonly path: HomePath
        readonly desired: ReadonlyMap<HomePath, Entry>
        readonly applied: Applied
      }) {
        const actual = yield* home.read(options.path)
        const found = yield* Effect.transposeOption(Option.map(actual, foundOf))
        const entry = Option.fromNullishOr(options.desired.get(options.path))

        const wanted = yield* Effect.transposeOption(
          Option.map(entry, (desiredEntry) => wantedOf(desiredEntry, actual))
        )

        return decide({
          path: options.path,
          wanted,
          found,
          journal: Option.fromNullishOr(options.applied.get(options.path))
        })
      })

      const plan = Effect.gen(function* () {
        const desired = yield* desiredState.build
        const applied = yield* journal.load
        const paths = Array.sort(Array.dedupe([...desired.keys(), ...applied.keys()]), Order.String)

        const changes = yield* Effect.forEach(paths, (path) => changeFor({ path, desired, applied }), {
          concurrency: 16
        })

        return { changes, journal: applied }
      }).pipe(Effect.withSpan("Planner.plan"))

      return Planner.of({ plan })
    })
  )
}
