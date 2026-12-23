import {RaitonCommand} from "raiton/core"
import type {Command} from "commander"
import {KitCommerceCliService, type CliResult} from "../cli/service.ts"

function emit(result: CliResult, options: Record<string, any> = {}): void {
  if (result.data !== undefined) {
    if (options.json || options.ci) {
      process.stdout.write(JSON.stringify({
        code: result.code,
        ...((result.data && typeof result.data === "object" && !Array.isArray(result.data))
          ? result.data as object
          : {result: result.data}),
      }) + "\n")
    } else if (result.message) {
      process.stdout.write(`${result.message}\n`)
    } else if (typeof result.data === "string") {
      process.stdout.write(`${result.data}\n`)
    } else {
      process.stdout.write(JSON.stringify(result.data, null, 2) + "\n")
    }
  } else if (result.message) {
    if (options.json || options.ci) process.stdout.write(JSON.stringify({code: result.code, message: result.message}) + "\n")
    else process.stdout.write(`${result.message}\n`)
  }
  process.exitCode = result.code
}

export abstract class KitCommerceDomainCommand extends RaitonCommand {
  protected readonly service: KitCommerceCliService

  constructor(cli: Command, workdir: string, appdir = "") {
    super(cli, workdir, appdir)
    this.service = new KitCommerceCliService(workdir)
  }

  protected get commerceParent(): Command {
    const existing = this.cli.commands.find(command => command.name() === "kit-commerce")
    if (existing) return existing
    return this.cli
      .command("kit-commerce")
      .description("Kit commerce : catalogue, panier, checkout, commandes, stock, livraison, retours, promotions et taxes (@raiton/kit-commerce)")
  }

  protected define(parent: Command, name: string, description: string, configure: (command: Command) => void): Command {
    const existing = parent.commands.find(command => command.name() === name)
    if (existing) {
      if ((existing as any).__raitonKitCommerceCommand) return existing
      const index = parent.commands.indexOf(existing)
      if (index >= 0) (parent.commands as Command[]).splice(index, 1)
    }
    const command = parent.command(name).description(description)
    ;(command as any).__raitonKitCommerceCommand = true
    configure(command)
    return command
  }

  protected options(command: any): Record<string, any> {
    if (command && typeof command.opts === "function") return command.opts()
    return command && typeof command === "object" ? command : {}
  }

  protected async done(result: CliResult | Promise<CliResult>, options: Record<string, any> = {}): Promise<void> {
    emit(await result, options)
  }
}

export class InitCommand extends KitCommerceDomainCommand {
  readonly name = "init"
  readonly description = "Configure @raiton/kit-commerce dans une application Raiton"
  readonly version = "0.1.0-beta.2"

  register(): void {
    const parent = this.commerceParent
    this.define(parent, "init", this.description, command => {
      command
        .option("--yes", "Mode non interactif")
        .option("--capabilities <liste>", "Capacités séparées par des virgules (foundation, catalog, cart, checkout, orders, inventory, shipping, returns, promotions, taxes)")
        .option("--currency <devise>", "Devise ISO 4217 (EUR)")
        .option("--default-locale <locale>", "Locale par défaut")
        .option("--default-region <region>", "Région/pays par défaut (FR)")
        .option("--multi-tenant", "Active le mode multi-tenant")
        .option("--orm <orm>", "prisma, drizzle, typeorm, kysely, sequelize, generic")
        .option("--dialect <dialect>", "postgres, mysql, sqlite")
        .option("--directory <directory>", "Répertoire de persistance")
        .option("--with-persistence", "Génère les artefacts de persistance")
        .option("--dry-run", "Aucune écriture")
        .option("--force", "Remplace la configuration existante")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.init(this.options(cmd)), this.options(cmd)))
    })
  }
}

export class SeedCommand extends KitCommerceDomainCommand {
  readonly name = "seed"
  readonly description = "Charge un catalogue de démonstration (produit, variante, stock, taxe, livraison)"
  readonly version = "0.1.0-beta.2"

  register(): void {
    const parent = this.commerceParent
    this.define(parent, "seed", this.description, command => {
      command
        .option("--tenant-id <tenant>", "Tenant")
        .option("--dry-run", "Aucune écriture")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.seed(this.options(cmd)), this.options(cmd)))
    })
  }
}

export class DoctorCommand extends KitCommerceDomainCommand {
  readonly name = "doctor"
  readonly description = "Diagnostique le stock, les taxes, les checkouts et les dépendances"
  readonly version = "0.1.0-beta.2"

  register(): void {
    const parent = this.commerceParent
    this.define(parent, "doctor", this.description, command => {
      command
        .option("--orm <orm>", "ORM attendu dans le manifeste")
        .option("--json", "Sortie JSON")
        .option("--ci", "Sortie CI")
        .action((cmd: Command) => this.done(this.service.doctor(this.options(cmd)), this.options(cmd)))
    })
  }
}

export class CapabilitiesCommand extends KitCommerceDomainCommand {
  readonly name = "capabilities"
  readonly description = "Liste les capacités commerce et leur activation"
  readonly version = "0.1.0-beta.2"

  register(): void {
    const parent = this.commerceParent
    this.define(parent, "capabilities", this.description, command => {
      command
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.capabilities(this.options(cmd)), this.options(cmd)))
    })
  }
}

export class GenerateCommand extends KitCommerceDomainCommand {
  readonly name = "generate"
  readonly description = "Génère les artefacts de persistance ORM-agnostiques"
  readonly version = "0.1.0-beta.2"

  register(): void {
    const parent = this.commerceParent
    this.define(parent, "generate", this.description, command => {
      command
        .option("--orm <orm>", "prisma, drizzle, typeorm, kysely, sequelize, generic")
        .option("--dialect <dialect>", "postgres, mysql, sqlite")
        .option("--entity <nom>", "Entité(s) à générer")
        .option("--artifact <nom>", "Artefact(s) à générer")
        .option("--patch", "Met à jour les fichiers générés en préservant la zone d'extension")
        .option("--dry-run", "Aucune écriture")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.generate(this.options(cmd)), this.options(cmd)))
    })
  }
}

const DOMAIN_COMMANDS = [InitCommand, SeedCommand, DoctorCommand, CapabilitiesCommand, GenerateCommand]

export default class KitCommerceCommand extends KitCommerceDomainCommand {
  readonly name = "kit-commerce"
  readonly description = "Commerce (@raiton/kit-commerce)"
  readonly version = "0.1.0-beta.2"

  register(): void {
    const parent = this.commerceParent
    for (const CommandClass of DOMAIN_COMMANDS) {
      const command = new CommandClass(parent, this.workdir, this.appdir)
      command.register()
    }
  }
}

export {KitCommerceCommand}
