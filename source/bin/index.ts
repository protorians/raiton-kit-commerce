#!/usr/bin/env node
import "reflect-metadata"
import {Command} from "commander"
import {RaitonCommands, RaitonConfig} from "raiton/core"
import KitCommerceCommand from "../commands/definitions.ts"

const cli = new Command().name("raiton-kit-commerce").version("0.1.0-beta.2")

try {
  await RaitonConfig.sync(process.cwd())
} catch {
  // The standalone binary remains usable outside a Raiton project; project
  // commands report a clear prerequisite error instead of crashing.
}

const appdir = new URL("../..", import.meta.url).pathname
const harvester = new RaitonCommands(cli, appdir, process.cwd())
await harvester.harvest()
const commerceCommand = cli.commands.find(command => command.name() === "kit-commerce")
if (!commerceCommand || !commerceCommand.commands.some(command => command.name() === "init")) {
  const command = new KitCommerceCommand(cli, process.cwd(), appdir)
  command.register()
}
cli.parse(process.argv)
