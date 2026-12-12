import { Context, Layer } from "effect"
import * as Os from "node:os"
import type { MachineName } from "../domain/Ids.ts"

export type OperatingSystem = "Linux" | "Darwin"

export class Machine extends Context.Service<
  Machine,
  {
    readonly name: MachineName
    readonly home: string
    readonly hostname: string
    readonly user: string
    readonly os: OperatingSystem
  }
>()("okoume/machine/Machine") {
  static readonly layer = (machine: Machine["Service"]) => Layer.succeed(Machine, Machine.of(machine))

  static readonly fromHost = (name: MachineName, overrides: Partial<Machine["Service"]>) =>
    Machine.layer({
      name,
      home: Os.homedir(),
      hostname: Os.hostname().split(".")[0] ?? Os.hostname(),
      user: Os.userInfo().username,
      os: Os.platform() === "darwin" ? "Darwin" : "Linux",
      ...overrides
    })
}
