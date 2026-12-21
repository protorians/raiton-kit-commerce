import type {Address, BaseRecord, Destination, Repository} from "../types.ts"
import {COMMERCE_ERRORS, CommerceError} from "../errors.ts"

/** Deterministic half-up rounding for non-negative monetary values. */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.floor(value + 0.5)
}

export function assertInteger(value: unknown, field: string, options: {min?: number; max?: number} = {}): number {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
    throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field, value, hint: `${field} doit être un entier.`})
  }
  if (options.min !== undefined && value < options.min) {
    throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field, value, min: options.min})
  }
  if (options.max !== undefined && value > options.max) {
    throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field, value, max: options.max})
  }
  return value
}

export function assertPositiveInteger(value: unknown, field: string, max?: number): number {
  return assertInteger(value, field, {min: 1, ...(max !== undefined ? {max} : {})})
}

export function assertNonNegativeInteger(value: unknown, field: string, max?: number): number {
  return assertInteger(value, field, {min: 0, ...(max !== undefined ? {max} : {})})
}

export function assertNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field, value})
  }
  return value.trim()
}

export function normalizeCurrency(value: unknown, field = "currency"): string {
  const currency = String(value ?? "").trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field, value, hint: "Code devise ISO 4217 sur 3 lettres attendu."})
  }
  return currency
}

export function normalizeDestination(input: Partial<Destination> | undefined, fallbackCountry: string): Destination {
  const country = String(input?.country ?? fallbackCountry).trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(country)) {
    throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "destination.country", value: input?.country})
  }
  const regionRaw = input?.region
  const region = regionRaw === undefined || regionRaw === null || String(regionRaw).trim() === ""
    ? null
    : String(regionRaw).trim().toUpperCase()
  return {country, region}
}

export function normalizeAddress(input: Address, field = "address"): Address {
  if (!input || typeof input !== "object") {
    throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field, hint: "Adresse requise."})
  }
  const fullName = assertNonEmptyString(input.fullName, `${field}.fullName`)
  const line1 = assertNonEmptyString(input.line1, `${field}.line1`)
  const postalCode = assertNonEmptyString(input.postalCode, `${field}.postalCode`)
  const city = assertNonEmptyString(input.city, `${field}.city`)
  const country = String(input.country ?? "").trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(country)) {
    throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: `${field}.country`, value: input.country})
  }
  const regionRaw = input.region
  const region = regionRaw === undefined || regionRaw === null || String(regionRaw).trim() === ""
    ? null
    : String(regionRaw).trim().toUpperCase()
  return {
    fullName,
    line1,
    line2: input.line2 ?? null,
    postalCode,
    city,
    region,
    country,
    phone: input.phone ?? null,
  }
}

export function customerKeyOf(cart: {customerId?: string | null; sessionId?: string | null; id?: string}): string {
  return cart.customerId ?? cart.sessionId ?? cart.id ?? "anonymous"
}

export async function scopedFind<T extends BaseRecord>(
  repository: Repository<T>,
  id: string,
  tenantId: string | null,
): Promise<T | null> {
  const record = await repository.findById(id)
  if (!record) return null
  if ((record.tenantId ?? null) !== (tenantId ?? null)) return null
  return record
}

const FORBIDDEN_CARD_KEYS = new Set([
  "card",
  "cardnumber",
  "card_number",
  "pan",
  "primaryaccountnumber",
  "primary_account_number",
  "cvv",
  "cvc",
  "cvv2",
  "cid",
  "securitycode",
  "security_code",
  "expiry",
  "expiration",
  "expirationdate",
  "exp_month",
  "expmonth",
  "exp_year",
  "expyear",
  "expmonthyear",
  "cardholder",
  "cardholdername",
  "card_holder",
  "trackdata",
  "track_data",
])

function normalizeKey(key: string): string {
  return key.trim().toLowerCase().replace(/[-\s]/g, "_")
}

/**
 * PCI-DSS guard: card data must never be accepted or stored. Any forbidden
 * key anywhere in the payload refuses the request with COMMERCE_PCI_VIOLATION.
 */
export function assertNoCardData(value: unknown, path = "payload", depth = 0): void {
  if (depth > 8 || value === null || value === undefined) return
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertNoCardData(entry, `${path}[${index}]`, depth + 1))
    return
  }
  if (typeof value !== "object") return
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const normalized = normalizeKey(key)
    if (FORBIDDEN_CARD_KEYS.has(normalized) || FORBIDDEN_CARD_KEYS.has(normalized.replace(/_/g, ""))) {
      throw new CommerceError(COMMERCE_ERRORS.PCI_VIOLATION, {
        field: `${path}.${key}`,
        hint: "Utilisez un jeton de paiement fourni par @raiton/payments.",
      })
    }
    if (entry && typeof entry === "object") assertNoCardData(entry, `${path}.${key}`, depth + 1)
  }
}

export function paginate<T>(items: T[], query: {limit?: number; offset?: number} = {}): T[] {
  const offset = Math.max(0, query.offset ?? 0)
  const limit = query.limit === undefined ? items.length : Math.max(0, query.limit)
  return items.slice(offset, offset + limit)
}

/**
 * Allocate an integer discount across eligible lines proportionally using the
 * largest-remainder method. Deterministic for a stable line order.
 */
export function allocateProportional(
  entries: Array<{id: string; base: number}>,
  amount: number,
): Record<string, number> {
  const result: Record<string, number> = {}
  for (const entry of entries) result[entry.id] = 0
  const totalBase = entries.reduce((sum, entry) => sum + entry.base, 0)
  const capped = Math.max(0, Math.min(amount, totalBase))
  if (totalBase <= 0 || capped <= 0) return result
  const remainders: Array<{id: string; fraction: number; index: number}> = []
  let allocated = 0
  entries.forEach((entry, index) => {
    const exact = (entry.base * capped) / totalBase
    const floor = Math.floor(exact)
    result[entry.id] = floor
    allocated += floor
    remainders.push({id: entry.id, fraction: exact - floor, index})
  })
  let left = capped - allocated
  remainders.sort((a, b) => b.fraction - a.fraction || a.index - b.index)
  let cursor = 0
  while (left > 0 && remainders.length > 0) {
    const target = remainders[cursor % remainders.length]
    if (result[target.id] < entries.find(entry => entry.id === target.id)!.base) {
      result[target.id] += 1
      left -= 1
    }
    cursor += 1
    if (cursor > remainders.length * capped + remainders.length) break
  }
  return result
}

export function averageWeight(rows: Array<{weightGrams?: number; quantity: number}>): number {
  return rows.reduce((sum, row) => sum + (row.weightGrams ?? 0) * row.quantity, 0)
}
