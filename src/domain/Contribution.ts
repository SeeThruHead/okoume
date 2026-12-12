import { Schema } from "effect"
import { FileMode } from "./FileMode.ts"
import { HomePath } from "./HomePath.ts"
import { LayerName } from "./Ids.ts"
import { Source } from "./Source.ts"

const when = Schema.optionalKey(Schema.Array(LayerName))

const template = Schema.optionalKey(Schema.Boolean)

export const FileContribution = Schema.Struct({
  path: HomePath,
  source: Source,
  mode: Schema.optionalKey(FileMode),
  template,
  when
})

export const LinkContribution = Schema.Struct({ path: HomePath, target: Schema.String, when })

export const MirrorContribution = Schema.Struct({ from: Schema.String, to: Schema.optionalKey(HomePath), when })

export const FragmentContribution = Schema.Struct({
  path: HomePath,
  order: Schema.Finite,
  source: Source,
  mode: Schema.optionalKey(FileMode),
  template,
  when
})

export const TreeContribution = Schema.Struct({ path: HomePath, from: HomePath, when })

export const RemoveContribution = Schema.Struct({ path: HomePath, when })

export const PrivateContribution = Schema.Struct({ path: HomePath, when })

export const MergedContribution = Schema.Struct({
  path: HomePath,
  patches: Schema.Array(Source),
  retire: Schema.optionalKey(Schema.Array(Schema.Array(Schema.String))),
  when
})

export const GeneratedContribution = Schema.Struct({
  path: HomePath,
  kind: Schema.Literal("rule-index"),
  directory: HomePath,
  header: Source,
  row: Schema.String,
  when
})

export type FileContribution = typeof FileContribution.Type

export type LinkContribution = typeof LinkContribution.Type

export type MirrorContribution = typeof MirrorContribution.Type

export type FragmentContribution = typeof FragmentContribution.Type

export type TreeContribution = typeof TreeContribution.Type

export type RemoveContribution = typeof RemoveContribution.Type

export type MergedContribution = typeof MergedContribution.Type

export type GeneratedContribution = typeof GeneratedContribution.Type

export const appliesTo =
  (present: ReadonlySet<LayerName>) => (contribution: { readonly when?: ReadonlyArray<LayerName> }) =>
    contribution.when === undefined || contribution.when.every((layer) => present.has(layer))
