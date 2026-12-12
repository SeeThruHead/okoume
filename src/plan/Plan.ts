import { Array, Data, Option } from "effect"
import type { FileEntry, LinkEntry } from "../domain/Desired.ts"
import type { HomePath } from "../domain/HomePath.ts"
import { Actual } from "../home/HomeFiles.ts"
import type { Applied, Fingerprint } from "../journal/Journal.ts"

export type Wanted = {
  readonly entry: FileEntry | LinkEntry
  readonly fingerprint: Fingerprint
  readonly appOwned: boolean
}

export type Found = {
  readonly actual: Actual
  readonly fingerprint: Fingerprint
  readonly reaches: ReadonlyArray<Fingerprint>
}

export type Change = Data.TaggedEnum<{
  Create: { readonly path: HomePath; readonly wanted: Wanted }
  Update: { readonly path: HomePath; readonly wanted: Wanted; readonly found: Found }
  Remove: { readonly path: HomePath; readonly found: Found }
  Keep: { readonly path: HomePath; readonly wanted: Wanted }
  Forget: { readonly path: HomePath }
  Drift: {
    readonly path: HomePath
    readonly reason: string
    readonly found: Found
    readonly wanted: Option.Option<Wanted>
  }
}>

export const Change = Data.taggedEnum<Change>()

type Facts = {
  readonly path: HomePath
  readonly wanted: Option.Option<Wanted>
  readonly found: Option.Option<Found>
  readonly journal: Option.Option<Fingerprint>
}

const wroteThisVersion = (journal: Option.Option<Fingerprint>, found: Found) =>
  Option.exists(journal, (fingerprint) => fingerprint === found.fingerprint)

const replaceExisting = ({
  facts,
  wanted,
  found
}: {
  readonly facts: Facts
  readonly wanted: Wanted
  readonly found: Found
}): Change => {
  if (found.fingerprint === wanted.fingerprint) return Change.Keep({ path: facts.path, wanted })

  if (Actual.$is("Directory")(found.actual))
    return Change.Drift({ path: facts.path, reason: "a directory is in the way", found, wanted: Option.some(wanted) })

  if (wanted.appOwned) return Change.Update({ path: facts.path, wanted, found })

  if (found.reaches.includes(wanted.fingerprint)) return Change.Update({ path: facts.path, wanted, found })

  if (wroteThisVersion(facts.journal, found)) return Change.Update({ path: facts.path, wanted, found })

  if (Option.isSome(facts.journal))
    return Change.Drift({
      path: facts.path,
      reason: "changed since okoume wrote it",
      found,
      wanted: Option.some(wanted)
    })

  return Change.Drift({
    path: facts.path,
    reason: "exists and was not written by okoume",
    found,
    wanted: Option.some(wanted)
  })
}

const removeUnwanted = (facts: Facts): Change =>
  Option.match(facts.found, {
    onNone: () => Change.Forget({ path: facts.path }),
    onSome: (found) =>
      wroteThisVersion(facts.journal, found)
        ? Change.Remove({ path: facts.path, found })
        : Change.Drift({
            path: facts.path,
            reason: "no longer wanted, but changed since okoume wrote it",
            found,
            wanted: Option.none()
          })
  })

export const decide = (facts: Facts): Change =>
  Option.match(facts.wanted, {
    onNone: () => removeUnwanted(facts),
    onSome: (wanted) =>
      Option.match(facts.found, {
        onNone: () => Change.Create({ path: facts.path, wanted }),
        onSome: (found) => replaceExisting({ facts, wanted, found })
      })
  })

export const changesSomething = Change.$match({
  Create: () => true,
  Update: () => true,
  Remove: () => true,
  Keep: () => false,
  Forget: () => false,
  Drift: () => true
})

const journalEntry = (journal: Applied) =>
  Change.$match({
    Create: ({ path, wanted }): Option.Option<readonly [HomePath, Fingerprint]> =>
      Option.some([path, wanted.fingerprint]),
    Update: ({ path, wanted }) => Option.some([path, wanted.fingerprint] as const),
    Keep: ({ path, wanted }) => Option.some([path, wanted.fingerprint] as const),
    Remove: () => Option.none(),
    Forget: () => Option.none(),
    Drift: ({ path }) =>
      Option.map(Option.fromNullishOr(journal.get(path)), (fingerprint) => [path, fingerprint] as const)
  })

export const journalAfter = (plan: { readonly changes: ReadonlyArray<Change>; readonly journal: Applied }): Applied =>
  new Map(Array.getSomes(Array.map(plan.changes, journalEntry(plan.journal))))
