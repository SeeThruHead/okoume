import { describe, expect, it } from "@effect/vitest"
import { Array, Schema } from "effect"
import { DiffLine, diffLines, render } from "./LineDiff.ts"

const Lines = Schema.Array(Schema.Literals(["a", "b", "c", "d"]))

const textOf = DiffLine.$match({ Same: ({ text }) => text, Removed: ({ text }) => text, Added: ({ text }) => text })

describe("diffLines", () => {
  it.prop("rebuilds both sides from its lines", { before: Lines, after: Lines }, ({ before, after }) => {
    const lines = diffLines({ before, after })

    expect(
      Array.map(
        Array.filter(lines, (line) => !DiffLine.$is("Added")(line)),
        textOf
      )
    ).toEqual(before)
    expect(
      Array.map(
        Array.filter(lines, (line) => !DiffLine.$is("Removed")(line)),
        textOf
      )
    ).toEqual(after)
  })

  it.prop("finds nothing to change between equal sides", { same: Lines }, ({ same }) => {
    expect(Array.every(diffLines({ before: same, after: same }), DiffLine.$is("Same"))).toBe(true)
  })

  it("shows changed lines with their nearby context only", () => {
    const lines = diffLines({ before: ["1", "2", "3", "4", "5", "6"], after: ["1", "2", "3", "4", "5", "seven"] })

    expect(render(lines, 1)).toEqual(["  5", "- 6", "+ seven"])
  })
})
