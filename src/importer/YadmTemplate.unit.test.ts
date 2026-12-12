import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { layerName } from "../domain/Ids.ts"
import { layerFor } from "./YadmLayout.ts"
import { parse, Piece } from "./YadmTemplate.ts"

const base = layerName("base")

const parsed = (text: string) =>
  parse({ template: ".agents/rules/git.md##template", text, directory: ".agents/rules", layer: base, layerFor })

describe("parse", () => {
  it("puts a class block in that class's layer and an include in the current one", () => {
    const pieces = parsed(
      [
        '{% include "../base/rules/git.md" %}',
        '{% if yadm.class == "work" %}',
        '{% include "../overlays/work/rules/git.md" %}',
        "{% endif %}"
      ].join("\n")
    )

    expect(Result.getOrThrow(pieces)).toEqual([
      Piece.Include({ layer: base, path: ".agents/base/rules/git.md" }),
      Piece.Include({ layer: layerName("class/work"), path: ".agents/overlays/work/rules/git.md" })
    ])
  })

  it("rewrites the home variable and marks the literal as templated", () => {
    const pieces = Result.getOrThrow(parsed('path = "{{ env.HOME }}/bin"'))

    expect(pieces).toEqual([Piece.Literal({ layer: base, text: 'path = "{{ home }}/bin"\n', templated: true })])
  })

  it.each([
    ["else", '{% if yadm.class == "work" %}\na\n{% else %}\nb\n{% endif %}'],
    ["another variable", "{{ yadm.hostname }}"],
    ["an unterminated if", '{% if yadm.os == "Darwin" %}\na'],
    ["another condition", '{% if yadm.hostname == "x" %}\na\n{% endif %}']
  ])("refuses %s", (_, text) => {
    expect(Result.isFailure(parsed(text))).toBe(true)
  })
})
