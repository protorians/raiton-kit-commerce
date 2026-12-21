import fs from "node:fs"
import path from "node:path"
import {
  CONFIG_FILE,
  DEFAULT_COMMERCE_CONFIG,
  MANIFEST_FILE,
  configPath,
  loadCommerceConfig,
  loadResolvedCommerceConfig,
  resolveCapabilities,
  resolveCommerceConfig,
  writeCommerceConfig,
} from "../config.ts"
import {COMMERCE_ERRORS, CommerceError, isCommerceError} from "../errors.ts"
import {MemoryKitCommerceAdapter} from "../adapters/memory.ts"
import {createKitCommerceKernel, KitCommerceKernel, KitCommerceRuntime} from "../kernel.ts"
import {applyPlan, buildPlan, checkAgainstManifest} from "../persistence/generator.ts"
import {CAPABILITY_DEFINITIONS, type CommerceModuleConfigInput} from "../types.ts"

export interface CliResult {
  code: number
  data?: unknown
  message?: string
}

const EXIT = {success: 0, error: 1, prerequisite: 2}

function result(code: number, data?: unknown, message?: string): CliResult {
  return {code, data, message}
}

function list(value: unknown): string[] | undefined {
  if (Array.isArray(value)) return value.map(String)
  if (typeof value !== "string" || !value.trim()) return undefined
  return value.split(",").map(item => item.trim()).filter(Boolean)
}

function boolean(value: unknown): boolean {
  return value === true || value === "true" || value === "1" || value === ""
}

function projectExists(workdir: string): boolean {
  return fs.existsSync(path.join(workdir, "package.json"))
}

function exitCodeFor(error: unknown): number {
  if (isCommerceError(error)) {
    if (error.status >= 500 || error.code === COMMERCE_ERRORS.CAPABILITY_DISABLED.code) return EXIT.prerequisite
    if ([COMMERCE_ERRORS.CAPABILITY_UNKNOWN.code, COMMERCE_ERRORS.CAPABILITY_DEPENDENCY.code, COMMERCE_ERRORS.CONFIG_INVALID.code].includes(error.code as any)) {
      return EXIT.prerequisite
    }
    return EXIT.error
  }
  return EXIT.error
}

function errorResult(error: unknown): CliResult {
  if (isCommerceError(error)) {
    return result(exitCodeFor(error), {error: true, ...error.toJSON()}, error.message)
  }
  const anyError = error as any
  const message = anyError?.message ?? String(error)
  return result(EXIT.error, {error: true, code: "COMMERCE_INTERNAL_ERROR", message}, message)
}

export class KitCommerceCliService {
  private kernelCache: KitCommerceKernel | null = null

  constructor(private readonly workdir: string = process.cwd()) {}

  /** Inject a configured kernel (useful for tests and embedded usage). */
  useKernel(kernel: KitCommerceKernel): this {
    this.kernelCache = kernel
    KitCommerceRuntime.use(kernel)
    return this
  }

  reset(): void {
    this.kernelCache = null
    KitCommerceRuntime.reset()
  }

  async kernel(options: {fresh?: boolean; validateSecrets?: boolean} = {}): Promise<KitCommerceKernel> {
    if (!options.fresh && this.kernelCache) {
      KitCommerceRuntime.use(this.kernelCache)
      return this.kernelCache
    }
    const config = await loadResolvedCommerceConfig(this.workdir)
    const kernel = createKitCommerceKernel(config, {
      adapter: new MemoryKitCommerceAdapter(),
      validateSecrets: options.validateSecrets ?? false,
    })
    this.kernelCache = kernel
    KitCommerceRuntime.use(kernel)
    return kernel
  }

  async init(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      if (!projectExists(this.workdir)) {
        return result(EXIT.prerequisite, {
          error: true,
          code: "NOT_A_PROJECT",
          message: "package.json introuvable dans le répertoire courant.",
        }, "package.json introuvable dans le répertoire courant.")
      }
      const existing = configPath(this.workdir)
      const dryRun = boolean(options.dryRun)
      if (existing && !boolean(options.force)) {
        return result(EXIT.error, {
          error: true,
          code: COMMERCE_ERRORS.IDEMPOTENCY_CONFLICT.code,
          file: path.relative(this.workdir, existing),
        }, "Une configuration existe déjà. Relancez avec --force pour la remplacer.")
      }
      const current = await loadCommerceConfig(this.workdir).catch(() => null)
      const capabilities = resolveCapabilities(
        options.capabilities ? list(options.capabilities)
          : current?.capabilities ? current.capabilities as any
            : DEFAULT_COMMERCE_CONFIG.capabilities,
      )
      const orm = options.orm ?? current?.persistence?.orm
      const dialect = options.dialect ?? current?.persistence?.dialect ?? "postgres"
      const directory = options.directory ?? current?.persistence?.directory ?? "source/commerce"
      const configInput: CommerceModuleConfigInput = {
        ...(current ?? {}),
        capabilities,
        multiTenant: options.multiTenant !== undefined ? boolean(options.multiTenant) : current?.multiTenant ?? false,
        ...(options.currency ? {currency: String(options.currency)} : {}),
        ...(options.defaultLocale ? {defaultLocale: String(options.defaultLocale)} : {}),
        ...(options.defaultRegion ? {defaultRegion: String(options.defaultRegion)} : {}),
        persistence: {
          ...(current?.persistence ?? {}),
          ...(orm ? {orm} : {}),
          dialect,
          directory,
          tablePrefix: "commerce_",
          strategy: "row",
          manifest: MANIFEST_FILE,
        },
      }
      const resolved = resolveCommerceConfig(configInput)
      const outputs: string[] = []
      if (!dryRun) {
        writeCommerceConfig(this.workdir, configInput, true)
        outputs.push(CONFIG_FILE)
        const cliManifest = path.join(this.workdir, "main.console.ts")
        if (!fs.existsSync(cliManifest)) {
          fs.writeFileSync(cliManifest, [
            "import {defineCli} from \"raiton/core\"",
            "",
            "export default defineCli({",
            "  packages: [\"@raiton/kit-commerce\"],",
            "})",
            "",
          ].join("\n"), "utf-8")
          outputs.push("main.console.ts")
        } else if (!fs.readFileSync(cliManifest, "utf-8").includes("@raiton/kit-commerce")) {
          outputs.push("main.console.ts (à compléter: packages: [\"@raiton/kit-commerce\"])")
        }
      } else {
        outputs.push(CONFIG_FILE)
      }
      if (boolean(options.withPersistence)) {
        const planOptions = {
          workdir: this.workdir,
          orm: (orm ?? "generic") as any,
          dialect: dialect as any,
          capabilities: resolved.capabilities,
          artifacts: ["schema", "model", "repository", "migration", "adapter"] as any,
          directory,
          mode: "create" as const,
        }
        const plan = buildPlan(planOptions)
        const applied = applyPlan(planOptions, plan, dryRun)
        if (applied.conflicts.length && !dryRun) {
          return result(EXIT.error, {conflicts: applied.conflicts, applied: applied.applied}, "Conflits de génération détectés.")
        }
        outputs.push(...applied.applied.map(file => file.path))
        if (!dryRun) outputs.push(MANIFEST_FILE)
      }
      return result(EXIT.success, {
        config: CONFIG_FILE,
        capabilities: resolved.capabilities,
        currency: resolved.currency,
        orm: orm ?? null,
        dialect,
        adapter: options.adapter ?? "memory",
        files: outputs,
        dryRun,
      }, dryRun
        ? `Configuration prête (${resolved.capabilities.join(", ")}), aucune écriture.`
        : `Initialisation terminée. Capacités actives: ${resolved.capabilities.join(", ")}.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async seed(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const config = await loadResolvedCommerceConfig(this.workdir)
      if (!config.capabilities.includes("catalog")) {
        return result(EXIT.prerequisite, {
          error: true,
          code: COMMERCE_ERRORS.CAPABILITY_DISABLED.code,
          capability: "catalog",
        }, "La capacité catalog est requise pour charger le catalogue de démonstration.")
      }
      const dryRun = boolean(options.dryRun)
      if (dryRun) {
        return result(EXIT.success, {
          dryRun: true,
          product: {slug: "demo-tshirt", title: "Demo T-Shirt", sku: "DEMO-TSHIRT-M", price: 2990, currency: config.currency},
          taxRule: config.capabilities.includes("taxes") ? {country: config.defaultRegion, rate: 20} : null,
          shippingOption: config.capabilities.includes("shipping") ? {code: "STANDARD", countries: [config.defaultRegion], rate: 490} : null,
          stock: {locationId: config.inventory.defaultLocation, quantity: 100},
        }, "Aperçu du catalogue de démonstration (aucune écriture).")
      }
      const kernel = await this.kernel()
      const ctx = {actorId: options.actorId ?? "cli", tenantId: options.tenantId ?? null, correlationId: null}
      let taxRuleId: string | null = null
      if (kernel.config.capabilities.includes("taxes")) {
        const existingRules = await kernel.taxes.listRules({country: kernel.config.defaultRegion}, ctx)
        if (existingRules.length === 0) {
          const rule = await kernel.taxes.createRule({
            name: `TVA ${kernel.config.defaultRegion} standard`,
            country: kernel.config.defaultRegion,
            rate: 20,
          }, ctx)
          taxRuleId = rule.id
        } else {
          taxRuleId = existingRules[0].id
        }
      }
      let shippingOptionCode: string | null = null
      if (kernel.config.capabilities.includes("shipping")) {
        const existingOptions = await kernel.shipping.listOptions({}, ctx)
        const existingStandard = existingOptions.find(option => option.code === "STANDARD")
        if (existingStandard) {
          shippingOptionCode = existingStandard.code
        } else {
          const option = await kernel.shipping.createOption({
            code: "STANDARD",
            name: "Standard",
            carrier: "fake",
            countries: [kernel.config.defaultRegion],
            rate: 490,
            freeAboveSubtotal: 5000,
          }, ctx)
          shippingOptionCode = option.code
        }
      }
      let productId: string
      let variantId: string
      let sku = "DEMO-TSHIRT-M"
      const existingProducts = await kernel.catalog.listProducts({search: "demo-tshirt"}, ctx)
      const existingProduct = existingProducts.find(product => product.slug === "demo-tshirt")
      if (existingProduct) {
        productId = existingProduct.id
        const existingVariant = existingProduct.variants.find(variant => variant.sku === sku)
        if (existingVariant) {
          variantId = existingVariant.id
        } else {
          const variant = await kernel.catalog.createVariant(productId, {
            sku,
            title: "M",
            price: 2990,
            currency: kernel.config.currency,
          }, ctx)
          variantId = variant.id
        }
        if (existingProduct.status !== "active") {
          await kernel.catalog.publishProduct(productId, ctx)
        }
      } else {
        const product = await kernel.catalog.createProduct({
          slug: "demo-tshirt",
          title: "Demo T-Shirt",
          description: "Produit de démonstration @raiton/kit-commerce",
          categoryIds: [],
          attributes: {demo: true},
        }, ctx)
        productId = product.id
        const variant = await kernel.catalog.createVariant(productId, {
          sku,
          title: "M",
          price: 2990,
          currency: kernel.config.currency,
          active: true,
          weightGrams: 200,
        }, ctx)
        variantId = variant.id
        await kernel.catalog.publishProduct(productId, ctx)
      }
      if (kernel.config.capabilities.includes("inventory")) {
        const existingItem = await kernel.inventory.getItem(variantId, kernel.config.inventory.defaultLocation, ctx)
        if (!existingItem) {
          await kernel.inventory.restock({
            variantId,
            locationId: kernel.config.inventory.defaultLocation,
            quantity: 100,
            threshold: 10,
          }, ctx)
        }
      }
      return result(EXIT.success, {
        productId,
        variantId,
        sku,
        price: 2990,
        currency: kernel.config.currency,
        taxRuleId,
        shippingOptionCode,
        inventory: kernel.config.capabilities.includes("inventory")
          ? {locationId: kernel.config.inventory.defaultLocation, quantity: 100}
          : null,
      }, `Catalogue de démonstration chargé : ${sku} (${productId}).`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async doctor(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const config = await loadResolvedCommerceConfig(this.workdir)
      if (options.orm) config.persistence.orm = options.orm
      const kernel = await this.kernel()
      const health = await kernel.health()
      const code = health.status === "healthy" ? EXIT.success : EXIT.prerequisite
      const failed = health.checks.filter(check => check.status !== "pass")
      return result(code, health, health.status === "healthy"
        ? `Diagnostic @raiton/kit-commerce: healthy (${health.adapter}, ${health.capabilities.length} capacité(s)).`
        : `Diagnostic @raiton/kit-commerce: ${health.status} (${failed.map(check => check.name).join(", ")}).`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async capabilities(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const input = await loadCommerceConfig(this.workdir) ?? {}
      const config = resolveCommerceConfig(input)
      const enabled = new Set(config.capabilities)
      const data = CAPABILITY_DEFINITIONS.map(definition => ({
        id: definition.id,
        code: definition.code,
        label: definition.label,
        requires: [...definition.requires],
        aliases: [...definition.aliases],
        enabled: enabled.has(definition.id),
        routes: [...definition.routes],
        commands: [...definition.commands],
        mcpTools: [...definition.mcpTools],
        events: [...definition.events],
      }))
      return result(EXIT.success, {capabilities: data, active: config.capabilities}, `Capacités actives: ${config.capabilities.join(", ")}.`)
    } catch (error) {
      return errorResult(error)
    }
  }

  async generate(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const config = await loadResolvedCommerceConfig(this.workdir)
      const orm = (options.orm ?? config.persistence.orm ?? "generic") as any
      const dialect = (options.dialect ?? config.persistence.dialect ?? "postgres") as any
      checkAgainstManifest(this.workdir, orm)
      const planOptions = {
        workdir: this.workdir,
        orm,
        dialect,
        capabilities: config.capabilities,
        entities: options.entity ? list(options.entity) : undefined,
        artifacts: options.artifact ? list(options.artifact) as any : undefined,
        tablePrefix: config.persistence.tablePrefix,
        tenantStrategy: config.persistence.strategy,
        directory: config.persistence.directory,
        mode: (options.patch ? "patch" : "create") as "create" | "patch",
      }
      const plan = buildPlan(planOptions)
      const dryRun = boolean(options.dryRun)
      const applied = applyPlan(planOptions, plan, dryRun)
      if (applied.conflicts.length) {
        return result(EXIT.error, {conflicts: applied.conflicts, applied: applied.applied}, "Conflits de génération détectés.")
      }
      return result(EXIT.success, {
        orm,
        dialect,
        files: applied.applied.map(file => file.path),
        manifest: MANIFEST_FILE,
        dryRun,
      }, `${applied.applied.length} fichier(s) généré(s).`)
    } catch (error) {
      return errorResult(error)
    }
  }
}
