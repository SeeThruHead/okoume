import { Array, Data, Effect, Option, Order, Schema } from "effect"
import { Entry, type FileEntry, type LinkEntry } from "../domain/Desired.ts"
import * as FileMode from "../domain/FileMode.ts"
import * as HomePath from "../domain/HomePath.ts"
import type { LayerName } from "../domain/Ids.ts"
import { byRank, Loaded, type Ranked } from "./Loaded.ts"

export class CompositionClash extends Schema.TaggedError<CompositionClash, { readonly brand: unique symbol }>()(
  "CompositionClash",
  { path: Schema.String, layers: Schema.Array(Schema.String), reason: Schema.String }
) {
  override get message() {
    return `${this.path}: ${this.reason} (layers ${this.layers.join(", ")})`
  }
}

export type Piece = {
  readonly order: number
  readonly rank: number
  readonly text: string
  readonly mode: FileMode.FileMode | undefined
}

export type Slot = Data.TaggedEnum<{
  Placed: { readonly entry: FileEntry | LinkEntry; readonly layer: LayerName; readonly rank: number }
  Pieces: { readonly pieces: ReadonlyArray<Piece>; readonly layers: ReadonlyArray<LayerName> }
}>

export const Slot = Data.taggedEnum<Slot>()

type Arrival<A> = { readonly path: string; readonly ranked: Ranked; readonly arriving: A }

const encoder = new TextEncoder()

const pieceOrder = Order.combine(
  Order.mapInput(Order.Number, (piece: Piece) => piece.order),
  Order.mapInput(Order.Number, (piece: Piece) => piece.rank)
)

export const clash = (options: {
  readonly path: string
  readonly reason: string
  readonly layers: ReadonlyArray<string>
}) => new CompositionClash({ path: options.path, reason: options.reason, layers: Array.dedupe(options.layers) })

export const pieceText = (text: string) => {
  if (text === "") return text

  if (text.endsWith("\n")) return text

  return `${text}\n`
}

export const joinPieces = (pieces: ReadonlyArray<Piece>): FileEntry => {
  const ordered = Array.sort(pieces, pieceOrder)
  const text = Array.map(ordered, (piece) => pieceText(piece.text)).join("")

  const mode = Option.getOrElse(
    Array.findFirst(ordered, (piece) => Option.fromNullishOr(piece.mode)),
    () => FileMode.regular
  )

  return Entry.File({ bytes: encoder.encode(`${text.replace(/\n+$/, "")}\n`), mode })
}

export const placeOver = ({ path, ranked, arriving }: Arrival<FileEntry | LinkEntry>) => {
  const placed = Option.some(Slot.Placed({ entry: arriving, layer: ranked.layer, rank: ranked.rank }))

  return Option.match({
    onNone: () => Effect.succeed(placed),
    onSome: Slot.$match({
      Placed: (below) =>
        below.rank === ranked.rank
          ? Effect.fail(clash({ path, reason: "placed twice by one layer", layers: [below.layer] }))
          : Effect.succeed(placed),
      Pieces: (below) =>
        Effect.fail(clash({ path, reason: "a whole file over fragments", layers: [...below.layers, ranked.layer] }))
    })
  })
}

export const pieceOver = ({ path, ranked, arriving }: Arrival<Piece>) =>
  Option.match({
    onNone: () => Effect.succeedSome(Slot.Pieces({ pieces: [arriving], layers: [ranked.layer] })),
    onSome: Slot.$match({
      Placed: (below) =>
        Effect.fail(clash({ path, reason: "a fragment over a whole file", layers: [below.layer, ranked.layer] })),
      Pieces: ({ pieces, layers }) =>
        Effect.succeedSome(
          Slot.Pieces({ pieces: Array.append(pieces, arriving), layers: Array.append(layers, ranked.layer) })
        )
    })
  })

export const step = (path: string) => (below: Option.Option<Slot>, ranked: Ranked) =>
  Loaded.$match(ranked.item, {
    Place: ({ entry }) => placeOver({ path, ranked, arriving: entry })(below),
    Piece: ({ order, text, mode }) =>
      pieceOver({ path, ranked, arriving: { order, rank: ranked.rank, text, mode } })(below),
    Remove: () => Effect.succeed(Option.none<Slot>()),
    Tree: () => Effect.succeed(below),
    Merge: () => Effect.succeed(below),
    Generate: () => Effect.succeed(below)
  })

export const entryOf = Slot.$match({
  Placed: ({ entry }): Entry => entry,
  Pieces: ({ pieces }): Entry => joinPieces(pieces)
})

export const resolve = ([path, contributions]: readonly [string, ReadonlyArray<Ranked>]) =>
  Effect.map(
    Effect.reduce(Array.sort(contributions, byRank), () => Option.none<Slot>(), step(path)),
    Option.map((slot) => [HomePath.make(path), entryOf(slot)] as const)
  )
