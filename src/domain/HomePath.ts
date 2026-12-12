import { Array, Schema, String } from "effect"

const isPlainPart = (part: string) => part !== "" && part !== "." && part !== ".."

const isInsideHome = (path: string) => {
  if (path.startsWith("/")) return false

  return path.split("/").every(isPlainPart)
}

export const HomePath = Schema.String.pipe(
  Schema.check(Schema.makeFilter(isInsideHome, { expected: "a relative path inside $HOME, without . or .. parts" })),
  Schema.brand("HomePath")
)

export type HomePath = typeof HomePath.Type

export const make = Schema.decodeUnknownSync(HomePath)

export const decode = Schema.decodeUnknownEffect(HomePath)

export const join = (parent: HomePath | "", child: string): HomePath =>
  make(parent === "" ? child : `${parent}/${child}`)

export const parent = (path: HomePath): string => Array.dropRight(path.split("/"), 1).join("/")

export const isUnder = (directory: HomePath) => (path: HomePath) => path.startsWith(`${directory}/`)

export const firstPartBelow = (directory: HomePath) => (path: HomePath) =>
  Array.headNonEmpty(String.split(path.slice(directory.length + 1), "/"))

export const namesBelow = (paths: Iterable<HomePath>, directory: HomePath) =>
  Array.dedupe(Array.map(Array.filter(Array.fromIterable(paths), isUnder(directory)), firstPartBelow(directory)))
