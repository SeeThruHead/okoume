import { Array } from "effect"
import type { LayerName } from "../domain/Ids.ts"

export type ManifestParts = {
  readonly context: Readonly<Record<string, string>>
  readonly tree: ReadonlyArray<{ readonly path: string; readonly from: string }>
  readonly remove: ReadonlyArray<{ readonly path: string }>
  readonly private: ReadonlyArray<{ readonly path: string }>
  readonly merged: ReadonlyArray<{
    readonly path: string
    readonly patches: ReadonlyArray<{ readonly content: string } | { readonly output: string }>
    readonly retire?: ReadonlyArray<ReadonlyArray<string>>
  }>
  readonly generated: ReadonlyArray<{
    readonly path: string
    readonly kind: "rule-index"
    readonly directory: string
    readonly header: { readonly text: string }
    readonly row: string
  }>
}

export type PartsByLayer = ReadonlyMap<LayerName, ManifestParts>

export const empty: ManifestParts = { context: {}, tree: [], remove: [], private: [], merged: [], generated: [] }

export const make = (parts: Partial<ManifestParts>): ManifestParts => ({ ...empty, ...parts })

export const combineAll = (all: ReadonlyArray<ManifestParts>): ManifestParts => ({
  context: Object.assign({}, ...Array.map(all, (parts) => parts.context)),
  tree: Array.flatMap(all, (parts) => parts.tree),
  remove: Array.flatMap(all, (parts) => parts.remove),
  private: Array.flatMap(all, (parts) => parts.private),
  merged: Array.flatMap(all, (parts) => parts.merged),
  generated: Array.flatMap(all, (parts) => parts.generated)
})

export const combine =
  (below: ManifestParts) =>
  (above: ManifestParts): ManifestParts =>
    combineAll([below, above])

export const combineByLayer = (ports: ReadonlyArray<PartsByLayer>): PartsByLayer => {
  const byLayer = Array.groupBy(Array.flatMap(ports, Array.fromIterable), ([layer]) => layer)

  return new Map(
    Array.map(
      Object.values(byLayer),
      (group) => [group[0][0], combineAll(Array.map(group, ([, parts]) => parts))] as const
    )
  )
}

export const toManifest = (parts: ManifestParts) => ({
  ...(Object.keys(parts.context).length > 0 ? { context: parts.context } : {}),
  ...(parts.tree.length > 0 ? { tree: parts.tree } : {}),
  ...(parts.remove.length > 0 ? { remove: parts.remove } : {}),
  ...(parts.private.length > 0 ? { private: parts.private } : {}),
  ...(parts.merged.length > 0 ? { merged: parts.merged } : {}),
  ...(parts.generated.length > 0 ? { generated: parts.generated } : {})
})
