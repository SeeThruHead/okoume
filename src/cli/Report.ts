import { Array } from "effect"
import type { ApplyResult } from "../apply/Applier.ts"
import { Change, changesSomething } from "../plan/Plan.ts"

export const changing = (changes: ReadonlyArray<Change>) => Array.filter(changes, changesSomething)

const line = Change.$match({
  Create: ({ path }) => `create  ${path}`,
  Update: ({ path }) => `update  ${path}`,
  Remove: ({ path }) => `remove  ${path}`,
  Keep: ({ path }) => `keep    ${path}`,
  Forget: ({ path }) => `forget  ${path}`,
  Drift: ({ path, reason }) => `drift   ${path}: ${reason}`
})

export const render = (changes: ReadonlyArray<Change>) => {
  const shown = changing(changes)

  if (shown.length === 0) return "Nothing to change."

  return [...Array.map(shown, line), "", `${shown.length} of ${changes.length} paths would change.`].join("\n")
}

export const applied = (outcome: ApplyResult) =>
  [
    `Wrote ${outcome.written}, removed ${outcome.removed}.`,
    ...Array.map(outcome.drifted, line),
    ...(outcome.drifted.length > 0 ? [`${outcome.drifted.length} paths left alone because they drifted.`] : [])
  ].join("\n")
