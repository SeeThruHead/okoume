import { Array, Data, Order, type Schema } from "effect"
import type { DesiredFiles, FileEntry, LinkEntry } from "../domain/Desired.ts"
import type { FileMode } from "../domain/FileMode.ts"
import type { HomePath } from "../domain/HomePath.ts"
import type { LayerName } from "../domain/Ids.ts"

export type Loaded = Data.TaggedEnum<{
  Place: { readonly path: HomePath; readonly entry: FileEntry | LinkEntry }
  Piece: { readonly path: HomePath; readonly order: number; readonly text: string; readonly mode: FileMode | undefined }
  Remove: { readonly path: HomePath }
  Tree: { readonly path: HomePath; readonly from: HomePath }
  Merge: {
    readonly path: HomePath
    readonly patches: ReadonlyArray<Schema.Json>
    readonly retire: ReadonlyArray<ReadonlyArray<string>>
  }
  Generate: { readonly path: HomePath; readonly generate: (desired: DesiredFiles) => string }
}>

export const Loaded = Data.taggedEnum<Loaded>()

export type Ranked = {
  readonly layer: LayerName
  readonly rank: number
  readonly item: Loaded
}

export type RankedOf<T extends Loaded["_tag"]> = Omit<Ranked, "item"> & {
  readonly item: Data.TaggedEnum.Value<Loaded, T>
}

export const byRank = Order.mapInput(Order.Number, (ranked: Pick<Ranked, "rank">) => ranked.rank)

export const pathOf = (ranked: Ranked) => ranked.item.path

export const isFileLevel = (ranked: Ranked) =>
  Loaded.$is("Place")(ranked.item) || Loaded.$is("Piece")(ranked.item) || Loaded.$is("Remove")(ranked.item)

export const only =
  <T extends Loaded["_tag"]>(tag: T) =>
  (contributions: ReadonlyArray<Ranked>): ReadonlyArray<RankedOf<T>> => {
    const isTag = Loaded.$is(tag)

    return Array.flatMap(contributions, ({ layer, rank, item }) => (isTag(item) ? [{ layer, rank, item }] : []))
  }

export const ranked =
  (layer: { readonly name: LayerName; readonly rank: number }) =>
  (item: Loaded): Ranked => ({ layer: layer.name, rank: layer.rank, item })
