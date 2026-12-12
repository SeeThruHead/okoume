import { Array, Option, Schema } from "effect"
import { HomePath } from "./HomePath.ts"

export const ContentSource = Schema.Struct({ content: Schema.String })

export const TextSource = Schema.Struct({ text: Schema.String })

export const OutputSource = Schema.Struct({ output: HomePath })

export const Source = Schema.Union([ContentSource, TextSource, OutputSource])

export type Source = typeof Source.Type

const isText = Schema.is(TextSource)

const isOutput = Schema.is(OutputSource)

export const match = <A, B, C>(
  source: Source,
  cases: {
    readonly content: (path: string) => A
    readonly text: (text: string) => B
    readonly output: (path: typeof OutputSource.Type.output) => C
  }
): A | B | C => {
  if (isText(source)) return cases.text(source.text)

  if (isOutput(source)) return cases.output(source.output)

  return cases.content(source.content)
}

const placeholder = /\{\{[ \t]*([a-zA-Z0-9_.]+)[ \t]*\}\}/g

export const holes = (template: string): ReadonlyArray<string> =>
  Array.dedupe(Array.map(Array.fromIterable(template.matchAll(placeholder)), (match) => match[1] ?? ""))

export const fill = (template: string, values: Readonly<Record<string, string>>) =>
  template.replace(placeholder, (whole, name: string) => values[name] ?? whole)

export const contentPath = (source: Source) =>
  match(source, {
    content: (path) => Option.some(path),
    text: () => Option.none<string>(),
    output: () => Option.none<string>()
  })
