import { Array, Data, Option, Order, Result, String } from "effect"
import { type LayerName, layerName } from "../domain/Ids.ts"
import { type LayerFor, type Piece, Piece as PieceCases } from "./YadmTemplate.ts"

export type Tracked = { readonly path: string; readonly isLink: boolean; readonly executable: boolean }

export class UnsupportedAlternate extends Data.TaggedError("UnsupportedAlternate")<{
  readonly path: string
  readonly reason: string
}> {
  override get message() {
    return `${this.path}: ${this.reason}`
  }
}

export type Condition = Data.TaggedEnum<{
  Class: { readonly name: string }
  Os: { readonly name: string }
  Default: {}
  Template: {}
}>

export const Condition = Data.taggedEnum<Condition>()

export type Alternate = {
  readonly source: string
  readonly target: string
  readonly layer: LayerName
  readonly when: ReadonlyArray<LayerName>
  readonly template: boolean
}

export const base = layerName("base")

export const osLayer = (os: string) => layerName(os.toLowerCase() === "darwin" ? "os/macos" : `os/${os.toLowerCase()}`)

export const classLayer = (name: string) => layerName(name === "macos" ? "os/macos" : `class/${name}`)

export const layerFor: LayerFor = ({ kind, value }) => (kind === "os" ? osLayer(value) : classLayer(value))

const parseCondition = (path: string) => (field: string) => {
  const [label = "", value = ""] = String.split(field, ".")

  if (label === "class" || label === "c") return Result.succeed(Condition.Class({ name: value }))

  if (label === "os" || label === "o") return Result.succeed(Condition.Os({ name: value }))

  if (label === "default") return Result.succeed(Condition.Default())

  if (label === "template" || label === "t" || label === "yadm") return Result.succeed(Condition.Template())

  return Result.fail(new UnsupportedAlternate({ path, reason: `condition ${field} is not supported` }))
}

const conditionLayer = Condition.$match({
  Class: ({ name }) => Option.some(classLayer(name)),
  Os: ({ name }) => Option.some(osLayer(name)),
  Default: () => Option.none<LayerName>(),
  Template: () => Option.none<LayerName>()
})

const specificity = (layer: LayerName) => {
  if (layer.startsWith("class/")) return 2

  if (layer.startsWith("os/")) return 1

  return 0
}

const mostSpecificFirst = Order.flip(Order.mapInput(Order.Number, specificity))

export const alternate = (path: string): Result.Result<Alternate, UnsupportedAlternate> => {
  const [target = "", conditions = ""] = path.split("##")
  const parsed = Result.all(Array.map(String.split(conditions, ","), parseCondition(path)))

  return Result.flatMap(parsed, (list) => {
    const layers = Array.sort(Array.getSomes(Array.map(list, conditionLayer)), mostSpecificFirst)
    const classes = Array.filter(layers, (layer) => layer.startsWith("class/"))

    if (classes.length > 1) return Result.fail(new UnsupportedAlternate({ path, reason: "more than one class" }))

    return Result.succeed({
      source: path,
      target,
      layer: Option.getOrElse(Array.head(layers), () => base),
      when: Array.drop(layers, 1),
      template: Array.some(list, Condition.$is("Template"))
    })
  })
}

const overlay = /^\.agents\/overlays\/([^/]+)\//

export const plainLayer = (path: string): LayerName =>
  Option.match(Option.fromNullishOr(path.match(overlay)?.[1]), { onNone: () => base, onSome: classLayer })

export const isAlternate = (path: string) => path.includes("##")

export type FragmentPlan = {
  readonly layer: LayerName
  readonly path: string
  readonly order: number
  readonly source: { readonly text: string } | { readonly content: string }
  readonly template: boolean
  readonly mode: number | undefined
}

export const includedContent = (path: string) => `included/${path}`

export const fragmentsOf = (options: {
  readonly target: string
  readonly pieces: ReadonlyArray<Piece>
  readonly executable: boolean
  readonly contentPathOf: (layer: LayerName, repoPath: string) => string
}): ReadonlyArray<FragmentPlan> => {
  const firstPieceMode = options.executable ? 0o755 : undefined

  return Array.map(options.pieces, (piece, index) => ({
    layer: piece.layer,
    path: options.target,
    order: (index + 1) * 10,
    source: PieceCases.$match(piece, {
      Literal: ({ text }): FragmentPlan["source"] => ({ text }),
      Include: ({ layer, path }) => ({ content: options.contentPathOf(layer, path) })
    }),
    template: PieceCases.$match(piece, { Literal: ({ templated }) => templated, Include: () => false }),
    mode: index === 0 ? firstPieceMode : undefined
  }))
}

export const parseListing = (listing: string): ReadonlyArray<Tracked> =>
  Array.filterMap(String.split(listing, "\0"), (record) => {
    const [meta = "", path = ""] = String.split(record, "\t")
    const [mode = ""] = String.split(meta, " ")

    if (path === "") return Result.failVoid

    return Result.succeed({ path, isLink: mode === "120000", executable: mode === "100755" })
  })

export const overlaysOf = (tracked: ReadonlyArray<Tracked>) =>
  Array.dedupe(
    Array.filterMap(tracked, (file) =>
      Result.fromOption(Option.fromNullishOr(file.path.match(overlay)?.[1]), () => undefined)
    )
  )

export const leftOutNames = (text: string) =>
  Array.filter(String.split(text, "\n"), (name) => name !== "" && !name.includes("/") && !name.startsWith("."))

export const machineOf = (spec: string, existing: ReadonlySet<LayerName>) => {
  const [name = "", rest = ""] = String.split(spec, "=")
  const [classes = "", os = "Linux"] = String.split(rest, ":")

  const classLayers = Array.map(
    Array.filter(String.split(classes, ","), (named) => named !== ""),
    classLayer
  )

  const layers = Array.dedupe([base, osLayer(os), ...classLayers])

  return { name, layers: Array.filter(layers, (layer) => existing.has(layer)) }
}
