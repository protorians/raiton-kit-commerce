import type {KitCommerceKernel} from "../kernel.ts"
import {COMMERCE_ERRORS, CommerceError} from "../errors.ts"
import {
  assertInteger,
  assertNonEmptyString,
  assertNonNegativeInteger,
  assertPositiveInteger,
  normalizeDestination,
  roundHalfUp,
  scopedFind,
} from "./helpers.ts"
import type {
  CommerceContext,
  Destination,
  TaxCalculationLine,
  TaxCalculationResult,
  TaxLineResult,
  TaxQuoteInput,
  TaxRule,
} from "../types.ts"

export interface TaxRuleInput {
  name: string
  country: string
  region?: string | null
  categoryId?: string | null
  productId?: string | null
  variantId?: string | null
  rate: number
  exempt?: boolean
  priority?: number
  active?: boolean
}

/**
 * Destination tax rules. Never invents a rate for an unknown jurisdiction:
 * an unresolved destination fails with COMMERCE_TAX_RATE_MISSING unless an
 * explicit fallback rate is enabled in configuration.
 *
 * Rounding is deterministic half-up (`Math.floor(x + 0.5)`) on minor units.
 * When taxes are included in prices, tax = round(gross * rate / (100 + rate)).
 */
export class TaxesService {
  constructor(private readonly kernel: KitCommerceKernel) {}

  private get adapter() {
    return this.kernel.adapter
  }

  async createRule(input: TaxRuleInput, ctx: CommerceContext = {}): Promise<TaxRule> {
    this.kernel.assertCapability("taxes")
    const tenantId = this.kernel.tenantOf(ctx)
    const name = assertNonEmptyString(input.name, "name")
    const country = String(input.country ?? "").trim().toUpperCase()
    if (!/^[A-Z]{2}$/.test(country)) {
      throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "country", value: input.country})
    }
    const region = input.region === undefined || input.region === null || String(input.region).trim() === ""
      ? null
      : String(input.region).trim().toUpperCase()
    const targets = [input.categoryId, input.productId, input.variantId].filter(value => value !== undefined && value !== null && value !== "")
    if (targets.length > 1) {
      throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {
        field: "target",
        hint: "Une règle de taxe cible au plus un variant, produit ou catégorie.",
      })
    }
    if (input.categoryId) {
      const category = await scopedFind(this.adapter.categories, input.categoryId, tenantId)
      if (!category) throw new CommerceError(COMMERCE_ERRORS.CATEGORY_NOT_FOUND, {categoryId: input.categoryId})
    }
    if (input.productId) {
      const product = await scopedFind(this.adapter.products, input.productId, tenantId)
      if (!product) throw new CommerceError(COMMERCE_ERRORS.PRODUCT_NOT_FOUND, {productId: input.productId})
    }
    if (input.variantId) {
      const variant = await scopedFind(this.adapter.variants, input.variantId, tenantId)
      if (!variant) throw new CommerceError(COMMERCE_ERRORS.VARIANT_NOT_FOUND, {variantId: input.variantId})
    }
    const exempt = input.exempt ?? false
    const rate = exempt ? 0 : Number(input.rate)
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {
        field: "rate",
        value: input.rate,
        hint: "Taux entre 0 et 100 attendu.",
      })
    }
    const priority = input.priority === undefined ? 0 : assertInteger(input.priority, "priority", {min: -10000, max: 10000})
    const active = input.active ?? true
    const duplicate = (await this.adapter.taxRules.findMany({tenantId})).find(rule =>
      rule.country === country
      && (rule.region ?? null) === region
      && (rule.categoryId ?? null) === (input.categoryId ?? null)
      && (rule.productId ?? null) === (input.productId ?? null)
      && (rule.variantId ?? null) === (input.variantId ?? null),
    )
    if (duplicate) throw new CommerceError(COMMERCE_ERRORS.TAX_RULE_CONFLICT, {existing: duplicate.id})
    const rule = await this.adapter.taxRules.create({
      tenantId,
      name,
      country,
      region,
      categoryId: input.categoryId ?? null,
      productId: input.productId ?? null,
      variantId: input.variantId ?? null,
      rate,
      exempt,
      priority,
      active,
    })
    await this.kernel.audit("taxRule", rule.id, "create", "allow", ctx, {country, region, rate, exempt})
    return rule
  }

  async updateRule(id: string, patch: Partial<TaxRuleInput>, ctx: CommerceContext = {}): Promise<TaxRule> {
    this.kernel.assertCapability("taxes")
    const tenantId = this.kernel.tenantOf(ctx)
    const current = await scopedFind(this.adapter.taxRules, id, tenantId)
    if (!current) throw new CommerceError(COMMERCE_ERRORS.TAX_RULE_NOT_FOUND, {ruleId: id})
    const next: Partial<TaxRule> = {}
    if (patch.name !== undefined) next.name = assertNonEmptyString(patch.name, "name")
    if (patch.exempt !== undefined) {
      next.exempt = Boolean(patch.exempt)
      if (next.exempt) next.rate = 0
    }
    if (patch.rate !== undefined) {
      const rate = Number(patch.rate)
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
        throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "rate", value: patch.rate})
      }
      next.rate = next.exempt ? 0 : rate
    }
    if (patch.priority !== undefined) next.priority = assertInteger(patch.priority, "priority", {min: -10000, max: 10000})
    if (patch.active !== undefined) next.active = Boolean(patch.active)
    const updated = await this.adapter.taxRules.update(current.id, next)
    if (!updated) throw new CommerceError(COMMERCE_ERRORS.TAX_RULE_NOT_FOUND, {ruleId: id})
    await this.kernel.audit("taxRule", updated.id, "update", "allow", ctx, {fields: Object.keys(next)})
    return updated
  }

  async getRule(id: string, ctx: CommerceContext = {}): Promise<TaxRule> {
    this.kernel.assertCapability("taxes")
    const tenantId = this.kernel.tenantOf(ctx)
    const rule = await scopedFind(this.adapter.taxRules, id, tenantId)
    if (!rule) throw new CommerceError(COMMERCE_ERRORS.TAX_RULE_NOT_FOUND, {ruleId: id})
    return rule
  }

  async listRules(
    filters: {country?: string; active?: boolean} = {},
    ctx: CommerceContext = {},
  ): Promise<TaxRule[]> {
    this.kernel.assertCapability("taxes")
    const tenantId = this.kernel.tenantOf(ctx)
    const where: Partial<TaxRule> = {tenantId}
    if (filters.country) where.country = filters.country.trim().toUpperCase()
    if (filters.active !== undefined) where.active = filters.active
    const rules = await this.adapter.taxRules.findMany(where)
    return rules.sort((left, right) => left.country.localeCompare(right.country) || left.priority - right.priority || left.name.localeCompare(right.name))
  }

  private async categoriesFor(productId: string | null | undefined, tenantId: string | null): Promise<string[]> {
    if (!productId) return []
    const product = await this.adapter.products.findById(productId)
    if (!product || (product.tenantId ?? null) !== tenantId) return []
    return product.categoryIds
  }

  private async resolveRule(
    destination: Destination,
    line: {variantId: string; productId?: string | null; categoryIds: string[]},
    tenantId: string | null,
  ): Promise<TaxRule> {
    const hook = this.kernel.hooks.tax
    if (hook?.resolve) {
      try {
        const resolved = await hook.resolve({
          destination,
          variantId: line.variantId,
          productId: line.productId ?? null,
          categoryIds: line.categoryIds,
          tenantId,
        })
        if (resolved) return resolved
      } catch (error: any) {
        if (error instanceof CommerceError) throw error
        throw new CommerceError(COMMERCE_ERRORS.HOOK_FAILED, {
          hook: "tax.resolve",
          message: error?.message ?? String(error),
        })
      }
    }
    const rules = await this.adapter.taxRules.findMany({tenantId})
    let selected: {rule: TaxRule; score: number} | null = null
    for (const rule of rules) {
      if (!rule.active) continue
      if (rule.country !== destination.country) continue
      let regionMatch = 0
      if (rule.region) {
        if (!destination.region || rule.region !== destination.region) continue
        regionMatch = 1
      }
      let targetScore = 0
      if (rule.variantId) {
        if (rule.variantId !== line.variantId) continue
        targetScore = 8
      } else if (rule.productId) {
        if (rule.productId !== line.productId) continue
        targetScore = 4
      } else if (rule.categoryId) {
        if (!line.categoryIds.includes(rule.categoryId)) continue
        targetScore = 2
      }
      const score = targetScore + regionMatch
      if (!selected || score > selected.score
        || (score === selected.score && rule.priority > selected.rule.priority)
        || (score === selected.score && rule.priority === selected.rule.priority && rule.id.localeCompare(selected.rule.id) < 0)) {
        selected = {rule, score}
      }
    }
    if (selected) return selected.rule
    const config = this.kernel.config.taxes
    if (config.allowFallback && config.fallbackRate !== null) {
      const now = this.kernel.iso()
      return {
        id: "fallback",
        createdAt: now,
        updatedAt: now,
        tenantId,
        name: "fallback",
        country: destination.country,
        region: destination.region ?? null,
        rate: config.fallbackRate,
        exempt: config.fallbackRate === 0,
        priority: -1,
        active: true,
      }
    }
    throw new CommerceError(COMMERCE_ERRORS.TAX_RATE_MISSING, {
      country: destination.country,
      region: destination.region ?? null,
      variantId: line.variantId,
      hint: "Configurez une règle de taxe pour cette destination ou activez explicitement taxes.allowFallback.",
    })
  }

  async calculate(
    input: {destination: Destination; lines: TaxCalculationLine[]},
    ctx: CommerceContext = {},
  ): Promise<TaxCalculationResult> {
    this.kernel.assertCapability("taxes")
    const tenantId = this.kernel.tenantOf(ctx)
    const destination = normalizeDestination(input.destination, this.kernel.config.defaultRegion)
    const taxIncluded = this.kernel.config.taxes.taxIncluded
    const lines: TaxLineResult[] = []
    for (const line of input.lines) {
      const gross = assertNonNegativeInteger(line.grossAmount, "grossAmount")
      const categoryIds = line.categoryIds ?? await this.categoriesFor(line.productId, tenantId)
      const rule = await this.resolveRule(destination, {
        variantId: line.variantId,
        productId: line.productId ?? null,
        categoryIds,
      }, tenantId)
      let taxAmount = 0
      let netAmount = gross
      if (!rule.exempt && rule.rate > 0) {
        if (taxIncluded) {
          taxAmount = roundHalfUp((gross * rule.rate) / (100 + rule.rate))
          netAmount = gross - taxAmount
        } else {
          taxAmount = roundHalfUp((gross * rule.rate) / 100)
          netAmount = gross
        }
      }
      lines.push({
        lineId: line.lineId ?? null,
        rate: rule.rate,
        exempt: rule.exempt,
        ruleId: rule.id,
        ruleName: rule.name,
        grossAmount: gross,
        netAmount,
        taxAmount,
      })
    }
    const totalGross = lines.reduce((sum, line) => sum + line.grossAmount, 0)
    const totalNet = lines.reduce((sum, line) => sum + line.netAmount, 0)
    const totalTax = lines.reduce((sum, line) => sum + line.taxAmount, 0)
    return {lines, totalGross, totalNet, totalTax, taxIncluded, destination}
  }

  /** Server-side tax quote: always uses the persisted variant price. */
  async quote(input: TaxQuoteInput, ctx: CommerceContext = {}): Promise<TaxCalculationResult & {currency: string}> {
    this.kernel.assertCapability("taxes")
    const tenantId = this.kernel.tenantOf(ctx)
    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "lines", hint: "Au moins une ligne est requise."})
    }
    const lines: TaxCalculationLine[] = []
    let currency = this.kernel.config.currency
    for (const [index, item] of input.lines.entries()) {
      const quantity = assertPositiveInteger(item.quantity, `lines[${index}].quantity`)
      const variant = await scopedFind(this.adapter.variants, item.variantId, tenantId)
      if (!variant) throw new CommerceError(COMMERCE_ERRORS.VARIANT_NOT_FOUND, {variantId: item.variantId})
      currency = variant.currency
      const product = await scopedFind(this.adapter.products, variant.productId, tenantId)
      lines.push({
        lineId: `${item.variantId}:${index}`,
        variantId: variant.id,
        productId: variant.productId,
        categoryIds: product?.categoryIds ?? [],
        grossAmount: variant.price * quantity,
        quantity,
      })
    }
    const result = await this.calculate({destination: input.destination, lines}, ctx)
    return {...result, currency}
  }
}
