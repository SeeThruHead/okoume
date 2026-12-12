import { Schema } from "effect"

export const FileMode = Schema.Int.pipe(
  Schema.check(Schema.makeFilter((mode: number) => mode >= 0 && mode <= 0o7777, { expected: "a permission mode" })),
  Schema.brand("FileMode")
)

export type FileMode = typeof FileMode.Type

export const make = Schema.decodeUnknownSync(FileMode)

export const regular = make(0o644)

export const executable = make(0o755)

export const fromStat = (mode: number) => make(mode & 0o7777)

export const ownerOnly = (mode: FileMode) => make(mode & 0o7700)
