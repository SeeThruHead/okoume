import { Array, Effect } from "effect"
import { type DesiredFiles, Entry } from "../domain/Desired.ts"
import * as FileMode from "../domain/FileMode.ts"
import * as HomePath from "../domain/HomePath.ts"
import { byRank, isFileLevel, only, pathOf, type Ranked, type RankedOf } from "./Loaded.ts"
import { clash, resolve } from "./Slot.ts"

export { CompositionClash } from "./Slot.ts"

const encoder = new TextEncoder()

const treeEntries =
  (options: { readonly desired: DesiredFiles; readonly home: string }) =>
  ({ item }: RankedOf<"Tree">) =>
    Array.map(
      HomePath.namesBelow(options.desired.keys(), item.from),
      (name) =>
        [HomePath.join(item.path, name), Entry.Link({ target: `${options.home}/${item.from}/${name}` })] as const
    )

const mergeEntry = ([path, merges]: readonly [string, ReadonlyArray<RankedOf<"Merge">>]) =>
  [
    HomePath.make(path),
    Entry.Merge({
      patches: Array.flatMap(merges, ({ item }) => item.patches),
      retire: Array.flatMap(merges, ({ item }) => item.retire),
      mode: FileMode.regular
    })
  ] as const

const generatedEntry =
  (desired: DesiredFiles) =>
  ({ item, layer }: RankedOf<"Generate">) =>
    desired.has(item.path)
      ? Effect.fail(clash({ path: item.path, reason: "generated over an existing file", layers: [layer] }))
      : Effect.succeed([
          item.path,
          Entry.File({ bytes: encoder.encode(item.generate(desired)), mode: FileMode.regular })
        ] as const)

export const files = Effect.fn("Compose.files")(function* (contributions: ReadonlyArray<Ranked>) {
  const byPath = Array.groupBy(Array.filter(contributions, isFileLevel), pathOf)
  const resolved = yield* Effect.forEach(Object.entries(byPath), resolve)

  return new Map(Array.getSomes(resolved))
})

export const complete = Effect.fn("Compose.complete")(function* (options: {
  readonly files: DesiredFiles
  readonly contributions: ReadonlyArray<Ranked>
  readonly home: string
}) {
  const ranked = Array.sort(options.contributions, byRank)
  const removed = new Set(Array.map(only("Remove")(ranked), ({ item }) => item.path))
  const trees = Array.flatMap(only("Tree")(ranked), treeEntries({ desired: options.files, home: options.home }))
  const keptTrees = Array.filter(trees, ([path]) => !removed.has(path))
  const merges = Array.map(Object.entries(Array.groupBy(only("Merge")(ranked), pathOf)), mergeEntry)
  const beforeGenerated: DesiredFiles = new Map([...options.files, ...keptTrees, ...merges])
  const generated = yield* Effect.forEach(only("Generate")(ranked), generatedEntry(beforeGenerated))

  return new Map([...beforeGenerated, ...generated])
})
