import { Array, Data, Option, Result, String } from "effect"
import type { LayerName } from "../domain/Ids.ts"

export type Piece = Data.TaggedEnum<{
  Literal: { readonly layer: LayerName; readonly text: string; readonly templated: boolean }
  Include: { readonly layer: LayerName; readonly path: string }
}>

export const Piece = Data.taggedEnum<Piece>()

export class UnsupportedTemplate extends Data.TaggedError("UnsupportedTemplate")<{
  readonly template: string
  readonly line: number
  readonly reason: string
}> {
  override get message() {
    return `${this.template}:${this.line}: ${this.reason}`
  }
}

const ifTag = /^[ \t]*\{%[ \t]*if[ \t]+yadm\.(class|os)[ \t]*==[ \t]*"([^"]*)"[ \t]*%\}$/
const anyIf = /^[ \t]*\{%[ \t]*if[ \t]/
const elseTag = /^[ \t]*\{%[ \t]*else[ \t]*%\}$/
const endifTag = /^[ \t]*\{%[ \t]*endif[ \t]*%\}$/
const includeTag = /^[ \t]*\{%[ \t]*include[ \t]+"?([^"]+?)"?[ \t]*%\}$/
const variable = /\{\{[ \t]*(env|yadm)\.([a-zA-Z0-9_]+)[ \t]*\}\}/g

export type LayerFor = (condition: { readonly kind: "class" | "os"; readonly value: string }) => LayerName

type State = {
  readonly stack: ReadonlyArray<LayerName>
  readonly pieces: ReadonlyArray<Piece>
}

export const normalise = (path: string) =>
  Array.reduce(String.split(path, "/"), Array.empty<string>(), (parts: ReadonlyArray<string>, part) => {
    if (part === "" || part === ".") return parts

    if (part === "..") return Array.dropRight(parts, 1)

    return Array.append(parts, part)
  }).join("/")

const unsupportedVariables = (line: string) =>
  Array.filter(Array.fromIterable(line.matchAll(variable)), (match) => !(match[1] === "env" && match[2] === "HOME"))

const literal = (layer: LayerName, line: string): Piece =>
  Piece.Literal({ layer, text: `${line.replace(variable, "{{ home }}")}\n`, templated: line.match(variable) !== null })

const appendLiteral = (pieces: ReadonlyArray<Piece>, next: Piece): ReadonlyArray<Piece> =>
  Option.match(Array.last(pieces), {
    onNone: () => [next],
    onSome: (previous) => {
      if (!Piece.$is("Literal")(previous) || !Piece.$is("Literal")(next)) return Array.append(pieces, next)

      if (previous.layer !== next.layer || previous.templated !== next.templated) return Array.append(pieces, next)

      return Array.append(Array.dropRight(pieces, 1), Piece.Literal({ ...previous, text: previous.text + next.text }))
    }
  })

const step =
  (options: {
    readonly template: string
    readonly directory: string
    readonly layer: LayerName
    readonly layerFor: LayerFor
  }) =>
  (
    state: Result.Result<State, UnsupportedTemplate>,
    { line, index }: { readonly line: string; readonly index: number }
  ) =>
    Result.flatMap(state, ({ stack, pieces }) => {
      const fail = (reason: string) =>
        Result.fail(new UnsupportedTemplate({ template: options.template, line: index + 1, reason }))

      const current = Option.getOrElse(Array.last(stack), () => options.layer)
      const condition = line.match(ifTag)

      if (condition !== null) {
        const kind = condition[1] === "os" ? "os" : "class"

        return Result.succeed({
          stack: Array.append(stack, options.layerFor({ kind, value: condition[2] ?? "" })),
          pieces
        })
      }

      if (anyIf.test(line)) return fail('only `if yadm.class == "x"` and `if yadm.os == "X"` are supported')

      if (elseTag.test(line)) return fail("else is not supported")

      if (endifTag.test(line)) {
        return stack.length > 1
          ? Result.succeed({ stack: Array.dropRight(stack, 1), pieces })
          : fail("endif without if")
      }

      const include = line.match(includeTag)

      if (include !== null) {
        const target = include[1] ?? ""
        const path = target.startsWith("/") ? target : normalise(`${options.directory}/${target}`)

        return Result.succeed({ stack, pieces: Array.append(pieces, Piece.Include({ layer: current, path })) })
      }

      if (unsupportedVariables(line).length > 0) return fail("only {{ env.HOME }} is supported")

      return Result.succeed({ stack, pieces: appendLiteral(pieces, literal(current, line)) })
    })

export const parse = (options: {
  readonly template: string
  readonly text: string
  readonly directory: string
  readonly layer: LayerName
  readonly layerFor: LayerFor
}): Result.Result<ReadonlyArray<Piece>, UnsupportedTemplate> => {
  const lines = String.split(options.text.replace(/\n$/, ""), "\n")
  const numbered = Array.map(lines, (line, index) => ({ line, index }))
  const parsed = Array.reduce(numbered, Result.succeed<State>({ stack: [options.layer], pieces: [] }), step(options))

  return Result.flatMap(parsed, ({ stack, pieces }) =>
    stack.length === 1
      ? Result.succeed(pieces)
      : Result.fail(
          new UnsupportedTemplate({ template: options.template, line: lines.length, reason: "unterminated if" })
        )
  )
}
