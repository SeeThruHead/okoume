import { Array, Context, Effect, Layer, Predicate } from "effect"
import { HomeFiles, type HomeWriteFailed } from "../home/HomeFiles.ts"
import { Journal, type JournalRepoError } from "../journal/Journal.ts"
import { Change, journalAfter, type MachinePlan } from "../plan/index.ts"

export type ApplyResult = {
  readonly written: number
  readonly removed: number
  readonly drifted: ReadonlyArray<Change>
}

export class Applier extends Context.Service<
  Applier,
  { apply(plan: MachinePlan): Effect.Effect<ApplyResult, HomeWriteFailed | JournalRepoError> }
>()("okoume/apply/Applier") {
  static readonly layer = Layer.effect(
    Applier,
    Effect.gen(function* () {
      const home = yield* HomeFiles
      const journal = yield* Journal

      const carryOut = Change.$match({
        Create: ({ path, wanted }) => home.write(path, wanted.entry),
        Update: ({ path, wanted }) => home.write(path, wanted.entry),
        Remove: ({ path }) => home.remove(path),
        Keep: () => Effect.void,
        Forget: () => Effect.void,
        Drift: () => Effect.void
      })

      const apply = Effect.fn("Applier.apply")(function* (plan: MachinePlan) {
        yield* Effect.forEach(plan.changes, carryOut, { discard: true })
        yield* journal.save(journalAfter(plan))

        return {
          written: Array.filter(plan.changes, Predicate.or(Change.$is("Create"), Change.$is("Update"))).length,
          removed: Array.filter(plan.changes, Change.$is("Remove")).length,
          drifted: Array.filter(plan.changes, Change.$is("Drift"))
        }
      })

      return Applier.of({ apply })
    })
  )
}
