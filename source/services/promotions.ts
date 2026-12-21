import type {KitCommerceKernel} from "../kernel.ts"
import {COMMERCE_ERRORS, CommerceError} from "../errors.ts"
import {
  allocateProportional,
  assertInteger,
  assertNonEmptyString,
  assertNonNegativeInteger,
  assertPositiveInteger,
  normalizeCurrency,
  roundHalfUp,
  scopedFind,
} from "./helpers.ts"
import type {
  CommerceContext,
  Promotion,
  PromotionCalculation,
  PromotionInput,
  PromotionKind,
} from "../types.ts"

const KINDS: PromotionKind[] = ["percentage", "fixed", "free_shipping"]
const CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]*$/

export function normalizePromotionCode(code: unknown): string {
  const normalized = assertNonEmptyString(code, "code").toUpperCase()
  if (!CODE_PATTERN.test(normalized)) {
    throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "code", value: code})
  }
  return normalized
}

function normalizeDate(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === "") return null
  const parsed = Date.parse(String(value))
  if (!Number.isFinite(parsed)) {
    throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field, value, hint: "Date ISO 8601 attendue."})
  }
  return new Date(parsed).toISOString()
}

function stringArray(value: unknown, field: string): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) {
    throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field, value})
  }
  return [...new Set(value.map(entry => assertNonEmptyString(entry, field)))]
}

export interface PromotionLine {
  id: string
  variantId: string
  productId: string
  unitPrice: number
  quantity: number
}

export interface PromotionContext {
  customerKey: string
  currency: string
  codes: string[]
  lines: PromotionLine[]
  shippingCost: number
  subtotal?: number
}

export class PromotionsService {
  constructor(private readonly kernel: KitCommerceKernel) {}

  private get adapter() {
    return this.kernel.adapter
  }

  private normalizeFields(input: Partial<PromotionInput>, existing?: Promotion): {
    code: string
    kind: PromotionKind
    percent: number | null
    amount: number | null
    currency: string | null
    status: "active" | "archived"
    minSubtotal: number | null
    maxDiscount: number | null
    variantIds: string[]
    productIds: string[]
    categoryIds: string[]
    excludedVariantIds: string[]
    excludedProductIds: string[]
    excludedCategoryIds: string[]
    usageLimit: number | null
    perCustomerLimit: number | null
    priority: number
    startsAt: string | null
    endsAt: string | null
    incompatibleWith: string[]
    stackable: boolean
  } {
    const code = input.code !== undefined ? normalizePromotionCode(input.code) : existing?.code
    if (!code) throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "code"})
    const kind = (input.kind ?? existing?.kind) as PromotionKind
    if (!KINDS.includes(kind)) {
      throw new CommerceError(COMMERCE_ERRORS.PROMOTION_INVALID, {field: "kind", value: kind, allowed: KINDS})
    }
    let percent: number | null = input.percent !== undefined ? input.percent : existing?.percent ?? null
    let amount: number | null = input.amount !== undefined ? input.amount : existing?.amount ?? null
    let currency: string | null = input.currency !== undefined
      ? (input.currency ? normalizeCurrency(input.currency, "currency") : null)
      : existing?.currency ?? null
    if (kind === "percentage") {
      if (typeof percent !== "number" || !Number.isFinite(percent) || percent <= 0 || percent > 100) {
        throw new CommerceError(COMMERCE_ERRORS.PROMOTION_INVALID, {field: "percent", hint: "Pourcentage entre 0 exclu et 100 attendu."})
      }
      amount = null
    } else if (kind === "fixed") {
      amount = assertPositiveInteger(amount, "amount")
      currency = normalizeCurrency(currency ?? this.kernel.config.currency, "currency")
      percent = null
    } else {
      percent = null
      amount = null
      currency = null
    }
    const status = (input.status ?? existing?.status ?? "active") as "active" | "archived"
    if (!["active", "archived"].includes(status)) {
      throw new CommerceError(COMMERCE_ERRORS.PROMOTION_INVALID, {field: "status", value: status})
    }
    const minSubtotal = input.minSubtotal !== undefined
      ? (input.minSubtotal === null ? null : assertNonNegativeInteger(input.minSubtotal, "minSubtotal"))
      : existing?.minSubtotal ?? null
    const maxDiscount = input.maxDiscount !== undefined
      ? (input.maxDiscount === null ? null : assertPositiveInteger(input.maxDiscount, "maxDiscount"))
      : existing?.maxDiscount ?? null
    const usageLimit = input.usageLimit !== undefined
      ? (input.usageLimit === null ? null : assertPositiveInteger(input.usageLimit, "usageLimit"))
      : existing?.usageLimit ?? null
    const perCustomerLimit = input.perCustomerLimit !== undefined
      ? (input.perCustomerLimit === null ? null : assertPositiveInteger(input.perCustomerLimit, "perCustomerLimit"))
      : existing?.perCustomerLimit ?? null
    const startsAt = input.startsAt !== undefined ? normalizeDate(input.startsAt, "startsAt") : existing?.startsAt ?? null
    const endsAt = input.endsAt !== undefined ? normalizeDate(input.endsAt, "endsAt") : existing?.endsAt ?? null
    if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
      throw new CommerceError(COMMERCE_ERRORS.PROMOTION_INVALID, {field: "endsAt", hint: "endsAt doit être postérieur à startsAt."})
    }
    const priority = input.priority !== undefined ? assertInteger(input.priority, "priority", {min: -10000, max: 10000}) : existing?.priority ?? 0
    const stackable = input.stackable !== undefined ? Boolean(input.stackable) : existing?.stackable ?? true
    return {
      code,
      kind,
      percent,
      amount,
      currency,
      status,
      minSubtotal,
      maxDiscount,
      variantIds: input.variantIds !== undefined ? stringArray(input.variantIds, "variantIds") : existing?.variantIds ?? [],
      productIds: input.productIds !== undefined ? stringArray(input.productIds, "productIds") : existing?.productIds ?? [],
      categoryIds: input.categoryIds !== undefined ? stringArray(input.categoryIds, "categoryIds") : existing?.categoryIds ?? [],
      excludedVariantIds: input.excludedVariantIds !== undefined ? stringArray(input.excludedVariantIds, "excludedVariantIds") : existing?.excludedVariantIds ?? [],
      excludedProductIds: input.excludedProductIds !== undefined ? stringArray(input.excludedProductIds, "excludedProductIds") : existing?.excludedProductIds ?? [],
      excludedCategoryIds: input.excludedCategoryIds !== undefined ? stringArray(input.excludedCategoryIds, "excludedCategoryIds") : existing?.excludedCategoryIds ?? [],
      usageLimit,
      perCustomerLimit,
      priority,
      startsAt,
      endsAt,
      incompatibleWith: input.incompatibleWith !== undefined
        ? stringArray(input.incompatibleWith, "incompatibleWith").map(code => code.toUpperCase())
        : existing?.incompatibleWith ?? [],
      stackable,
    }
  }

  async createPromotion(input: PromotionInput, ctx: CommerceContext = {}): Promise<Promotion> {
    this.kernel.assertCapability("promotions")
    const tenantId = this.kernel.tenantOf(ctx)
    const fields = this.normalizeFields(input)
    const existing = await this.adapter.promotions.findOne({tenantId, code: fields.code})
    if (existing) throw new CommerceError(COMMERCE_ERRORS.PROMOTION_CONFLICT, {code: fields.code})
    const promotion = await this.adapter.promotions.create({
      tenantId,
      ...fields,
      name: input.name ?? null,
      description: input.description ?? null,
      usedCount: 0,
      usageByCustomer: {},
    })
    await this.kernel.audit("promotion", promotion.id, "create", "allow", ctx, {code: promotion.code, kind: promotion.kind})
    return promotion
  }

  async updatePromotion(id: string, patch: Partial<PromotionInput>, ctx: CommerceContext = {}): Promise<Promotion> {
    this.kernel.assertCapability("promotions")
    const tenantId = this.kernel.tenantOf(ctx)
    const current = await scopedFind(this.adapter.promotions, id, tenantId)
    if (!current) throw new CommerceError(COMMERCE_ERRORS.PROMOTION_NOT_FOUND, {promotionId: id})
    const fields = this.normalizeFields(patch, current)
    if (fields.code !== current.code) {
      const conflict = await this.adapter.promotions.findOne({tenantId, code: fields.code})
      if (conflict && conflict.id !== current.id) throw new CommerceError(COMMERCE_ERRORS.PROMOTION_CONFLICT, {code: fields.code})
    }
    const updated = await this.adapter.promotions.update(current.id, {
      ...fields,
      ...(patch.name !== undefined ? {name: patch.name} : {}),
      ...(patch.description !== undefined ? {description: patch.description} : {}),
    })
    if (!updated) throw new CommerceError(COMMERCE_ERRORS.PROMOTION_NOT_FOUND, {promotionId: id})
    await this.kernel.audit("promotion", updated.id, "update", "allow", ctx, {code: updated.code})
    return updated
  }

  async getPromotion(id: string, ctx: CommerceContext = {}): Promise<Promotion> {
    this.kernel.assertCapability("promotions")
    const tenantId = this.kernel.tenantOf(ctx)
    const promotion = await scopedFind(this.adapter.promotions, id, tenantId)
    if (!promotion) throw new CommerceError(COMMERCE_ERRORS.PROMOTION_NOT_FOUND, {promotionId: id})
    return promotion
  }

  async getPromotionByCode(code: string, ctx: CommerceContext = {}): Promise<Promotion | null> {
    this.kernel.assertCapability("promotions")
    const tenantId = this.kernel.tenantOf(ctx)
    return this.adapter.promotions.findOne({tenantId, code: code.trim().toUpperCase()})
  }

  async listPromotions(
    filters: {status?: "active" | "archived"} = {},
    ctx: CommerceContext = {},
  ): Promise<Promotion[]> {
    this.kernel.assertCapability("promotions")
    const tenantId = this.kernel.tenantOf(ctx)
    const where: Partial<Promotion> = {tenantId}
    if (filters.status) where.status = filters.status
    const promotions = await this.adapter.promotions.findMany(where)
    return promotions.sort((left, right) => left.priority - right.priority || left.code.localeCompare(right.code))
  }

  private assertValidForCart(
    promotion: Promotion,
    params: {subtotal: number; currency: string; customerKey: string},
  ): void {
    const now = this.kernel.now()
    if (promotion.status !== "active") {
      if (promotion.endsAt && now > Date.parse(promotion.endsAt)) {
        throw new CommerceError(COMMERCE_ERRORS.PROMOTION_EXPIRED, {code: promotion.code, endsAt: promotion.endsAt})
      }
      throw new CommerceError(COMMERCE_ERRORS.PROMOTION_INVALID, {code: promotion.code, reason: "inactive"})
    }
    if (promotion.startsAt && now < Date.parse(promotion.startsAt)) {
      throw new CommerceError(COMMERCE_ERRORS.PROMOTION_INVALID, {code: promotion.code, reason: "not_started", startsAt: promotion.startsAt})
    }
    if (promotion.endsAt && now > Date.parse(promotion.endsAt)) {
      throw new CommerceError(COMMERCE_ERRORS.PROMOTION_EXPIRED, {code: promotion.code, endsAt: promotion.endsAt})
    }
    if (promotion.usageLimit !== null && promotion.usageLimit !== undefined && promotion.usedCount >= promotion.usageLimit) {
      throw new CommerceError(COMMERCE_ERRORS.PROMOTION_EXHAUSTED, {
        code: promotion.code,
        dimension: "total",
        limit: promotion.usageLimit,
        usedCount: promotion.usedCount,
      })
    }
    if (promotion.perCustomerLimit !== null && promotion.perCustomerLimit !== undefined) {
      const used = promotion.usageByCustomer?.[params.customerKey] ?? 0
      if (used >= promotion.perCustomerLimit) {
        throw new CommerceError(COMMERCE_ERRORS.PROMOTION_EXHAUSTED, {
          code: promotion.code,
          dimension: "per_customer",
          limit: promotion.perCustomerLimit,
          used,
        })
      }
    }
    if (promotion.minSubtotal !== null && promotion.minSubtotal !== undefined && params.subtotal < promotion.minSubtotal) {
      throw new CommerceError(COMMERCE_ERRORS.PROMOTION_INVALID, {
        code: promotion.code,
        reason: "min_subtotal",
        minSubtotal: promotion.minSubtotal,
        subtotal: params.subtotal,
      })
    }
    if (promotion.kind === "fixed" && promotion.currency && promotion.currency !== params.currency) {
      throw new CommerceError(COMMERCE_ERRORS.PROMOTION_INVALID, {
        code: promotion.code,
        reason: "currency",
        expected: params.currency,
        actual: promotion.currency,
      })
    }
  }

  private assertCompatibility(promotions: Promotion[]): void {
    if (promotions.length < 2) return
    for (const promotion of promotions) {
      if (!promotion.stackable) {
        throw new CommerceError(COMMERCE_ERRORS.PROMOTION_INCOMPATIBLE, {
          codes: promotions.map(entry => entry.code),
          reason: "not_stackable",
          code: promotion.code,
        })
      }
    }
    for (let i = 0; i < promotions.length; i += 1) {
      for (let j = i + 1; j < promotions.length; j += 1) {
        const left = promotions[i]
        const right = promotions[j]
        if (left.incompatibleWith.includes(right.code) || right.incompatibleWith.includes(left.code)) {
          throw new CommerceError(COMMERCE_ERRORS.PROMOTION_INCOMPATIBLE, {
            codes: [left.code, right.code],
            reason: "incompatible",
          })
        }
      }
    }
  }

  /** Server-side promotion calculation. Client prices are never trusted. */
  async calculate(input: PromotionContext, ctx: CommerceContext = {}): Promise<PromotionCalculation> {
    this.kernel.assertCapability("promotions")
    const tenantId = this.kernel.tenantOf(ctx)
    const codes = [...new Set(input.codes.map(code => normalizePromotionCode(code)))]
    const empty: PromotionCalculation = {
      codes: [],
      discountTotal: 0,
      lineDiscounts: {},
      shippingDiscount: 0,
      freeShipping: false,
      promotions: [],
    }
    if (codes.length === 0) return empty
    const promotions: Promotion[] = []
    for (const code of codes) {
      const promotion = await this.adapter.promotions.findOne({tenantId, code})
      if (!promotion) throw new CommerceError(COMMERCE_ERRORS.PROMOTION_NOT_FOUND, {code})
      promotions.push(promotion)
    }
    const subtotal = input.subtotal ?? input.lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
    for (const promotion of promotions) {
      this.assertValidForCart(promotion, {subtotal, currency: input.currency, customerKey: input.customerKey})
    }
    this.assertCompatibility(promotions)

    const categoryCache = new Map<string, string[]>()
    for (const line of input.lines) {
      if (categoryCache.has(line.productId)) continue
      const product = await this.adapter.products.findById(line.productId)
      const valid = product && (product.tenantId ?? null) === tenantId
      categoryCache.set(line.productId, valid ? product!.categoryIds : [])
    }

    const remaining: Record<string, number> = {}
    for (const line of input.lines) remaining[line.id] = line.unitPrice * line.quantity
    const lineDiscounts: Record<string, number> = {}
    for (const line of input.lines) lineDiscounts[line.id] = 0
    let remainingShipping = Math.max(0, input.shippingCost)
    const applied: PromotionCalculation["promotions"] = []
    const sorted = [...promotions].sort((left, right) => right.priority - left.priority || left.code.localeCompare(right.code))

    for (const promotion of sorted) {
      const hasTargets = promotion.variantIds.length > 0 || promotion.productIds.length > 0 || promotion.categoryIds.length > 0
      const eligible = input.lines.filter(line => {
        const categories = categoryCache.get(line.productId) ?? []
        if (promotion.excludedVariantIds.includes(line.variantId)) return false
        if (promotion.excludedProductIds.includes(line.productId)) return false
        if (promotion.excludedCategoryIds.some(categoryId => categories.includes(categoryId))) return false
        if (!hasTargets) return true
        if (promotion.variantIds.length > 0 && promotion.variantIds.includes(line.variantId)) return true
        if (promotion.productIds.length > 0 && promotion.productIds.includes(line.productId)) return true
        if (promotion.categoryIds.length > 0 && promotion.categoryIds.some(categoryId => categories.includes(categoryId))) return true
        return false
      })
      if (promotion.kind === "free_shipping") {
        const shippingDiscount = remainingShipping
        remainingShipping = 0
        applied.push({code: promotion.code, discount: 0, shippingDiscount})
        continue
      }
      const eligibleEntries = eligible
        .filter(line => (remaining[line.id] ?? 0) > 0)
        .map(line => ({id: line.id, base: remaining[line.id]}))
      const eligibleBase = eligibleEntries.reduce((sum, entry) => sum + entry.base, 0)
      if (eligibleBase <= 0) {
        applied.push({code: promotion.code, discount: 0, shippingDiscount: 0})
        continue
      }
      let discount = 0
      if (promotion.kind === "percentage") {
        discount = roundHalfUp(eligibleBase * (promotion.percent ?? 0) / 100)
        if (promotion.maxDiscount !== null && promotion.maxDiscount !== undefined) {
          discount = Math.min(discount, promotion.maxDiscount)
        }
      } else if (promotion.kind === "fixed") {
        discount = Math.min(promotion.amount ?? 0, eligibleBase)
      }
      discount = Math.max(0, Math.min(discount, eligibleBase))
      if (discount > 0) {
        const allocation = allocateProportional(eligibleEntries, discount)
        for (const entry of eligibleEntries) {
          const share = allocation[entry.id] ?? 0
          remaining[entry.id] -= share
          lineDiscounts[entry.id] += share
        }
      }
      applied.push({code: promotion.code, discount, shippingDiscount: 0})
    }
    const discountTotal = Object.values(lineDiscounts).reduce((sum, value) => sum + value, 0)
    return {
      codes: sorted.map(promotion => promotion.code),
      discountTotal,
      lineDiscounts,
      shippingDiscount: Math.max(0, input.shippingCost - remainingShipping),
      freeShipping: input.shippingCost > 0 && remainingShipping === 0 && sorted.some(promotion => promotion.kind === "free_shipping"),
      promotions: applied,
    }
  }

  /** Increments usage counters when an order is confirmed. */
  async recordUsage(code: string, customerKey: string, ctx: CommerceContext = {}): Promise<void> {
    const tenantId = this.kernel.tenantOf(ctx)
    const promotion = await this.adapter.promotions.findOne({tenantId, code: normalizePromotionCode(code)})
    if (!promotion) return
    const usageByCustomer = {...promotion.usageByCustomer}
    usageByCustomer[customerKey] = (usageByCustomer[customerKey] ?? 0) + 1
    await this.adapter.promotions.update(promotion.id, {
      usedCount: promotion.usedCount + 1,
      usageByCustomer,
    })
  }

  /** Archives promotions past their end date. */
  async cleanupExpiredPromotions(ctx: CommerceContext = {}, allTenants = false): Promise<number> {
    this.kernel.assertCapability("promotions")
    const tenantId = allTenants ? undefined : this.kernel.tenantOf(ctx)
    const where: Partial<Promotion> = {status: "active"}
    if (tenantId !== undefined) where.tenantId = tenantId
    const promotions = await this.adapter.promotions.findMany(where)
    const now = this.kernel.now()
    let archived = 0
    for (const promotion of promotions) {
      if (!promotion.endsAt || Date.parse(promotion.endsAt) > now) continue
      await this.adapter.promotions.update(promotion.id, {status: "archived"})
      await this.kernel.audit("promotion", promotion.id, "archive.expired", "allow", {
        ...ctx,
        tenantId: promotion.tenantId ?? ctx.tenantId ?? null,
      }, {code: promotion.code})
      archived += 1
    }
    return archived
  }
}
