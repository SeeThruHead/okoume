import { Array, Data, Result, Schema } from "effect"
import type { LayerName } from "../domain/Ids.ts"
import { ContentSource } from "../domain/Source.ts"
import * as ManifestParts from "./ManifestParts.ts"
import {
  type Alternate,
  type FragmentPlan,
  fragmentsOf,
  includedContent,
  layerFor,
  plainLayer,
  type Tracked
} from "./YadmLayout.ts"
import { parse, UnsupportedTemplate } from "./YadmTemplate.ts"

export type Copy = Data.TaggedEnum<{
  Exact: { readonly from: string; readonly to: string; readonly isLink: boolean; readonly executable: boolean }
  Resolved: { readonly from: string; readonly to: string }
}>

export const Copy = Data.taggedEnum<Copy>()

export type FileItem = {
  readonly path: string
  readonly source: { readonly content: string }
  readonly when?: ReadonlyArray<LayerName>
}

export type LayerDraft = {
  readonly copies: ReadonlyArray<Copy>
  readonly mirror: boolean
  readonly files: ReadonlyArray<FileItem>
  readonly fragments: ReadonlyArray<FragmentPlan>
}

export type Addition = readonly [LayerName, LayerDraft]

export const empty: LayerDraft = { copies: [], mirror: false, files: [], fragments: [] }

export const combineAll = (drafts: ReadonlyArray<LayerDraft>): LayerDraft => ({
  copies: Array.flatMap(drafts, (draft) => draft.copies),
  mirror: Array.some(drafts, (draft) => draft.mirror),
  files: Array.flatMap(drafts, (draft) => draft.files),
  fragments: Array.flatMap(drafts, (draft) => draft.fragments)
})

export const combine =
  (below: LayerDraft) =>
  (above: LayerDraft): LayerDraft =>
    combineAll([below, above])

export const fold = (additions: ReadonlyArray<Addition>): ReadonlyMap<LayerName, LayerDraft> => {
  const byLayer = Array.groupBy(additions, ([layer]) => layer)

  return new Map(
    Array.map(
      Object.values(byLayer),
      (group) => [group[0][0], combineAll(Array.map(group, ([, draft]) => draft))] as const
    )
  )
}

export const plainFile = (file: Tracked): Addition => [
  plainLayer(file.path),
  {
    ...empty,
    mirror: true,
    copies: [Copy.Exact({ from: file.path, to: `home/${file.path}`, isLink: file.isLink, executable: file.executable })]
  }
]

export const alternateFile = ({ alt, file }: { readonly alt: Alternate; readonly file: Tracked }): Addition => [
  alt.layer,
  {
    ...empty,
    copies: [Copy.Exact({ from: file.path, to: `alt/${file.path}`, isLink: file.isLink, executable: file.executable })],
    files: [
      { path: alt.target, source: { content: `alt/${file.path}` }, ...(alt.when.length > 0 ? { when: alt.when } : {}) }
    ]
  }
]

const isContent = Schema.is(ContentSource)

const copiesFor = (fragment: FragmentPlan): ReadonlyArray<Copy> => {
  if (!isContent(fragment.source)) return []

  const content = fragment.source.content

  return content.startsWith("included/")
    ? [Copy.Resolved({ from: content.slice("included/".length), to: content })]
    : []
}

const contentPathFor = (byPath: ReadonlyMap<string, Tracked>) => (layer: LayerName, repoPath: string) => {
  const tracked = byPath.get(repoPath)
  const inPlace = tracked !== undefined && !tracked.isLink && plainLayer(repoPath) === layer

  return inPlace ? `home/${repoPath}` : includedContent(repoPath)
}

export const templateFile = (options: {
  readonly alt: Alternate
  readonly file: Tracked
  readonly text: string
  readonly byPath: ReadonlyMap<string, Tracked>
}): Result.Result<ReadonlyArray<Addition>, UnsupportedTemplate> => {
  if (options.alt.when.length > 0) {
    return Result.fail(
      new UnsupportedTemplate({ template: options.file.path, line: 0, reason: "a template with two conditions" })
    )
  }

  const pieces = parse({
    template: options.file.path,
    text: options.text,
    directory: options.file.path.split("/").slice(0, -1).join("/"),
    layer: options.alt.layer,
    layerFor
  })

  return Result.map(pieces, (parsed) =>
    Array.map(
      fragmentsOf({
        target: options.alt.target,
        pieces: parsed,
        executable: options.file.executable,
        contentPathOf: contentPathFor(options.byPath)
      }),
      (fragment): Addition => [fragment.layer, { ...empty, fragments: [fragment], copies: copiesFor(fragment) }]
    )
  )
}

export const toManifest = ({
  draft,
  parts
}: {
  readonly draft: LayerDraft
  readonly parts: ManifestParts.ManifestParts
}) => ({
  ...(Object.keys(parts.context).length > 0 ? { context: parts.context } : {}),
  ...(draft.mirror ? { mirror: [{ from: "home" }] } : {}),
  ...(draft.files.length > 0 ? { file: draft.files } : {}),
  ...(draft.fragments.length > 0 ? { fragment: Array.map(draft.fragments, fragmentItem) } : {}),
  ...ManifestParts.toManifest({ ...parts, context: {} })
})

const fragmentItem = (fragment: FragmentPlan) => ({
  path: fragment.path,
  order: fragment.order,
  source: fragment.source,
  ...(fragment.template ? { template: true } : {}),
  ...(fragment.mode === undefined ? {} : { mode: fragment.mode })
})
