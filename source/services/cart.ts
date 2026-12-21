import type {KitCommerceKernel} from "../kernel.ts"
import {CartUpdated, PromotionApplied} from "../events.ts"
import {COMMERCE_ERRORS, CommerceError} from "../errors.ts"
import {
  assertPositiveInteger,
  customerKeyOf,
  normalizeCurrency,
  normalizeDestination,
  scopedFind,
} from "./helpers.ts"
import {normalizePromotionCode} from "./promotions.ts"
import type {
  Cart,
  CartLine,
  CartView,
  CommerceContext,
  CommerceTotals,
  Destination,
  InventoryItem,
  Product,
  Variant,
} from "../types.ts"

function zeroTotals(currency: string): CommerceTotals {
  return {subtotal: 0, discount: 0, tax: 0, shipping: 0, total: 0, currency}
}

export class CartService {
  constructor(private readonly kernel: KitCommerceKernel) {}

  private get adapter() {
    return this.kernel.adapter
  }

  private async findCart(cartId: string, tenantId: string | null): Promise<Cart> {
    const cart = await scopedFind(this.adapter.carts, cartId, tenantId)
    if (!cart) throw new CommerceError(COMMERCE_ERRORS.CART_NOT_FOUND, {cartId})
    return cart
  }

  private async linesOf(cartId: string): Promise<CartLine[]> {
    const lines = await this.adapter.cartLines.findMany({cartId})
    return lines.sort((left, right) => left.addedAt.localeCompare(right.addedAt) || left.id.localeCompare(right.id))
  }

  private assertActive(cart: Cart): void {
    if (cart.status !== "active") {
      throw new CommerceError(COMMERCE_ERRORS.CART_NOT_ACTIVE, {cartId: cart.id, status: cart.status})
    }
  }

  async createCart(
    input: {customerId?: string | null; sessionId?: string | null; currency?: string; destination?: Partial<Destination>},
    ctx: CommerceContext = {},
  ): Promise<CartView> {
    this.kernel.assertCapability("cart")
    const tenantId = this.kernel.tenantOf(ctx)
    const currency = normalizeCurrency(input.currency ?? this.kernel.config.currency, "currency")
    const destination = normalizeDestination(input.destination, this.kernel.config.defaultRegion)
    const activeCount = await this.adapter.carts.count({tenantId, status: "active"})
    if (activeCount >= this.kernel.config.quotas.maxActiveCarts) {
      throw new CommerceError(COMMERCE_ERRORS.QUOTA_EXCEEDED, {
        dimension: "activeCarts",
        limit: this.kernel.config.quotas.maxActiveCarts,
        current: activeCount,
      })
    }
    const cart = await this.adapter.carts.create({
      tenantId,
      customerId: input.customerId ?? null,
      sessionId: input.sessionId ?? null,
      currency,
      status: "active",
      destination,
      promotionCodes: [],
      shippingOptionCode: null,
      totals: zeroTotals(currency),
      lastActivityAt: this.kernel.iso(),
    })
    await this.kernel.audit("cart", cart.id, "create", "allow", ctx, {currency})
    return {...cart, lines: []}
  }

  async getCart(cartId: string, ctx: CommerceContext = {}): Promise<CartView> {
    this.kernel.assertCapability("cart")
    const tenantId = this.kernel.tenantOf(ctx)
    const cart = await this.findCart(cartId, tenantId)
    if (cart.status !== "active") {
      return {...cart, lines: await this.linesOf(cart.id)}
    }
    this.kernel.tenantOf(ctx)
    return this.recalculate(cart, ctx)
  }

  private async loadLineContext(line: CartLine, tenantId: string | null): Promise<{variant: Variant; product: Product}> {
    const variant = await scopedFind(this.adapter.variants, line.variantId, tenantId)
    if (!variant || !variant.active) {
      throw new CommerceError(COMMERCE_ERRORS.VARIANT_UNAVAILABLE, {variantId: line.variantId})
    }
    const product = await scopedFind(this.adapter.products, variant.productId, tenantId)
    if (!product || product.status !== "active") {
      throw new CommerceError(COMMERCE_ERRORS.VARIANT_UNAVAILABLE, {variantId: line.variantId, productId: variant.productId})
    }
    return {variant, product}
  }

  private async weightOf(lines: CartLine[], tenantId: string | null): Promise<number> {
    let weight = 0
    for (const line of lines) {
      const variant = await scopedFind(this.adapter.variants, line.variantId, tenantId)
      weight += (variant?.weightGrams ?? 0) * line.quantity
    }
    return weight
  }

  /**
   * Recalculates prices, promotions, taxes and shipping server-side from the
   * catalog and current rules. Persists updated lines and totals.
   */
  async recalculate(cart: Cart, ctx: CommerceContext = {}): Promise<CartView> {
    const tenantId = cart.tenantId ?? this.kernel.tenantOf(ctx)
    let lines = await this.linesOf(cart.id)
    if (lines.length === 0) {
      const updated = (await this.adapter.carts.update(cart.id, {
        totals: zeroTotals(cart.currency),
        lastActivityAt: this.kernel.iso(),
      })) ?? cart
      return {...updated, lines: []}
    }
    let subtotal = 0
    let weightGrams = 0
    const contexts = new Map<string, {variant: Variant; product: Product}>()
    const refreshedLines: CartLine[] = []
    for (const line of lines) {
      const {variant, product} = await this.loadLineContext(line, tenantId)
      if (variant.currency !== cart.currency) {
        throw new CommerceError(COMMERCE_ERRORS.CURRENCY_MISMATCH, {
          expected: cart.currency,
          actual: variant.currency,
          variantId: variant.id,
        })
      }
      const title = variant.title ?? product.title
      const updated = (await this.adapter.cartLines.update(line.id, {
        productId: product.id,
        sku: variant.sku,
        title,
        unitPrice: variant.price,
        currency: variant.currency,
      })) ?? line
      subtotal += variant.price * updated.quantity
      weightGrams += (variant.weightGrams ?? 0) * updated.quantity
      contexts.set(updated.id, {variant, product})
      refreshedLines.push(updated)
    }
    lines = refreshedLines

    let shippingRate = 0
    if (this.kernel.config.capabilities.includes("shipping") && cart.shippingOptionCode) {
      const quotes = await this.kernel.shipping.quote({
        code: cart.shippingOptionCode,
        country: cart.destination.country,
        region: cart.destination.region ?? null,
        weightGrams,
        subtotal,
        currency: cart.currency,
      }, ctx)
      shippingRate = quotes[0]?.rate ?? 0
    }

    let promotionCalculation = {
      discountTotal: 0,
      lineDiscounts: {} as Record<string, number>,
      shippingDiscount: 0,
      freeShipping: false,
    }
    if (this.kernel.config.capabilities.includes("promotions") && cart.promotionCodes.length > 0) {
      promotionCalculation = await this.kernel.promotions.calculate({
        customerKey: customerKeyOf(cart),
        currency: cart.currency,
        codes: cart.promotionCodes,
        subtotal,
        shippingCost: shippingRate,
        lines: lines.map(line => ({
          id: line.id,
          variantId: line.variantId,
          productId: line.productId,
          unitPrice: line.unitPrice,
          quantity: line.quantity,
        })),
      }, ctx)
    }

    const taxIncluded = this.kernel.config.taxes.taxIncluded
    let totalTax = 0
    const taxByLine = new Map<string, {taxAmount: number; taxRate: number}>()
    if (this.kernel.config.capabilities.includes("taxes")) {
      const taxLines = lines.map(line => {
        const context = contexts.get(line.id)!
        const discount = promotionCalculation.lineDiscounts[line.id] ?? 0
        return {
          lineId: line.id,
          variantId: line.variantId,
          productId: line.productId,
          categoryIds: context.product.categoryIds,
          grossAmount: line.unitPrice * line.quantity - discount,
        }
      })
      const calculation = await this.kernel.taxes.calculate({destination: cart.destination, lines: taxLines}, ctx)
      totalTax = calculation.totalTax
      for (const result of calculation.lines) {
        if (result.lineId) taxByLine.set(result.lineId, {taxAmount: result.taxAmount, taxRate: result.rate})
      }
    }

    const finalLines: CartLine[] = []
    for (const line of lines) {
      const discount = promotionCalculation.lineDiscounts[line.id] ?? 0
      const taxed = taxByLine.get(line.id) ?? {taxAmount: 0, taxRate: 0}
      const discounted = line.unitPrice * line.quantity - discount
      const total = taxIncluded ? discounted : discounted + taxed.taxAmount
      const updated = (await this.adapter.cartLines.update(line.id, {
        discount,
        taxAmount: taxed.taxAmount,
        taxRate: taxed.taxRate,
        total,
      })) ?? line
      finalLines.push(updated)
    }
    const discount = promotionCalculation.discountTotal
    const shipping = Math.max(0, shippingRate - promotionCalculation.shippingDiscount)
    const total = taxIncluded
      ? subtotal - discount + shipping
      : subtotal - discount + totalTax + shipping
    const totals: CommerceTotals = {
      subtotal,
      discount,
      tax: totalTax,
      shipping,
      total,
      currency: cart.currency,
    }
    const updatedCart = (await this.adapter.carts.update(cart.id, {
      totals,
      lastActivityAt: this.kernel.iso(),
    })) ?? cart
    return {...updatedCart, lines: finalLines}
  }

  private async emitCartUpdated(view: CartView, ctx: CommerceContext): Promise<void> {
    await this.kernel.emit(CartUpdated, {
      cartId: view.id,
      status: view.status,
      total: view.totals.total,
      currency: view.totals.currency,
      lineCount: view.lines.length,
    }, ctx)
  }

  private async assertStock(variantId: string, quantity: number, tenantId: string | null): Promise<void> {
    if (!this.kernel.config.capabilities.includes("inventory")) return
    const available = await this.kernel.inventory.availableForVariant(variantId, tenantId)
    if (available < quantity) {
      throw new CommerceError(COMMERCE_ERRORS.INSUFFICIENT_STOCK, {
        variantId,
        requested: quantity,
        available,
      })
    }
  }

  async addLine(cartId: string, input: {variantId: string; quantity: number}, ctx: CommerceContext = {}): Promise<CartView> {
    this.kernel.assertCapability("cart")
    const tenantId = this.kernel.tenantOf(ctx)
    const quantity = assertPositiveInteger(input.quantity, "quantity", this.kernel.config.cart.maxQuantityPerLine)
    const view = await this.adapter.transaction(async () => {
      const cart = await this.findCart(cartId, tenantId)
      this.assertActive(cart)
      const variant = await scopedFind(this.adapter.variants, input.variantId, tenantId)
      if (!variant || !variant.active) {
        throw new CommerceError(COMMERCE_ERRORS.VARIANT_UNAVAILABLE, {variantId: input.variantId})
      }
      const product = await scopedFind(this.adapter.products, variant.productId, tenantId)
      if (!product || product.status !== "active") {
        throw new CommerceError(COMMERCE_ERRORS.VARIANT_UNAVAILABLE, {variantId: input.variantId, productId: variant.productId})
      }
      if (variant.currency !== cart.currency) {
        throw new CommerceError(COMMERCE_ERRORS.CURRENCY_MISMATCH, {
          expected: cart.currency,
          actual: variant.currency,
        })
      }
      const lines = await this.linesOf(cart.id)
      const existing = lines.find(line => line.variantId === variant.id)
      const newQuantity = (existing?.quantity ?? 0) + quantity
      if (newQuantity > this.kernel.config.cart.maxQuantityPerLine) {
        throw new CommerceError(COMMERCE_ERRORS.CART_LIMIT, {
          field: "quantity",
          limit: this.kernel.config.cart.maxQuantityPerLine,
          requested: newQuantity,
        })
      }
      if (!existing && lines.length >= this.kernel.config.cart.maxLines) {
        throw new CommerceError(COMMERCE_ERRORS.CART_LIMIT, {
          field: "lines",
          limit: this.kernel.config.cart.maxLines,
        })
      }
      await this.assertStock(variant.id, newQuantity, tenantId)
      if (existing) {
        await this.adapter.cartLines.update(existing.id, {
          quantity: newQuantity,
          unitPrice: variant.price,
          sku: variant.sku,
          title: variant.title ?? product.title,
        })
      } else {
        await this.adapter.cartLines.create({
          tenantId,
          cartId: cart.id,
          variantId: variant.id,
          productId: product.id,
          sku: variant.sku,
          title: variant.title ?? product.title,
          quantity,
          unitPrice: variant.price,
          currency: variant.currency,
          discount: 0,
          taxAmount: 0,
          taxRate: 0,
          total: variant.price * quantity,
          addedAt: this.kernel.iso(),
        })
      }
      const recalculated = await this.recalculate(cart, ctx)
      await this.kernel.audit("cart", cart.id, "line.add", "allow", ctx, {variantId: variant.id, quantity})
      return recalculated
    })
    await this.emitCartUpdated(view, ctx)
    return view
  }

  async updateLine(
    cartId: string,
    lineId: string,
    input: {quantity: number},
    ctx: CommerceContext = {},
  ): Promise<CartView> {
    this.kernel.assertCapability("cart")
    const tenantId = this.kernel.tenantOf(ctx)
    if (typeof input.quantity !== "number" || !Number.isInteger(input.quantity) || input.quantity < 0) {
      throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "quantity", value: input.quantity})
    }
    if (input.quantity === 0) return this.removeLine(cartId, lineId, ctx)
    const quantity = assertPositiveInteger(input.quantity, "quantity", this.kernel.config.cart.maxQuantityPerLine)
    const view = await this.adapter.transaction(async () => {
      const cart = await this.findCart(cartId, tenantId)
      this.assertActive(cart)
      const line = await scopedFind(this.adapter.cartLines, lineId, tenantId)
      if (!line || line.cartId !== cart.id) {
        throw new CommerceError(COMMERCE_ERRORS.CART_LINE_NOT_FOUND, {cartId, lineId})
      }
      await this.assertStock(line.variantId, quantity, tenantId)
      await this.adapter.cartLines.update(line.id, {quantity})
      const recalculated = await this.recalculate(cart, ctx)
      await this.kernel.audit("cart", cart.id, "line.update", "allow", ctx, {lineId, quantity})
      return recalculated
    })
    await this.emitCartUpdated(view, ctx)
    return view
  }

  async removeLine(cartId: string, lineId: string, ctx: CommerceContext = {}): Promise<CartView> {
    this.kernel.assertCapability("cart")
    const tenantId = this.kernel.tenantOf(ctx)
    const view = await this.adapter.transaction(async () => {
      const cart = await this.findCart(cartId, tenantId)
      this.assertActive(cart)
      const line = await scopedFind(this.adapter.cartLines, lineId, tenantId)
      if (!line || line.cartId !== cart.id) {
        throw new CommerceError(COMMERCE_ERRORS.CART_LINE_NOT_FOUND, {cartId, lineId})
      }
      await this.adapter.cartLines.delete(line.id)
      const recalculated = await this.recalculate(cart, ctx)
      await this.kernel.audit("cart", cart.id, "line.remove", "allow", ctx, {lineId})
      return recalculated
    })
    await this.emitCartUpdated(view, ctx)
    return view
  }

  async mergeCarts(targetCartId: string, sourceCartId: string, ctx: CommerceContext = {}): Promise<CartView> {
    this.kernel.assertCapability("cart")
    const tenantId = this.kernel.tenantOf(ctx)
    if (targetCartId === sourceCartId) {
      throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "sourceCartId", hint: "Les paniers source et cible doivent différer."})
    }
    const view = await this.adapter.transaction(async () => {
      const target = await this.findCart(targetCartId, tenantId)
      const source = await this.findCart(sourceCartId, tenantId)
      this.assertActive(target)
      this.assertActive(source)
      if (target.currency !== source.currency) {
        throw new CommerceError(COMMERCE_ERRORS.CURRENCY_MISMATCH, {
          expected: target.currency,
          actual: source.currency,
        })
      }
      const targetLines = await this.linesOf(target.id)
      const sourceLines = await this.linesOf(source.id)
      const mergedQuantities = new Map<string, number>()
      for (const line of [...targetLines, ...sourceLines]) {
        mergedQuantities.set(line.variantId, (mergedQuantities.get(line.variantId) ?? 0) + line.quantity)
      }
      for (const [variantId, quantity] of mergedQuantities) {
        if (quantity > this.kernel.config.cart.maxQuantityPerLine) {
          throw new CommerceError(COMMERCE_ERRORS.CART_LIMIT, {
            field: "quantity",
            limit: this.kernel.config.cart.maxQuantityPerLine,
            requested: quantity,
            variantId,
          })
        }
        await this.assertStock(variantId, quantity, tenantId)
      }
      for (const sourceLine of sourceLines) {
        const existing = targetLines.find(line => line.variantId === sourceLine.variantId)
        const quantity = (existing?.quantity ?? 0) + sourceLine.quantity
        if (existing) {
          await this.adapter.cartLines.update(existing.id, {quantity})
        } else {
          const created = await this.adapter.cartLines.create({
            tenantId,
            cartId: target.id,
            variantId: sourceLine.variantId,
            productId: sourceLine.productId,
            sku: sourceLine.sku,
            title: sourceLine.title,
            quantity: sourceLine.quantity,
            unitPrice: sourceLine.unitPrice,
            currency: sourceLine.currency,
            discount: sourceLine.discount,
            taxAmount: sourceLine.taxAmount,
            taxRate: sourceLine.taxRate,
            total: sourceLine.total,
            addedAt: sourceLine.addedAt,
          })
          targetLines.push(created)
        }
      }
      for (const sourceLine of sourceLines) await this.adapter.cartLines.delete(sourceLine.id)
      await this.adapter.carts.update(source.id, {status: "abandoned", abandonedAt: this.kernel.iso()})
      const recalculated = await this.recalculate(target, ctx)
      await this.kernel.audit("cart", target.id, "merge", "allow", ctx, {sourceCartId: source.id})
      return recalculated
    })
    await this.emitCartUpdated(view, ctx)
    return view
  }

  async setShippingOption(cartId: string, code: string, ctx: CommerceContext = {}): Promise<CartView> {
    this.kernel.assertCapability("cart")
    this.kernel.assertCapability("shipping")
    const tenantId = this.kernel.tenantOf(ctx)
    const view = await this.adapter.transaction(async () => {
      const cart = await this.findCart(cartId, tenantId)
      this.assertActive(cart)
      const updated = (await this.adapter.carts.update(cart.id, {shippingOptionCode: code.trim()})) ?? cart
      const recalculated = await this.recalculate(updated, ctx)
      await this.kernel.audit("cart", cart.id, "shipping.select", "allow", ctx, {code})
      return recalculated
    })
    await this.emitCartUpdated(view, ctx)
    return view
  }

  async applyPromotion(cartId: string, code: string, ctx: CommerceContext = {}): Promise<CartView> {
    this.kernel.assertCapability("cart")
    this.kernel.assertCapability("promotions")
    const tenantId = this.kernel.tenantOf(ctx)
    const normalized = normalizePromotionCode(code)
    const view = await this.adapter.transaction(async () => {
      const cart = await this.findCart(cartId, tenantId)
      this.assertActive(cart)
      const promotion = await this.adapter.promotions.findOne({tenantId, code: normalized})
      if (!promotion) throw new CommerceError(COMMERCE_ERRORS.PROMOTION_NOT_FOUND, {code: normalized})
      const codes = cart.promotionCodes.includes(normalized)
        ? cart.promotionCodes
        : [...cart.promotionCodes, normalized]
      const updated = (await this.adapter.carts.update(cart.id, {promotionCodes: codes})) ?? cart
      const recalculated = await this.recalculate(updated, ctx)
      await this.kernel.audit("cart", cart.id, "promotion.apply", "allow", ctx, {code: normalized})
      return recalculated
    })
    await this.kernel.emit(PromotionApplied, {
      cartId: view.id,
      code: normalized,
      discount: view.totals.discount,
    }, ctx)
    await this.emitCartUpdated(view, ctx)
    return view
  }

  async removePromotion(cartId: string, code: string, ctx: CommerceContext = {}): Promise<CartView> {
    this.kernel.assertCapability("cart")
    const tenantId = this.kernel.tenantOf(ctx)
    const normalized = normalizePromotionCode(code)
    const view = await this.adapter.transaction(async () => {
      const cart = await this.findCart(cartId, tenantId)
      this.assertActive(cart)
      if (!cart.promotionCodes.includes(normalized)) {
        throw new CommerceError(COMMERCE_ERRORS.PROMOTION_NOT_APPLIED, {code: normalized})
      }
      const updated = (await this.adapter.carts.update(cart.id, {
        promotionCodes: cart.promotionCodes.filter(entry => entry !== normalized),
      })) ?? cart
      const recalculated = await this.recalculate(updated, ctx)
      await this.kernel.audit("cart", cart.id, "promotion.remove", "allow", ctx, {code: normalized})
      return recalculated
    })
    await this.emitCartUpdated(view, ctx)
    return view
  }

  /** Marks stale active carts as abandoned. Job/system callers may pass allTenants=true. */
  async abandonStaleCarts(ctx: CommerceContext = {}, allTenants = false): Promise<number> {
    this.kernel.assertCapability("cart")
    const tenantId = allTenants ? undefined : this.kernel.tenantOf(ctx)
    const where: Partial<Cart> = {status: "active"}
    if (tenantId !== undefined) where.tenantId = tenantId
    const carts = await this.adapter.carts.findMany(where)
    const threshold = this.kernel.now() - this.kernel.config.cart.abandonmentMinutes * 60_000
    let abandoned = 0
    for (const cart of carts) {
      if (Date.parse(cart.lastActivityAt) > threshold) continue
      const updated = await this.adapter.carts.update(cart.id, {
        status: "abandoned",
        abandonedAt: this.kernel.iso(),
      })
      if (updated) {
        await this.emitCartUpdated({...updated, lines: await this.linesOf(updated.id)}, {
          ...ctx,
          tenantId: updated.tenantId ?? ctx.tenantId ?? null,
        })
        abandoned += 1
      }
    }
    return abandoned
  }
}

export type CartInventorySnapshot = InventoryItem
