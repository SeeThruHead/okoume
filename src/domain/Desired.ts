import { Array, Data, Option, type Schema } from "effect"
import { type FileMode, ownerOnly } from "./FileMode.ts"
import { type HomePath, parent } from "./HomePath.ts"

export type Entry = Data.TaggedEnum<{
  File: { readonly bytes: Uint8Array; readonly mode: FileMode }
  Link: { readonly target: string }
  Merge: {
    readonly patches: ReadonlyArray<Schema.Json>
    readonly retire: ReadonlyArray<ReadonlyArray<string>>
    readonly mode: FileMode
  }
}>

export const Entry = Data.taggedEnum<Entry>()

export type DesiredFiles = ReadonlyMap<HomePath, Entry>

const decoder = new TextDecoder()

export const textOf = (entry: Entry): string | undefined =>
  Entry.$match(entry, {
    File: ({ bytes }) => decoder.decode(bytes),
    Link: () => undefined,
    Merge: () => undefined
  })

export type FileEntry = Data.TaggedEnum.Value<Entry, "File">

export type LinkEntry = Data.TaggedEnum.Value<Entry, "Link">

const ownerOnlyEntry = (entry: Entry): Entry =>
  Entry.$match(entry, {
    File: ({ bytes, mode }) => Entry.File({ bytes, mode: ownerOnly(mode) }),
    Link: () => entry,
    Merge: ({ patches, retire, mode }) => Entry.Merge({ patches, retire, mode: ownerOnly(mode) })
  })

export const withPrivateDirectories = (desired: DesiredFiles, directories: ReadonlySet<string>): DesiredFiles =>
  new Map(
    Array.map(Array.fromIterable(desired), ([path, entry]) =>
      directories.has(parent(path)) ? [path, ownerOnlyEntry(entry)] : [path, entry]
    )
  )

export const textOrEmpty = (entry: Entry | undefined) =>
  Option.getOrElse(Option.flatMapNullishOr(Option.fromNullishOr(entry), textOf), () => "")

export const withMode = (entry: FileEntry | LinkEntry, mode: FileMode): FileEntry | LinkEntry =>
  Entry.$is("File")(entry) ? Entry.File({ bytes: entry.bytes, mode }) : entry
