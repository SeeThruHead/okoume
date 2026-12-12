import { Array, Option, Predicate, Result, Schema } from "effect"
import { Entry, type FileEntry } from "../domain/Desired.ts"
import type { FileMode } from "../domain/FileMode.ts"
import { Actual } from "../home/HomeFiles.ts"

type Json = Schema.Json

type JsonObject = { readonly [key: string]: Json }

const isObject = (value: Json): value is JsonObject => Predicate.isObject(value) && !globalThis.Array.isArray(value)

const mergedValue = (options: { readonly key: string; readonly value: Json; readonly above: JsonObject }) => {
  if (!Object.hasOwn(options.above, options.key)) return options.value

  return deepMerge({ below: options.value, above: options.above[options.key] ?? null })
}

export const deepMerge = ({ below, above }: { readonly below: Json; readonly above: Json }): Json => {
  if (!isObject(below) || !isObject(above)) return above

  return Object.fromEntries([
    ...Array.map(Object.entries(below), ([key, value]) => [key, mergedValue({ key, value, above })] as const),
    ...Array.filter(Object.entries(above), ([key]) => !Object.hasOwn(below, key))
  ])
}

const withoutPath = (value: Json, path: ReadonlyArray<string>): Json => {
  const [head, ...rest] = path

  if (head === undefined || !isObject(value) || !Object.hasOwn(value, head)) return value

  if (rest.length === 0) return Object.fromEntries(Object.entries(value).filter(([key]) => key !== head))

  return { ...value, [head]: withoutPath(value[head] ?? null, rest) }
}

const decoder = new TextDecoder()
const encoder = new TextEncoder()

const decodeJson = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Json))

const liveJson = (live: Option.Option<Actual>): Json =>
  Option.match(live, {
    onNone: () => ({}),
    onSome: Actual.$match({
      File: ({ bytes }) => Result.getOrElse(decodeJson(decoder.decode(bytes)), () => ({})),
      Link: () => ({}),
      Directory: () => ({})
    })
  })

export const resolve = (options: {
  readonly live: Option.Option<Actual>
  readonly patches: ReadonlyArray<Json>
  readonly retire: ReadonlyArray<ReadonlyArray<string>>
  readonly mode: FileMode
}): FileEntry => {
  const merged = Array.reduce(options.patches, liveJson(options.live), (below, above) => deepMerge({ below, above }))
  const retired = Array.reduce(options.retire, merged, withoutPath)

  return Entry.File({ bytes: encoder.encode(`${JSON.stringify(retired, null, 2)}\n`), mode: options.mode })
}
