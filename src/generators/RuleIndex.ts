import { Array, Order } from "effect"
import { type DesiredFiles, textOrEmpty } from "../domain/Desired.ts"
import * as HomePath from "../domain/HomePath.ts"
import { fill } from "../domain/Source.ts"
import { whenOf } from "./RuleText.ts"

const ruleName = (directory: HomePath.HomePath) => (path: HomePath.HomePath) =>
  path.slice(directory.length + 1).replace(/\.md$/, "")

const isRule = (directory: HomePath.HomePath) => (path: HomePath.HomePath) =>
  path.endsWith(".md") && !path.slice(directory.length + 1).includes("/")

export const render = (options: {
  readonly header: string
  readonly row: string
  readonly directory: HomePath.HomePath
  readonly desired: DesiredFiles
}) => {
  const underDirectory = Array.filter(Array.fromIterable(options.desired.keys()), HomePath.isUnder(options.directory))
  const rules = Array.sort(Array.filter(underDirectory, isRule(options.directory)), Order.String)

  const rows = Array.map(rules, (path) =>
    fill(options.row, {
      name: ruleName(options.directory)(path),
      when: whenOf(textOrEmpty(options.desired.get(path))).replace(/\|/g, "\\|")
    })
  )

  return `${options.header}${Array.map(rows, (row) => `${row}\n`).join("")}`
}
