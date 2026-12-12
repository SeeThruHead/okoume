import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { Entry, textOrEmpty } from "../domain/Desired.ts"
import * as FileMode from "../domain/FileMode.ts"
import * as HomePath from "../domain/HomePath.ts"
import { layerName } from "../domain/Ids.ts"
import { files } from "./Compose.ts"
import { Loaded, type Ranked } from "./Loaded.ts"

const path = HomePath.make(".config/app.conf")

const encoder = new TextEncoder()

const fromLayer =
  (rank: number) =>
  (item: Loaded): Ranked => ({ layer: layerName(`layer-${rank}`), rank, item })

const whole = (text: string) =>
  Loaded.Place({ path, entry: Entry.File({ bytes: encoder.encode(text), mode: FileMode.regular }) })

const piece = (order: number, text: string) => Loaded.Piece({ path, order, text, mode: undefined })

const composedText = (contributions: ReadonlyArray<Ranked>) =>
  Effect.map(files(contributions), (desired) => textOrEmpty(desired.get(path)))

describe("files", () => {
  it.effect("gives a path the whole file from the highest layer", () =>
    Effect.gen(function* () {
      const text = yield* composedText([fromLayer(1)(whole("high")), fromLayer(0)(whole("low"))])

      expect(text).toBe("high")
    })
  )

  it.effect("fails when one layer places the same path twice", () =>
    Effect.gen(function* () {
      const clash = yield* Effect.flip(files([fromLayer(0)(whole("a")), fromLayer(0)(whole("b"))]))

      expect(clash._tag).toBe("CompositionClash")
    })
  )

  it.effect("fails when a whole file lands on fragments", () =>
    Effect.gen(function* () {
      const clash = yield* Effect.flip(files([fromLayer(0)(piece(10, "a")), fromLayer(1)(whole("b"))]))

      expect(clash.reason).toBe("a whole file over fragments")
    })
  )

  it.effect("joins fragments by order, then by layer", () =>
    Effect.gen(function* () {
      const text = yield* composedText([
        fromLayer(1)(piece(10, "class line")),
        fromLayer(0)(piece(20, "base tail")),
        fromLayer(0)(piece(10, "base head"))
      ])

      expect(text).toBe("base head\nclass line\nbase tail\n")
    })
  )

  it.effect("adds nothing for an empty fragment", () =>
    Effect.gen(function* () {
      const text = yield* composedText([
        fromLayer(0)(piece(10, "a\n")),
        fromLayer(0)(piece(20, "")),
        fromLayer(0)(piece(30, "b"))
      ])

      expect(text).toBe("a\nb\n")
    })
  )

  it.effect("drops a path a higher layer removes", () =>
    Effect.gen(function* () {
      const desired = yield* files([fromLayer(0)(whole("a")), fromLayer(1)(Loaded.Remove({ path }))])

      expect(desired.has(path)).toBe(false)
    })
  )
})
