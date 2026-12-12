import { Array, Schema } from "effect"
import {
  FileContribution,
  FragmentContribution,
  GeneratedContribution,
  LinkContribution,
  MergedContribution,
  MirrorContribution,
  PrivateContribution,
  RemoveContribution,
  TreeContribution,
  appliesTo
} from "./Contribution.ts"
import { LayerName } from "./Ids.ts"

const listOf = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.Array(schema))

export const Context = Schema.Record(Schema.String, Schema.String)

export type Context = typeof Context.Type

export const LayerManifest = Schema.Struct({
  context: Schema.optionalKey(Context),
  mirror: listOf(MirrorContribution),
  file: listOf(FileContribution),
  link: listOf(LinkContribution),
  fragment: listOf(FragmentContribution),
  tree: listOf(TreeContribution),
  remove: listOf(RemoveContribution),
  private: listOf(PrivateContribution),
  merged: listOf(MergedContribution),
  generated: listOf(GeneratedContribution)
})

export type LayerManifest = typeof LayerManifest.Type

export const MachineManifest = Schema.Struct({
  layers: Schema.NonEmptyArray(LayerName),
  context: Schema.optionalKey(Context)
})

export type MachineManifest = typeof MachineManifest.Type

export const contextOf = (options: {
  readonly builtIn: Context
  readonly layers: ReadonlyArray<LayerManifest>
  readonly machine: MachineManifest
}): Context =>
  Array.reduce(
    [...Array.map(options.layers, (layer) => layer.context ?? {}), options.machine.context ?? {}],
    options.builtIn,
    (context, more) => ({
      ...context,
      ...more
    })
  )

export const privateDirectories = (options: {
  readonly layers: ReadonlyArray<LayerManifest>
  readonly present: ReadonlySet<LayerName>
}): ReadonlySet<string> =>
  new Set(
    Array.flatMap(options.layers, (layer) =>
      Array.map(Array.filter(layer.private ?? [], appliesTo(options.present)), (directory) => directory.path)
    )
  )
