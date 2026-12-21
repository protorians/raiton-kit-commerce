import fs from "node:fs"
import path from "node:path"
import {
  MANIFEST_FILE,
  resolveCommerceConfig,
  validateCapabilityComposition,
  validateCommerceSecrets,
} from "./config.ts"
import {MemoryKitCommerceAdapter, validateKitCommerceAdapter} from "./adapters/memory.ts"
import {COMMERCE_ERRORS, CommerceError} from "./errors.ts"
import {CommerceEventPublisher, sanitizeCommerceData} from "./events.ts"
import * as eventsModule from "./events.ts"
import {CatalogService} from "./services/catalog.ts"
import {InventoryService} from "./services/inventory.ts"
import {PromotionsService} from "./services/promotions.ts"
import {TaxesService} from "./services/taxes.ts"
import {CartService} from "./services/cart.ts"
import {PaymentsService} from "./services/payments.ts"
import {OrdersService} from "./services/orders.ts"
import {ShippingService} from "./services/shipping.ts"
import {ReturnsService} from "./services/returns.ts"
import {CheckoutService} from "./services/checkout.ts"
import type {
  Audit,
  CapabilityId,
  CommerceContext,
  CommerceHealthCheck,
  CommerceHealthReport,
  CommerceHooks,
  CommerceModuleConfig,
  CommerceModuleConfigInput,
  KitCommerceAdapter,
} from "./types.ts"

let providedAdapter: KitCommerceAdapter | (() => KitCommerceAdapter) | null = null
let lastKernel: KitCommerceKernel | null = null

export function setKitCommerceAdapter(adapter: KitCommerceAdapter | (() => KitCommerceAdapter) | null): void {
  providedAdapter = adapter
}

export function getKitCommerceAdapter(): KitCommerceAdapter {
  if (!providedAdapter) return new MemoryKitCommerceAdapter()
  return typeof providedAdapter === "function" ? providedAdapter() : providedAdapter
}

export function getKitCommerceKernel(): KitCommerceKernel | null {
  return lastKernel
}

/** Pending migrations derived from the persistence manifest when an ORM is configured. */
export function pendingMigrations(config: CommerceModuleConfig, workdir: string = process.cwd()): string[] {
  const orm = config.persistence.orm
  if (!orm) return []
  const manifestPath = path.join(workdir, config.persistence.manifest || MANIFEST_FILE)
  if (!fs.existsSync(manifestPath)) return [`${orm}:initial`]
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"))
    const declared = Array.isArray(manifest.capabilities) ? manifest.capabilities : []
    const missing = config.capabilities.filter(capability => !declared.includes(capability))
    return missing.map(capability => `${orm}:${capability}`)
  } catch {
    return [`${orm}:manifest-invalid`]
  }
}

function isResolvedConfig(value: unknown): value is CommerceModuleConfig {
  const candidate = value as CommerceModuleConfig | undefined
  return Boolean(
    candidate
    && Array.isArray(candidate.capabilities)
    && candidate.cart
    && candidate.inventory
    && candidate.checkout
    && candidate.taxes
    && candidate.secrets
    && candidate.quotas
    && candidate.persistence,
  )
}

export interface KitCommerceKernelOptions {
  adapter?: KitCommerceAdapter
  now?: () => number
  validateSecrets?: boolean
  hooks?: CommerceHooks
  env?: NodeJS.ProcessEnv
}

export class KitCommerceKernel {
  readonly config: CommerceModuleConfig
  readonly adapter: KitCommerceAdapter
  readonly hooks: CommerceHooks
  readonly events: CommerceEventPublisher
  readonly catalog: CatalogService
  readonly inventory: InventoryService
  readonly promotions: PromotionsService
  readonly taxes: TaxesService
  readonly cart: CartService
  readonly payments: PaymentsService
  readonly orders: OrdersService
  readonly shipping: ShippingService
  readonly returns: ReturnsService
  readonly checkout: CheckoutService
  readonly eventsModule = eventsModule

  private readonly clock: () => number
  private readonly metricCounters = new Map<string, {success: number; error: number}>()

  constructor(
    config: CommerceModuleConfig,
    adapter: KitCommerceAdapter,
    clock: () => number = () => Date.now(),
    hooks: CommerceHooks = {},
  ) {
    validateKitCommerceAdapter(adapter)
    validateCapabilityComposition(config)
    const supported = new Set(adapter.capabilities.map(capability => String(capability)))
    const missing = config.capabilities.filter(capability => !supported.has(capability))
    if (missing.length) {
      throw new CommerceError(COMMERCE_ERRORS.ADAPTER_INCOMPLETE, {
        adapter: adapter.name,
        missingCapabilities: missing,
        supported: adapter.capabilities,
        hint: "Activez uniquement les capacités prises en charge ou régénérez l'adaptateur.",
      })
    }
    this.config = config
    this.adapter = adapter
    this.hooks = hooks
    this.clock = clock
    this.events = new CommerceEventPublisher()
    this.catalog = new CatalogService(this)
    this.inventory = new InventoryService(this)
    this.promotions = new PromotionsService(this)
    this.taxes = new TaxesService(this)
    this.cart = new CartService(this)
    this.payments = new PaymentsService(this)
    this.orders = new OrdersService(this)
    this.shipping = new ShippingService(this)
    this.returns = new ReturnsService(this)
    this.checkout = new CheckoutService(this)
  }

  now(): number {
    return this.clock()
  }

  iso(at?: number): string {
    return new Date(at ?? this.now()).toISOString()
  }

  /** Effective tenant boundary. Mono-tenant installations store tenantId = null. */
  tenantOf(ctx: CommerceContext = {}): string | null {
    if (!this.config.multiTenant) return null
    if (!ctx.tenantId || !String(ctx.tenantId).trim()) {
      throw new CommerceError(COMMERCE_ERRORS.TENANT_REQUIRED, {
        hint: "Le mode multi-tenant exige un tenant résolu côté serveur.",
      })
    }
    return String(ctx.tenantId)
  }

  assertCapability(capability: CapabilityId): void {
    if (!this.config.capabilities.includes(capability)) {
      throw new CommerceError(COMMERCE_ERRORS.CAPABILITY_DISABLED, {
        capability,
        active: this.config.capabilities,
        hint: "Activez la capacité dans la configuration ou via `raiton kit-commerce init`.",
      })
    }
  }

  async emit(
    definition: {name: string; version?: number},
    payload: Record<string, unknown>,
    ctx: CommerceContext = {},
  ): Promise<void> {
    const tenantId = this.config.multiTenant ? ctx.tenantId ?? null : null
    await this.events.publish(definition, payload, {
      tenantId,
      actorId: ctx.actorId ?? null,
      correlationId: ctx.correlationId ?? ctx.requestId ?? null,
    }, this.iso())
  }

  async audit(
    resourceType: string,
    resourceId: string,
    action: string,
    decision: string,
    ctx: CommerceContext = {},
    metadata?: Record<string, unknown>,
  ): Promise<Audit> {
    const tenantId = this.config.multiTenant ? ctx.tenantId ?? null : null
    const safeMetadata = metadata
      ? sanitizeCommerceData(metadata) as Record<string, unknown>
      : undefined
    let signature: string | null = null
    if (this.hooks.vault?.sign) {
      try {
        const signed = await this.hooks.vault.sign({resourceType, resourceId, action, decision, tenantId, metadata: safeMetadata})
        if (typeof signed === "string" && signed.length) signature = signed
      } catch {
        // A failing signer never blocks the business action; the audit stays unsigned.
      }
    }
    const audit = await this.adapter.audits.create({
      tenantId,
      actorId: ctx.actorId ?? null,
      resourceType,
      resourceId,
      action,
      decision,
      correlationId: ctx.correlationId ?? ctx.requestId ?? null,
      at: this.iso(),
      metadata: safeMetadata,
      signature,
    })
    await this.emit(eventsModule.AuditRecorded, {
      auditId: audit.id,
      resourceType,
      resourceId,
      action,
      decision,
    }, ctx)
    if (this.hooks.compliance?.evidence) {
      try {
        await this.hooks.compliance.evidence({
          resourceType,
          resourceId,
          action,
          decision,
          actorId: audit.actorId ?? null,
          tenantId: audit.tenantId ?? null,
          correlationId: audit.correlationId ?? null,
          metadata: audit.metadata,
        })
      } catch {
        // Compliance hook failures are observable by the host without corrupting the action.
      }
    }
    return audit
  }

  async notify(template: string, to: string | null | undefined, data?: Record<string, unknown>): Promise<void> {
    const hook = this.hooks.notify?.send
    if (!hook) return
    try {
      await hook({channel: "email", template, to: to ?? null, data: data ?? {}})
    } catch {
      // Notification failures never corrupt a committed business transaction.
    }
  }

  async safeHook(name: string, fn: () => unknown): Promise<void> {
    if (!fn) return
    try {
      await fn()
    } catch {
      // Optional ecosystem hooks are best-effort and never break the core flow.
      void name
    }
  }

  /** Record a metric only when observability.metrics is explicitly enabled. */
  recordMetric(operation: string, outcome: "success" | "error"): void {
    if (!this.config.observability.metrics) return
    const current = this.metricCounters.get(operation) ?? {success: 0, error: 0}
    current[outcome] += 1
    this.metricCounters.set(operation, current)
  }

  async track<T>(operation: string, fn: () => Promise<T> | T): Promise<T> {
    try {
      const result = await fn()
      this.recordMetric(operation, "success")
      return result
    } catch (error) {
      this.recordMetric(operation, "error")
      throw error
    }
  }

  metrics(): {enabled: boolean; counters: Record<string, {success: number; error: number}>} {
    return {
      enabled: this.config.observability.metrics,
      counters: Object.fromEntries([...this.metricCounters.entries()].map(([key, value]) => [key, {...value}])),
    }
  }

  async health(): Promise<CommerceHealthReport> {
    const checks: CommerceHealthCheck[] = []
    checks.push({
      name: "adapter",
      status: this.adapter.name ? "pass" : "fail",
      message: `Adaptateur ${this.adapter.name} ${this.adapter.version}`,
      remediation: this.adapter.name ? undefined : "Configurez un adaptateur de persistance.",
    })
    const supported = new Set(this.adapter.capabilities.map(capability => String(capability)))
    for (const capability of this.config.capabilities) {
      if (!supported.has(capability)) {
        checks.push({
          name: `capability:${capability}`,
          status: "fail",
          message: "Capacité non prise en charge par l'adaptateur",
          remediation: "Régénérez l'adaptateur pour cette capacité ou désactivez-la.",
        })
      } else {
        checks.push({name: `capability:${capability}`, status: "pass"})
      }
    }
    for (const [label, name] of [
      ["signature", this.config.secrets.signingKeyEnv],
      ["chiffrement", this.config.secrets.encryptionKeyEnv],
    ] as const) {
      checks.push(process.env[name]
        ? {name: `secret:${name}`, status: "pass"}
        : {
          name: `secret:${name}`,
          status: "fail",
          message: `Secret de ${label} absent`,
          remediation: `Définissez ${name} dans l'environnement.`,
        })
    }
    if (this.config.capabilities.includes("catalog")) {
      const products = await this.adapter.products.findMany()
      const broken: string[] = []
      for (const product of products) {
        if (product.status !== "active") continue
        const variants = await this.adapter.variants.findMany({productId: product.id})
        const publishable = variants.some(variant => variant.active && Number.isInteger(variant.price) && variant.price >= 0)
        if (!publishable) broken.push(product.id)
      }
      checks.push(broken.length > 0
        ? {
          name: "catalog",
          status: "fail",
          message: `${broken.length} produit(s) publié(s) sans variante active tarifée`,
          remediation: "Ajoutez une variante active ou archivez le produit via catalog.",
        }
        : {name: "catalog", status: "pass"})
    }
    if (this.config.capabilities.includes("inventory")) {
      const items = await this.adapter.inventory.findMany()
      const negative = items.filter(item => item.onHand < 0 || item.reserved < 0 || item.available < 0)
      checks.push(negative.length > 0
        ? {
          name: "stock:negative",
          status: "fail",
          message: `${negative.length} article(s) avec un stock négatif`,
          remediation: "Corrigez les réservations via inventory.release puis resynchronisez le stock.",
        }
        : {name: "stock:negative", status: "pass"})
      const low = items.filter(item => item.available <= item.threshold)
      if (low.length > 0) {
        checks.push({
          name: "stock:low",
          status: "warn",
          message: `${low.length} article(s) en stock bas`,
          remediation: "Réapprovisionnez via inventory.restock ou le job de synchronisation.",
        })
      } else {
        checks.push({name: "stock:low", status: "pass"})
      }
    }
    if (this.config.capabilities.includes("checkout")) {
      const checkouts = await this.adapter.checkouts.findMany({status: "pending"})
      const stuck = checkouts.filter(checkout => Date.parse(checkout.expiresAt) <= this.now())
      checks.push(stuck.length > 0
        ? {
          name: "checkouts:stuck",
          status: "warn",
          message: `${stuck.length} checkout(s) expiré(s) encore en attente`,
          remediation: "Exécutez le job commerce.checkout.expire ou CheckoutService.expireCheckouts().",
        }
        : {name: "checkouts:stuck", status: "pass"})
    }
    if (this.config.capabilities.includes("taxes")) {
      const rules = await this.adapter.taxRules.findMany({active: true})
      checks.push(rules.length === 0
        ? {
          name: "taxes",
          status: "warn",
          message: "Aucune règle de taxe active",
          remediation: "Créez une règle de taxe pour vos destinations ou activez explicitement taxes.allowFallback.",
        }
        : {name: "taxes", status: "pass"})
    }
    if (this.config.capabilities.includes("promotions")) {
      const promotions = await this.adapter.promotions.findMany({status: "active"})
      const expired = promotions.filter(promotion => promotion.endsAt && Date.parse(promotion.endsAt) <= this.now())
      checks.push(expired.length > 0
        ? {
          name: "promotions:expired",
          status: "warn",
          message: `${expired.length} promotion(s) expirée(s) encore active(s)`,
          remediation: "Exécutez le job commerce.promotion.cleanup.",
        }
        : {name: "promotions:expired", status: "pass"})
    }
    const migrations = pendingMigrations(this.config)
    if (migrations.length > 0) {
      checks.push({
        name: "migrations",
        status: "warn",
        message: `Migrations en attente: ${migrations.join(", ")}`,
        remediation: `Exécutez \`raiton kit-commerce generate --orm ${this.config.persistence.orm ?? "generic"}\` (aucune application automatique en production).`,
      })
    } else if (this.config.persistence.orm) {
      checks.push({name: "migrations", status: "pass"})
    }
    const status = checks.some(check => check.status === "fail")
      ? "unhealthy"
      : checks.some(check => check.status === "warn")
        ? "degraded"
        : "healthy"
    return {
      status,
      adapter: this.adapter.name,
      adapterVersion: this.adapter.version,
      capabilities: [...this.config.capabilities],
      pendingMigrations: migrations,
      checks,
    }
  }
}

export function createKitCommerceKernel(
  input: CommerceModuleConfigInput | CommerceModuleConfig = {},
  options: KitCommerceKernelOptions = {},
): KitCommerceKernel {
  const config = isResolvedConfig(input) ? input : resolveCommerceConfig(input)
  if (options.validateSecrets !== false) validateCommerceSecrets(config, options.env)
  const adapter = options.adapter ?? getKitCommerceAdapter()
  return new KitCommerceKernel(config, adapter, options.now, options.hooks)
}

/** Process-wide runtime consumed by handlers, controllers, MCP tools and CLI. */
export class KitCommerceRuntime {
  private static _instance: KitCommerceKernel | null = null

  static get current(): KitCommerceKernel | null {
    return this._instance
  }

  static configure(
    input: CommerceModuleConfigInput | CommerceModuleConfig,
    options: KitCommerceKernelOptions = {},
  ): KitCommerceKernel {
    const kernel = createKitCommerceKernel(input, options)
    this._instance = kernel
    lastKernel = kernel
    return kernel
  }

  static use(kernel: KitCommerceKernel): KitCommerceKernel {
    this._instance = kernel
    lastKernel = kernel
    return kernel
  }

  static require(): KitCommerceKernel {
    if (!this._instance) {
      throw new CommerceError(COMMERCE_ERRORS.ADAPTER_MISSING, {
        hint: "Montez KitCommercePlugin ou appelez KitCommerceRuntime.configure() avant d'utiliser @raiton/kit-commerce.",
      })
    }
    return this._instance
  }

  static reset(): void {
    this._instance = null
  }
}
