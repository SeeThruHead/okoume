import { NodeCrypto, NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, Layer, Option, Schema } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { Applier } from "../apply/Applier.ts"
import { machineName } from "../domain/Ids.ts"
import { DesiredState } from "../desired/DesiredState.ts"
import { HomeFiles } from "../home/HomeFiles.ts"
import { importYadm } from "../importer/YadmImport.ts"
import { Journal } from "../journal/Journal.ts"
import { LayerStore } from "../layers/LayerStore.ts"
import { Machine } from "../machine/Machine.ts"
import { Planner } from "../plan/Planner.ts"
import * as Report from "./Report.ts"

class PlanHasChanges extends Schema.TaggedError<PlanHasChanges, { readonly brand: unique symbol }>()("PlanHasChanges", {
  count: Schema.Int
}) {
  override get message() {
    return `${this.count} paths would change`
  }
}

const machineFlags = {
  source: Flag.Directory("source", { mustExist: true }).pipe(
    Flag.withDescription("The dotfiles directory: machines/ and layers/")
  ),
  machine: Flag.String("machine").pipe(Flag.withDescription("Which machine's composition to use"), Flag.optional),
  home: Flag.Directory("home").pipe(Flag.withDescription("Where to write, instead of $HOME"), Flag.optional),
  journal: Flag.String("journal").pipe(Flag.withDescription("Journal file, instead of the default"), Flag.optional),
  hostname: Flag.String("hostname").pipe(Flag.optional),
  user: Flag.String("user").pipe(Flag.optional),
  os: Flag.Literals("os", ["Linux", "Darwin"]).pipe(Flag.optional)
}

type MachineFlags = {
  readonly source: string
  readonly machine: Option.Option<string>
  readonly home: Option.Option<string>
  readonly journal: Option.Option<string>
  readonly hostname: Option.Option<string>
  readonly user: Option.Option<string>
  readonly os: Option.Option<"Linux" | "Darwin">
}

const overrides = (flags: MachineFlags) => ({
  ...Option.match(flags.home, { onNone: () => ({}), onSome: (home) => ({ home }) }),
  ...Option.match(flags.hostname, { onNone: () => ({}), onSome: (hostname) => ({ hostname }) }),
  ...Option.match(flags.user, { onNone: () => ({}), onSome: (user) => ({ user }) }),
  ...Option.match(flags.os, { onNone: () => ({}), onSome: (os) => ({ os }) })
})

const machineLayer = (flags: MachineFlags) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const hostMachine = Machine.fromHost(machineName("host"), overrides(flags))
      const host = yield* Effect.service(Machine).pipe(Effect.provide(hostMachine))
      const name = machineName(Option.getOrElse(flags.machine, () => host.hostname.toLowerCase()))
      const machine = { ...host, name }
      const journalPath = Option.getOrElse(flags.journal, () => `${machine.home}/.local/state/okoume/journal.json`)

      const stores = Layer.mergeAll(
        Machine.layer(machine),
        LayerStore.directory(flags.source),
        HomeFiles.at(machine.home),
        Journal.file(journalPath)
      )

      const desired = DesiredState.layer.pipe(Layer.provideMerge(stores))

      return Layer.mergeAll(Planner.layer, Applier.layer).pipe(
        Layer.provideMerge(desired),
        Layer.provide(NodeCrypto.layer)
      )
    })
  )

const plan = Command.make(
  "plan",
  {
    ...machineFlags,
    check: Flag.Boolean("check").pipe(Flag.withDescription("Fail when anything would change"), Flag.withDefault(false)),
    diff: Flag.Boolean("diff").pipe(Flag.withDescription("Show how each changed file differs"), Flag.withDefault(false))
  },
  (flags) =>
    Effect.gen(function* () {
      const machinePlan = yield* Effect.flatMap(Effect.service(Planner), (planner) => planner.plan)
      const changing = Report.changing(machinePlan.changes)
      yield* Console.log(Report.render(machinePlan.changes, { diff: flags.diff }))

      if (flags.check && changing.length > 0) return yield* new PlanHasChanges({ count: changing.length })
    }).pipe(Effect.provide(machineLayer(flags)))
).pipe(Command.withDescription("Show what apply would change on this machine"))

const apply = Command.make("apply", machineFlags, (flags) =>
  Effect.gen(function* () {
    const machinePlan = yield* Effect.flatMap(Effect.service(Planner), (planner) => planner.plan)
    const appliedChanges = yield* Effect.flatMap(Effect.service(Applier), (applier) => applier.apply(machinePlan))
    yield* Console.log(Report.applied(appliedChanges))
  }).pipe(Effect.provide(machineLayer(flags)))
).pipe(Command.withDescription("Write this machine's files"))

const yadm = Command.make(
  "yadm",
  {
    repo: Argument.Directory("repo", { mustExist: true }).pipe(
      Argument.withDescription("A checkout of the yadm repository (never $HOME)")
    ),
    out: Flag.String("out").pipe(Flag.withDescription("Where to write the layers")),
    machines: Flag.String("machine").pipe(
      Flag.withDescription("name=class,class:os, for example sthdev=home,omarchy:Linux"),
      Flag.atLeast(1)
    )
  },
  Effect.fn(function* ({ repo, out, machines }) {
    const summary = yield* importYadm({ repo, out, machines })
    yield* Console.log(summary)
  })
).pipe(Command.withDescription("Turn a yadm repository into okoume layers"))

const importCommand = Command.make("import").pipe(Command.withSubcommands([yadm]))

const oku = Command.make("oku").pipe(Command.withSubcommands([plan, apply, importCommand]))

Command.run(oku, { version: "0.1.0" }).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain)
