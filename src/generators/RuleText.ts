import { Array, Option, String } from "effect"

const frontmatterLength = (lines: ReadonlyArray<string>) =>
  lines[0] === "---" ? Array.findFirstIndex(Array.drop(lines, 1), (line) => line === "---") : Option.none<number>()

const whenValue = (line: string) =>
  line
    .replace(/^when: */, "")
    .replace(/^"|"$/g, "")
    .replace(/\\"/g, '"')

const frontmatterWhen = (lines: ReadonlyArray<string>) =>
  Option.flatMap(frontmatterLength(lines), (length) =>
    Option.map(
      Array.findFirst(Array.take(Array.drop(lines, 1), length), (line) => line.startsWith("when: ")),
      whenValue
    )
  )

const firstHeading = (lines: ReadonlyArray<string>) => {
  const body =
    lines[0] === "---"
      ? Option.match(frontmatterLength(lines), { onNone: () => [], onSome: (length) => Array.drop(lines, length + 2) })
      : lines

  return Option.map(
    Array.findFirst(body, (line) => line.startsWith("#")),
    (line) => line.replace(/^#+ */, "")
  )
}

export const whenOf = (text: string) => {
  const lines = String.split(text, "\n")

  return Option.getOrElse(
    Option.orElse(frontmatterWhen(lines), () => firstHeading(lines)),
    () => ""
  )
}
