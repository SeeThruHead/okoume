import { Schema } from "effect"

export const LayerName = Schema.String.pipe(
  Schema.check(Schema.makeFilter((name: string) => /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)*$/.test(name))),
  Schema.brand("LayerName")
)

export type LayerName = typeof LayerName.Type

export const layerName = Schema.decodeUnknownSync(LayerName)

export const MachineName = Schema.String.pipe(
  Schema.check(Schema.makeFilter((name: string) => /^[a-z0-9][a-z0-9-]*$/.test(name))),
  Schema.brand("MachineName")
)

export type MachineName = typeof MachineName.Type

export const machineName = Schema.decodeUnknownSync(MachineName)
