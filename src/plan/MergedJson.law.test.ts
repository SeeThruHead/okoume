import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { deepMerge } from "./MergedJson.ts"

const JsonObject = Schema.Record(Schema.String, Schema.Json)

const Scalar = Schema.Union([Schema.String, Schema.Finite, Schema.Boolean, Schema.Null])

describe("deepMerge", () => {
  it.prop("has the empty object as identity on objects", { value: JsonObject }, ({ value }) => {
    expect(deepMerge({ below: {}, above: value })).toEqual(value)
    expect(deepMerge({ below: value, above: {} })).toEqual(value)
  })

  it.prop(
    "gives every key the upper patch sets to a plain value that value",
    { below: JsonObject, key: Schema.String, value: Scalar },
    ({ below, key, value }) => {
      expect(deepMerge({ below, above: { [key]: value } })).toMatchObject({ [key]: value })
    }
  )

  it.prop("keeps every key only the lower side has", { below: JsonObject, above: JsonObject }, ({ below, above }) => {
    const merged = deepMerge({ below, above })
    const onlyBelow = Object.keys(below).filter((key) => !Object.hasOwn(above, key))

    expect(merged).toMatchObject(Object.fromEntries(onlyBelow.map((key) => [key, below[key]])))
  })

  it("is not associative, so patches are always folded in layer order", () => {
    const a = { k: { x: 1 } }
    const b = { k: [] }
    const c = { k: {} }

    const leftFirst = deepMerge({ below: deepMerge({ below: a, above: b }), above: c })
    const rightFirst = deepMerge({ below: a, above: deepMerge({ below: b, above: c }) })

    expect(leftFirst).toEqual({ k: {} })
    expect(rightFirst).toEqual({ k: { x: 1 } })
  })

  it("lets the upper value win and keeps keys only the lower one has", () => {
    const merged = deepMerge({ below: { a: 1, nested: { x: 1, y: 2 } }, above: { nested: { y: 3 }, b: 2 } })

    expect(merged).toEqual({ a: 1, nested: { x: 1, y: 3 }, b: 2 })
  })
})
