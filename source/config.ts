import fs from "node:fs"
import path from "node:path"
import {
  CAPABILITIES,
  CAPABILITY_CODES,
  CAPABILITY_DEFINITIONS,
  type CapabilityCode,
  type CapabilityId,
  type CapabilityInput,
  type CommerceModuleConfig,
  type CommerceModuleConfigInput,
  type OrderStatus,
} from "./types.ts"
import {COMMERCE_ERRORS, CommerceError} from "./errors.ts"

export const CONTRACT_VERSION = "1.0.0"
export const CONFIG_VERSION = 1
export const CONFIG_FILE = "raiton-kit-commerce.config.json"
export const MANIFEST_FILE = "raiton-kit-commerce.persistence.json"

const DEPENDENCIES: Record<CapabilityId, CapabilityId[]> = Object.fromEntries(
  CAPABILITY_DEFINITIONS.map(definition => [definition.id, [...definition.requires]]),
) as Record<CapabilityId, CapabilityId[]>

const CAPABILITY_ALIASES: Record<string, CapabilityId> = Object.fromEntries(
  CAPABILITY_DEFINITIONS.flatMap(definition => [
    [definition.id, definition.id],
    ...definition.aliases.map(alias => [alias, definition.id]),
  ]),
) as Record<string, CapabilityId>

const CAPABILITY_BY_CODE: Record<string, CapabilityId> = Object.fromEntries(
  CAPABILITY_DEFINITIONS.map(definition => [definition.code, definition.id]),
) as Record<string, CapabilityId>

const CURRENCY_PATTERN = /^[A-Z]{3}$/
const COUNTRY_PATTERN = /^[A-Z]{2}$/
const LOCALE_PATTERN = /^[a-zA-Z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/
const ORDER_STATUSES: OrderStatus[] = [
  "pending", "confirmed", "processing", "shipped", "delivered", "cancelled", "refunded", "returned",
]
const ORMS = ["prisma", "drizzle", "typeorm", "kysely", "sequelize", "generic"] as const
const DIALECTS = ["postgres", "mysql", "sqlite"] as const
const STRATEGIES = ["row", "schema", "database"] as const
const LOG_LEVELS = ["debug", "info", "warn", "error", "silent"] as const

export const DEFAULT_COMMERCE_CONFIG: CommerceModuleConfig = {
  capabilities: ["foundation", "catalog", "cart", "checkout", "orders", "inventory", "shipping", "returns", "promotions", "taxes"],
  multiTenant: false,
  currency: "EUR",
  defaultLocale: "fr-FR",
  defaultRegion: "FR",
  cart: {
    maxLines: 100,
    maxQuantityPerLine: 999,
    abandonmentMinutes: 60 * 24,
  },
  inventory: {
    defaultLocation: "default",
    reservationTtlSeconds: 900,
    lowStockThreshold: 5,
  },
  checkout: {
    ttlSeconds: 1800,
  },
  returns: {
    windowDays: 30,
    outOfWindowPolicy: "refuse",
    restockGoodItems: true,
  },
  orders: {
    cancellableStatuses: ["pending", "confirmed", "processing"],
  },
  taxes: {
    taxIncluded: false,
    allowFallback: false,
    fallbackRate: null,
  },
  payments: {
    provider: "fake",
  },
  persistence: {
    orm: undefined,
    dialect: "postgres",
    directory: "source/database",
    tablePrefix: "commerce_",
    strategy: "row",
    manifest: MANIFEST_FILE,
  },
  secrets: {
    signingKeyEnv: "COMMERCE_SIGNING_KEY",
    encryptionKeyEnv: "COMMERCE_ENCRYPTION_KEY",
  },
  observability: {
    logLevel: "info",
    metrics: false,
    traces: false,
  },
  quotas: {
    maxActiveCarts: 10000,
    maxProducts: 10000,
    maxOrdersPerDay: 10000,
  },
}

function isPlainObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function mergeDefined<T extends Record<string, any>>(base: T, patch?: Record<string, any>): T {
  const result: Record<string, any> = {...base}
  if (!patch) return result as T
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    if (isPlainObject(value) && isPlainObject(base[key])) {
      result[key] = mergeDefined(base[key], value)
    } else {
      result[key] = value
    }
  }
  return result as T
}

/** Normalize a capability spelling (canonical name, 3-digit code or alias). */
export function normalizeCapability(value: CapabilityInput): CapabilityId {
  const raw = String(value ?? "").trim().toLowerCase().replace(/[\s_]+/g, "-")
  if (!raw) {
    throw new CommerceError(COMMERCE_ERRORS.CAPABILITY_UNKNOWN, {
      capability: value,
      available: CAPABILITIES,
    })
  }
  const canonical = CAPABILITY_ALIASES[raw]
  if (canonical) return canonical
  const padded = /^[0-9]{1,3}$/.test(raw) ? raw.padStart(3, "0") : raw
  const byCode = CAPABILITY_BY_CODE[padded as CapabilityCode]
  if (byCode) return byCode
  throw new CommerceError(COMMERCE_ERRORS.CAPABILITY_UNKNOWN, {
    capability: value,
    available: CAPABILITIES,
    hint: `Utilisez un nom canonique: ${CAPABILITIES.join(", ")}.`,
  })
}

export function capabilityCode(capability: CapabilityInput): CapabilityCode {
  return CAPABILITY_DEFINITIONS.find(definition => definition.id === normalizeCapability(capability))!.code
}

/**
 * Resolve a capability list to canonical names in declaration order.
 * `foundation` is always implicit; any other missing dependency is a
 * configuration error and is never silently inferred.
 */
export function resolveCapabilities(input?: CapabilityInput[] | string): CapabilityId[] {
  const values = Array.isArray(input)
    ? input
    : typeof input === "string"
      ? input.split(",")
      : []
  const selected = new Set<CapabilityId>(["foundation"])
  for (const value of values) {
    if (value === undefined || value === null || String(value).trim() === "") continue
    selected.add(normalizeCapability(value))
  }
  for (const capability of selected) {
    for (const dependency of DEPENDENCIES[capability]) {
      if (!selected.has(dependency)) {
        throw new CommerceError(COMMERCE_ERRORS.CAPABILITY_DEPENDENCY, {
          capability,
          dependency,
          hint: `Activez "${dependency}" ou retirez "${capability}".`,
        })
      }
    }
  }
  return CAPABILITIES.filter(capability => selected.has(capability))
}

export function validateCapabilityComposition(config: CommerceModuleConfig): void {
  for (const capability of config.capabilities) {
    for (const dependency of DEPENDENCIES[capability]) {
      if (!config.capabilities.includes(dependency)) {
        throw new CommerceError(COMMERCE_ERRORS.CAPABILITY_DEPENDENCY, {capability, dependency})
      }
    }
  }
}

function issue(field: string, message: string): never {
  throw new CommerceError(COMMERCE_ERRORS.CONFIG_INVALID, {field, message})
}

function assertBounds(value: number, field: string, min: number, max: number, integer = true): void {
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    issue(field, `Valeur attendue: ${integer ? "entier" : "nombre"} entre ${min} et ${max}.`)
  }
}

function validateConfigValues(config: CommerceModuleConfig): void {
  if (!CURRENCY_PATTERN.test(config.currency)) {
    issue("currency", "Code devise ISO 4217 sur 3 lettres majuscules attendu.")
  }
  if (!LOCALE_PATTERN.test(config.defaultLocale)) {
    issue("defaultLocale", "Locale par défaut invalide.")
  }
  if (!COUNTRY_PATTERN.test(config.defaultRegion)) {
    issue("defaultRegion", "Code pays sur 2 lettres majuscules attendu.")
  }
  assertBounds(config.cart.maxLines, "cart.maxLines", 1, 1000)
  assertBounds(config.cart.maxQuantityPerLine, "cart.maxQuantityPerLine", 1, 10000)
  assertBounds(config.cart.abandonmentMinutes, "cart.abandonmentMinutes", 1, 43200)
  if (!config.inventory.defaultLocation.trim()) issue("inventory.defaultLocation", "Emplacement par défaut requis.")
  assertBounds(config.inventory.reservationTtlSeconds, "inventory.reservationTtlSeconds", 1, 604800)
  assertBounds(config.inventory.lowStockThreshold, "inventory.lowStockThreshold", 0, 1000000)
  assertBounds(config.checkout.ttlSeconds, "checkout.ttlSeconds", 1, 86400)
  assertBounds(config.returns.windowDays, "returns.windowDays", 1, 3650)
  if (!["refuse", "escalate"].includes(config.returns.outOfWindowPolicy)) {
    issue("returns.outOfWindowPolicy", "Valeur attendue: refuse ou escalate.")
  }
  if (!Array.isArray(config.orders.cancellableStatuses) || config.orders.cancellableStatuses.some(status => !ORDER_STATUSES.includes(status))) {
    issue("orders.cancellableStatuses", `Statuts autorisés: ${ORDER_STATUSES.join(", ")}.`)
  }
  if (config.taxes.allowFallback) {
    if (config.taxes.fallbackRate === null || !Number.isFinite(config.taxes.fallbackRate)
      || config.taxes.fallbackRate < 0 || config.taxes.fallbackRate > 100) {
      issue("taxes.fallbackRate", "Un taux de repli entre 0 et 100 est requis lorsque taxes.allowFallback est activé.")
    }
  } else if (config.taxes.fallbackRate !== null) {
    issue("taxes.fallbackRate", "Activez explicitement taxes.allowFallback avant de configurer un taux de repli.")
  }
  if (!["fake", "hook"].includes(config.payments.provider)) {
    issue("payments.provider", "Valeur attendue: fake ou hook.")
  }
  if (config.persistence.orm !== undefined && !(ORMS as readonly string[]).includes(config.persistence.orm)) {
    issue("persistence.orm", `ORM attendu: ${ORMS.join(", ")}.`)
  }
  if (!(DIALECTS as readonly string[]).includes(config.persistence.dialect)) {
    issue("persistence.dialect", "Dialecte attendu: postgres, mysql ou sqlite.")
  }
  if (!(STRATEGIES as readonly string[]).includes(config.persistence.strategy)) {
    issue("persistence.strategy", "Stratégie attendue: row, schema ou database.")
  }
  if (!(LOG_LEVELS as readonly string[]).includes(config.observability.logLevel)) {
    issue("observability.logLevel", "Niveau attendu: debug, info, warn, error ou silent.")
  }
  assertBounds(config.quotas.maxActiveCarts, "quotas.maxActiveCarts", 1, 10000000)
  assertBounds(config.quotas.maxProducts, "quotas.maxProducts", 1, 10000000)
  assertBounds(config.quotas.maxOrdersPerDay, "quotas.maxOrdersPerDay", 1, 10000000)
  const secret = config.secrets
  if (!secret.signingKeyEnv?.trim()) issue("secrets.signingKeyEnv", "Nom de variable d'environnement requis.")
  if (!secret.encryptionKeyEnv?.trim()) issue("secrets.encryptionKeyEnv", "Nom de variable d'environnement requis.")
}

export function resolveCommerceConfig(input: CommerceModuleConfigInput = {}): CommerceModuleConfig {
  const capabilities = resolveCapabilities(
    (input.capabilities ?? DEFAULT_COMMERCE_CONFIG.capabilities) as CapabilityInput[] | string,
  )
  const base = DEFAULT_COMMERCE_CONFIG
  const config: CommerceModuleConfig = {
    capabilities,
    multiTenant: input.multiTenant ?? base.multiTenant,
    currency: String(input.currency ?? base.currency).trim().toUpperCase(),
    defaultLocale: String(input.defaultLocale ?? base.defaultLocale).trim(),
    defaultRegion: String(input.defaultRegion ?? base.defaultRegion).trim().toUpperCase(),
    cart: mergeDefined(base.cart, input.cart),
    inventory: mergeDefined(base.inventory, input.inventory),
    checkout: mergeDefined(base.checkout, input.checkout),
    returns: mergeDefined(base.returns, input.returns),
    orders: {
      cancellableStatuses: input.orders?.cancellableStatuses
        ? [...input.orders.cancellableStatuses]
        : [...base.orders.cancellableStatuses],
    },
    taxes: mergeDefined(base.taxes, input.taxes),
    payments: mergeDefined(base.payments, input.payments),
    persistence: mergeDefined(base.persistence, input.persistence),
    secrets: mergeDefined(base.secrets, input.secrets),
    observability: mergeDefined(base.observability, input.observability),
    quotas: mergeDefined(base.quotas, input.quotas),
  }
  validateConfigValues(config)
  validateCapabilityComposition(config)
  return config
}

export function validateCommerceSecrets(
  config: CommerceModuleConfig,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const missing: Array<{name: string; description: string}> = []
  if (!env[config.secrets.signingKeyEnv]) {
    missing.push({name: config.secrets.signingKeyEnv, description: "Clé de signature des preuves et audits."})
  }
  if (!env[config.secrets.encryptionKeyEnv]) {
    missing.push({name: config.secrets.encryptionKeyEnv, description: "Clé de chiffrement des données sensibles."})
  }
  if (missing.length) {
    throw new CommerceError(COMMERCE_ERRORS.SECRET_MISSING, {
      missing: missing.map(entry => entry.name),
      issues: missing,
      hint: `Définissez ${missing.map(entry => entry.name).join(" et ")} dans l'environnement.`,
    })
  }
}

export function capabilityDefinition(capability: CapabilityInput) {
  return CAPABILITY_DEFINITIONS.find(definition => definition.id === normalizeCapability(capability))!
}

export function configPath(workdir: string): string | null {
  for (const candidate of [CONFIG_FILE, "raiton.kit-commerce.json"]) {
    const target = path.join(workdir, candidate)
    if (fs.existsSync(target)) return target
  }
  return null
}

export async function loadCommerceConfig(workdir: string): Promise<CommerceModuleConfigInput | null> {
  const file = configPath(workdir)
  if (file) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf-8"))
      if (!isPlainObject(parsed)) {
        throw new Error("La configuration doit être un objet JSON.")
      }
      if (parsed.configVersion !== undefined && parsed.configVersion !== CONFIG_VERSION) {
        throw new CommerceError(COMMERCE_ERRORS.CONTRACT_INCOMPATIBLE, {
          file: path.relative(workdir, file),
          configVersion: parsed.configVersion,
          supported: CONFIG_VERSION,
        })
      }
      return parsed as CommerceModuleConfigInput
    } catch (error: any) {
      if (error instanceof CommerceError) throw error
      throw new CommerceError(COMMERCE_ERRORS.CONFIG_INVALID, {
        file: path.relative(workdir, file),
        message: error?.message ?? String(error),
      })
    }
  }
  return null
}

export async function loadResolvedCommerceConfig(workdir: string): Promise<CommerceModuleConfig> {
  return resolveCommerceConfig((await loadCommerceConfig(workdir)) ?? {})
}

export function writeCommerceConfig(workdir: string, config: CommerceModuleConfigInput, force = false): string {
  const existing = configPath(workdir)
  if (existing && !force) {
    throw new CommerceError(COMMERCE_ERRORS.IDEMPOTENCY_CONFLICT, {
      file: path.relative(workdir, existing),
      hint: "Utilisez --force pour remplacer la configuration existante.",
    })
  }
  const target = path.join(workdir, CONFIG_FILE)
  const payload = {configVersion: CONFIG_VERSION, ...config}
  fs.writeFileSync(target, `${JSON.stringify(payload, null, 2)}\n`, "utf-8")
  return target
}
