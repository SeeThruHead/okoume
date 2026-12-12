import { describe, expect, it } from "@effect/vitest"
import { Option } from "effect"
import { Entry } from "../domain/Desired.ts"
import * as FileMode from "../domain/FileMode.ts"
import * as HomePath from "../domain/HomePath.ts"
import { Actual } from "../home/HomeFiles.ts"
import { makeFingerprint } from "../journal/Journal.ts"
import { decide, type Found, type Wanted } from "./Plan.ts"

const path = HomePath.make(".zshrc")

const wanted = (fingerprint: string, appOwned = false): Wanted => ({
  entry: Entry.File({ bytes: new Uint8Array(), mode: FileMode.regular }),
  fingerprint: makeFingerprint(fingerprint),
  appOwned
})

const found = (fingerprint: string): Found => ({
  actual: Actual.File({ bytes: new Uint8Array(), mode: FileMode.regular }),
  fingerprint: makeFingerprint(fingerprint)
})

const directory: Found = { actual: Actual.Directory(), fingerprint: makeFingerprint("directory") }

const journal = (fingerprint: string) => Option.some(makeFingerprint(fingerprint))

describe("decide", () => {
  it.each([
    [
      "nothing on disk is created",
      { wanted: Option.some(wanted("a")), found: Option.none(), journal: Option.none() },
      "Create"
    ],
    [
      "the same file on disk is kept",
      { wanted: Option.some(wanted("a")), found: Option.some(found("a")), journal: Option.none() },
      "Keep"
    ],
    [
      "a file okoume wrote is updated",
      { wanted: Option.some(wanted("b")), found: Option.some(found("a")), journal: journal("a") },
      "Update"
    ],
    [
      "a file changed since okoume wrote it drifts",
      { wanted: Option.some(wanted("b")), found: Option.some(found("c")), journal: journal("a") },
      "Drift"
    ],
    [
      "a file okoume never wrote drifts",
      { wanted: Option.some(wanted("b")), found: Option.some(found("c")), journal: Option.none() },
      "Drift"
    ],
    [
      "an app-owned file is always updated",
      { wanted: Option.some(wanted("b", true)), found: Option.some(found("c")), journal: Option.none() },
      "Update"
    ],
    [
      "a directory in the way drifts",
      { wanted: Option.some(wanted("b")), found: Option.some(directory), journal: Option.none() },
      "Drift"
    ],
    [
      "an unwanted file okoume wrote is removed",
      { wanted: Option.none(), found: Option.some(found("a")), journal: journal("a") },
      "Remove"
    ],
    [
      "an unwanted file that changed drifts",
      { wanted: Option.none(), found: Option.some(found("c")), journal: journal("a") },
      "Drift"
    ],
    [
      "an unwanted file already gone is forgotten",
      { wanted: Option.none(), found: Option.none(), journal: journal("a") },
      "Forget"
    ]
  ] as const)("%s", (_, facts, expected) => {
    expect(decide({ path, ...facts })._tag).toBe(expected)
  })
})
