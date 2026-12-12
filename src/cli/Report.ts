import { Array, Option, String } from "effect"
import type { ApplyResult } from "../apply/Applier.ts"
import { Entry, type FileEntry, type LinkEntry } from "../domain/Desired.ts"
import { Actual } from "../home/HomeFiles.ts"
import { Change, changesSomething, type Found, type Wanted } from "../plan/Plan.ts"
import { diffLines, render as renderDiff } from "./LineDiff.ts"

const decoder = new TextDecoder()

const contextLines = 2

export const changing = (changes: ReadonlyArray<Change>) => Array.filter(changes, changesSomething)

const line = Change.$match({
  Create: ({ path }) => `create  ${path}`,
  Update: ({ path }) => `update  ${path}`,
  Remove: ({ path }) => `remove  ${path}`,
  Keep: ({ path }) => `keep    ${path}`,
  Forget: ({ path }) => `forget  ${path}`,
  Drift: ({ path, reason }) => `drift   ${path}: ${reason}`
})

const linesOnDisk = Actual.$match({
  File: ({ bytes }) => String.split(decoder.decode(bytes), "\n"),
  Link: ({ target }) => [`(link to ${target})`],
  Directory: () => ["(a directory)"]
})

const linesWanted = (entry: FileEntry | LinkEntry) =>
  Entry.$match(entry, {
    File: ({ bytes }) => String.split(decoder.decode(bytes), "\n"),
    Link: ({ target }) => [`(link to ${target})`],
    Merge: () => []
  })

const differenceOf = (found: Found, wanted: Option.Option<Wanted>): ReadonlyArray<string> =>
  Option.match(wanted, {
    onNone: () => [],
    onSome: ({ entry }) =>
      Array.map(
        renderDiff(diffLines({ before: linesOnDisk(found.actual), after: linesWanted(entry) }), contextLines),
        (diffLine) => `    ${diffLine}`
      )
  })

const withDifference = Change.$match({
  Create: (change) => [line(change)],
  Update: (change) => [line(change), ...differenceOf(change.found, Option.some(change.wanted))],
  Remove: (change) => [line(change)],
  Keep: (change) => [line(change)],
  Forget: (change) => [line(change)],
  Drift: (change) => [line(change), ...differenceOf(change.found, change.wanted)]
})

export const render = (changes: ReadonlyArray<Change>, options: { readonly diff: boolean }) => {
  const shown = changing(changes)

  if (shown.length === 0) return "Nothing to change."

  const body = options.diff ? Array.flatMap(shown, withDifference) : Array.map(shown, line)

  return [...body, "", `${shown.length} of ${changes.length} paths would change.`].join("\n")
}

export const applied = (outcome: ApplyResult) =>
  [
    `Wrote ${outcome.written}, removed ${outcome.removed}.`,
    ...Array.map(outcome.drifted, line),
    ...(outcome.drifted.length > 0 ? [`${outcome.drifted.length} paths left alone because they drifted.`] : [])
  ].join("\n")
