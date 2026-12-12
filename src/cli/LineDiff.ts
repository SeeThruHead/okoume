import { Array, Data, Option, Result } from "effect"

export type DiffLine = Data.TaggedEnum<{
  Same: { readonly text: string }
  Removed: { readonly text: string }
  Added: { readonly text: string }
}>

export const DiffLine = Data.taggedEnum<DiffLine>()

type Walk = { readonly before: number; readonly after: number }

type Sides = { readonly before: ReadonlyArray<string>; readonly after: ReadonlyArray<string> }

const commonSuffixLengths = ({ before, after }: Sides): ReadonlyArray<ReadonlyArray<number>> => {
  const emptyRow = Array.makeBy(after.length + 1, () => 0)

  const rows = Array.reduceRight(before, [emptyRow], (below: ReadonlyArray<ReadonlyArray<number>>, line) => {
    const next = below[0] ?? emptyRow

    const row = Array.reduceRight(after, [0], (right: ReadonlyArray<number>, other, index) => {
      const longest = line === other ? (next[index + 1] ?? 0) + 1 : Math.max(next[index] ?? 0, right[0] ?? 0)

      return [longest, ...right]
    })

    return [row, ...below]
  })

  return rows
}

const stepFrom =
  (sides: Sides & { readonly lengths: ReadonlyArray<ReadonlyArray<number>> }) =>
  ({ before, after }: Walk): Option.Option<readonly [DiffLine, Walk]> => {
    const beforeLine = sides.before[before]
    const afterLine = sides.after[after]

    if (beforeLine === undefined) {
      return Option.map(
        Option.fromNullishOr(afterLine),
        (text) => [DiffLine.Added({ text }), { before, after: after + 1 }] as const
      )
    }

    if (afterLine === undefined)
      return Option.some([DiffLine.Removed({ text: beforeLine }), { before: before + 1, after }])

    if (beforeLine === afterLine)
      return Option.some([DiffLine.Same({ text: beforeLine }), { before: before + 1, after: after + 1 }])

    const keepsMoreByDropping = (sides.lengths[before + 1]?.[after] ?? 0) >= (sides.lengths[before]?.[after + 1] ?? 0)

    return keepsMoreByDropping
      ? Option.some([DiffLine.Removed({ text: beforeLine }), { before: before + 1, after }])
      : Option.some([DiffLine.Added({ text: afterLine }), { before, after: after + 1 }])
  }

export const diffLines = (sides: Sides): ReadonlyArray<DiffLine> =>
  Array.unfold({ before: 0, after: 0 }, stepFrom({ ...sides, lengths: commonSuffixLengths(sides) }))

const isChange = (line: DiffLine) => !DiffLine.$is("Same")(line)

export const render = (lines: ReadonlyArray<DiffLine>, context: number): ReadonlyArray<string> => {
  const changedAt = Array.filterMap(lines, (line, index) => (isChange(line) ? Result.succeed(index) : Result.failVoid))
  const nearChange = (index: number) => Array.some(changedAt, (changed) => Math.abs(changed - index) <= context)

  return Array.filterMap(lines, (line, index) =>
    nearChange(index)
      ? Result.succeed(
          DiffLine.$match(line, {
            Same: ({ text }) => `  ${text}`,
            Removed: ({ text }) => `- ${text}`,
            Added: ({ text }) => `+ ${text}`
          })
        )
      : Result.failVoid
  )
}
