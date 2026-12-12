import { NodeRuntime } from "@effect/platform-node"
import { main } from "./attribution.ts"

NodeRuntime.runMain(main(process.argv))
