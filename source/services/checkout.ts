import type {KitCommerceKernel} from "../kernel.ts"
import {CheckoutCompleted, CheckoutFailed, CheckoutStarted} from "../events.ts"
import {COMMERCE_ERRORS, CommerceError, commerceErrorFor} from "../errors.ts"
import {
  assertNoCardData,
  assertNonEmptyString,
  customerKeyOf,
  normalizeAddress,
  scopedFind,
} from "./helpers.ts"
import type {
  Address,
  CheckoutLineSnapshot,
  CheckoutResult,
  CheckoutSession,
  CheckoutStartInput,
  CheckoutView,
  CommerceContext,
  CommerceTotals,
  OrderView,
  PaymentResult,
} from "../types.ts"

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export class CheckoutService {
  constructor(private readonly kernel: KitCommerceKernel) {}

  private get adapter() {
    return this.kernel.adapter
  }

  private async loadOrderView(orderId: string, tenantId: string | null): Promise<OrderView | null> {
    const order = await scopedFind(this.adapter.orders, orderId, tenantId)
    if (!order) return null
    const lines = await this.adapter.orderLines.findMany({orderId: order.id})
    lines.sort((left, right) => left.sku.localeCompare(right.sku) || left.id.localeCompare(right.id))
    return {...order, lines}
  }

  private async view(checkout: CheckoutSession, tenantId: string | null): Promise<CheckoutView> {
    const order = checkout.orderId ? await this.loadOrderView(checkout.orderId, tenantId) : null
    return {...checkout, order}
  }

  private async findCheckout(id: string, tenantId: string | null): Promise<CheckoutSession> {
    const checkout = await scopedFind(this.adapter.checkouts, id, tenantId)
    if (!checkout) throw new CommerceError(COMMERCE_ERRORS.CHECKOUT_NOT_FOUND, {checkoutId: id})
    return checkout
  }

  async start(input: CheckoutStartInput, ctx: CommerceContext = {}): Promise<CheckoutView> {
    this.kernel.assertCapability("checkout")
    this.kernel.assertCapability("cart")
    const tenantId = this.kernel.tenantOf(ctx)
    const email = assertNonEmptyString(input.email, "email").toLowerCase()
    if (!EMAIL_PATTERN.test(email)) {
      throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "email", value: input.email})
    }
    const shippingAddress = normalizeAddress(input.shippingAddress, "shippingAddress")
    const billingAddress = input.billingAddress ? normalizeAddress(input.billingAddress, "billingAddress") : shippingAddress
    const rawCart = await scopedFind(this.adapter.carts, input.cartId, tenantId)
    if (!rawCart) throw new CommerceError(COMMERCE_ERRORS.CART_NOT_FOUND, {cartId: input.cartId})
    const idempotencyKey = input.idempotencyKey?.trim() || `checkout:${crypto.randomUUID()}`
    if (input.idempotencyKey?.trim()) {
      const existing = await this.adapter.checkouts.findOne({tenantId, idempotencyKey})
      if (existing) {
        if (existing.cartId !== input.cartId || existing.email !== email) {
          throw new CommerceError(COMMERCE_ERRORS.IDEMPOTENCY_CONFLICT, {idempotencyKey})
        }
        return this.view(existing, tenantId)
      }
    }
    if (rawCart.status !== "active") {
      throw new CommerceError(COMMERCE_ERRORS.CART_NOT_ACTIVE, {cartId: rawCart.id, status: rawCart.status})
    }
    // Taxes and shipping are always computed for the shipping destination.
    await this.adapter.carts.update(rawCart.id, {
      destination: {country: shippingAddress.country, region: shippingAddress.region ?? null},
    })
    let cart = await this.kernel.cart.getCart(rawCart.id, ctx)
    if (cart.lines.length === 0) throw new CommerceError(COMMERCE_ERRORS.CART_EMPTY, {cartId: cart.id})
    if (this.kernel.config.capabilities.includes("shipping")) {
      const optionCode = input.shippingOptionCode ?? cart.shippingOptionCode
      if (!optionCode) {
        throw new CommerceError(COMMERCE_ERRORS.CHECKOUT_SHIPPING_REQUIRED, {cartId: cart.id})
      }
      if (optionCode !== cart.shippingOptionCode) {
        cart = await this.kernel.cart.setShippingOption(cart.id, optionCode, ctx)
      } else {
        cart = await this.kernel.cart.getCart(cart.id, ctx)
      }
    }
    const tenantForLines = tenantId
    let weightGrams = 0
    if (this.kernel.config.capabilities.includes("inventory")) {
      for (const line of cart.lines) {
        const available = await this.kernel.inventory.availableForVariant(line.variantId, tenantForLines)
        if (available < line.quantity) {
          throw new CommerceError(COMMERCE_ERRORS.INSUFFICIENT_STOCK, {
            variantId: line.variantId,
            requested: line.quantity,
            available,
          })
        }
      }
    }
    for (const line of cart.lines) {
      const variant = await scopedFind(this.adapter.variants, line.variantId, tenantForLines)
      weightGrams += (variant?.weightGrams ?? 0) * line.quantity
    }
    const taxIncluded = this.kernel.config.taxes.taxIncluded
    const snapshots: CheckoutLineSnapshot[] = cart.lines.map(line => ({
      variantId: line.variantId,
      productId: line.productId,
      sku: line.sku,
      title: line.title,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discount: line.discount,
      taxRate: line.taxRate,
      taxAmount: line.taxAmount,
      taxIncluded,
      total: line.total,
    }))
    let shippingRate = cart.totals.shipping
    let shippingOptionName: string | null = null
    if (this.kernel.config.capabilities.includes("shipping") && cart.shippingOptionCode) {
      const baseQuote = await this.kernel.shipping.quote({
        code: cart.shippingOptionCode,
        country: shippingAddress.country,
        region: shippingAddress.region ?? null,
        weightGrams,
        subtotal: cart.totals.subtotal,
        currency: cart.currency,
      }, ctx)
      shippingRate = baseQuote[0]?.rate ?? 0
      shippingOptionName = baseQuote[0]?.name ?? null
    }
    const checkoutId = crypto.randomUUID()
    const now = this.kernel.iso()
    const totals: CommerceTotals = {...cart.totals}
    const checkout = await this.adapter.transaction(async adapter => {
      const reservationIds: string[] = []
      if (this.kernel.config.capabilities.includes("inventory")) {
        for (const line of cart.lines) {
          const reservation = await this.kernel.inventory.reserve({
            variantId: line.variantId,
            quantity: line.quantity,
            ttlSeconds: this.kernel.config.checkout.ttlSeconds,
            reference: `checkout:${checkoutId}`,
            checkoutId,
          }, ctx)
          reservationIds.push(reservation.id)
        }
      }
      return adapter.checkouts.create({
        id: checkoutId,
        tenantId,
        cartId: cart.id,
        customerId: cart.customerId ?? null,
        customerKey: customerKeyOf(cart),
        email,
        currency: cart.currency,
        status: "pending",
        idempotencyKey,
        shippingAddress,
        billingAddress,
        shippingOptionCode: cart.shippingOptionCode ?? null,
        shippingOptionName,
        shippingRate,
        weightGrams,
        promotionCodes: [...cart.promotionCodes],
        lines: snapshots,
        totals,
        reservationIds,
        paymentMethod: null,
        paymentReference: null,
        orderId: null,
        failureCode: null,
        expiresAt: this.kernel.iso(this.kernel.now() + this.kernel.config.checkout.ttlSeconds * 1000),
        completedAt: null,
        cancelledAt: null,
        expiredAt: null,
      })
    })
    await this.kernel.audit("checkout", checkout.id, "start", "allow", ctx, {
      cartId: cart.id,
      total: checkout.totals.total,
      currency: checkout.currency,
    })
    await this.kernel.emit(CheckoutStarted, {
      checkoutId: checkout.id,
      cartId: cart.id,
      total: checkout.totals.total,
      currency: checkout.currency,
    }, ctx)
    return this.view(checkout, tenantId)
  }

  private async revalidate(
    checkout: CheckoutSession,
    tenantId: string | null,
    ctx: CommerceContext,
  ): Promise<void> {
    const now = this.kernel.now()
    const variantById = new Map<string, {variant: import("../types.ts").Variant; categoryIds: string[]}>()
    let subtotal = 0
    for (const line of checkout.lines) {
      const variant = await scopedFind(this.adapter.variants, line.variantId, tenantId)
      if (!variant || !variant.active) {
        throw new CommerceError(COMMERCE_ERRORS.VARIANT_UNAVAILABLE, {variantId: line.variantId})
      }
      const product = await scopedFind(this.adapter.products, variant.productId, tenantId)
      if (!product || product.status !== "active") {
        throw new CommerceError(COMMERCE_ERRORS.VARIANT_UNAVAILABLE, {variantId: line.variantId, productId: variant.productId})
      }
      if (variant.currency !== checkout.currency) {
        throw new CommerceError(COMMERCE_ERRORS.CURRENCY_MISMATCH, {expected: checkout.currency, actual: variant.currency})
      }
      if (variant.price !== line.unitPrice) {
        throw new CommerceError(COMMERCE_ERRORS.PRICE_CHANGED, {
          variantId: line.variantId,
          previous: line.unitPrice,
          current: variant.price,
          reason: "unit_price_changed",
        })
      }
      variantById.set(line.variantId, {variant, categoryIds: product.categoryIds})
      subtotal += line.unitPrice * line.quantity
    }
    let shippingRate = 0
    if (this.kernel.config.capabilities.includes("shipping") && checkout.shippingOptionCode) {
      const quotes = await this.kernel.shipping.quote({
        code: checkout.shippingOptionCode,
        country: checkout.shippingAddress.country,
        region: checkout.shippingAddress.region ?? null,
        weightGrams: checkout.weightGrams,
        subtotal,
        currency: checkout.currency,
      }, ctx)
      shippingRate = quotes[0]?.rate ?? 0
    }
    const pseudoLines = checkout.lines.map((line, index) => ({
      id: `snapshot:${index}`,
      variantId: line.variantId,
      productId: line.productId,
      unitPrice: line.unitPrice,
      quantity: line.quantity,
    }))
    let promo = {
      discountTotal: 0,
      lineDiscounts: {} as Record<string, number>,
      shippingDiscount: 0,
    }
    if (this.kernel.config.capabilities.includes("promotions") && checkout.promotionCodes.length > 0) {
      promo = await this.kernel.promotions.calculate({
        customerKey: checkout.customerKey,
        currency: checkout.currency,
        codes: checkout.promotionCodes,
        subtotal,
        shippingCost: shippingRate,
        lines: pseudoLines,
      }, ctx)
    }
    const taxIncluded = this.kernel.config.taxes.taxIncluded
    let taxTotal = 0
    if (this.kernel.config.capabilities.includes("taxes")) {
      const taxLines = checkout.lines.map((line, index) => {
        const context = variantById.get(line.variantId)!
        const discount = promo.lineDiscounts[`snapshot:${index}`] ?? 0
        return {
          lineId: `snapshot:${index}`,
          variantId: line.variantId,
          productId: line.productId,
          categoryIds: context.categoryIds,
          grossAmount: line.unitPrice * line.quantity - discount,
        }
      })
      const calc = await this.kernel.taxes.calculate({
        destination: {
          country: checkout.shippingAddress.country,
          region: checkout.shippingAddress.region ?? null,
        },
        lines: taxLines,
      }, ctx)
      taxTotal = calc.totalTax
    }
    const discount = promo.discountTotal
    const shipping = Math.max(0, shippingRate - promo.shippingDiscount)
    const total = taxIncluded
      ? subtotal - discount + shipping
      : subtotal - discount + taxTotal + shipping
    const current: CommerceTotals = {subtotal, discount, tax: taxTotal, shipping, total, currency: checkout.currency}
    const previous = checkout.totals
    if (current.subtotal !== previous.subtotal || current.discount !== previous.discount
      || current.tax !== previous.tax || current.shipping !== previous.shipping || current.total !== previous.total) {
      throw new CommerceError(COMMERCE_ERRORS.PRICE_CHANGED, {
        reason: "totals_changed",
        previous,
        current,
      })
    }
    if (this.kernel.config.capabilities.includes("inventory")) {
      for (const reservationId of checkout.reservationIds) {
        const reservation = await scopedFind(this.adapter.reservations, reservationId, tenantId)
        if (!reservation || reservation.status !== "active" || Date.parse(reservation.expiresAt) <= now) {
          throw new CommerceError(COMMERCE_ERRORS.INSUFFICIENT_STOCK, {
            checkoutId: checkout.id,
            reservationId,
            reason: "reservation_unavailable",
          })
        }
      }
    }
  }

  private async failPending(
    checkout: CheckoutSession,
    failureCode: string,
    ctx: CommerceContext,
    reason: string,
    terminalStatus: "failed" | "expired" = "failed",
  ): Promise<void> {
    await this.adapter.transaction(async adapter => {
      if (this.kernel.config.capabilities.includes("inventory")) {
        await this.kernel.inventory.releaseForCheckout(checkout.id, ctx, reason)
      }
      const patch: Partial<CheckoutSession> = {status: terminalStatus, failureCode}
      if (terminalStatus === "expired") patch.expiredAt = this.kernel.iso()
      await adapter.checkouts.update(checkout.id, patch)
    })
    await this.kernel.emit(CheckoutFailed, {
      checkoutId: checkout.id,
      cartId: checkout.cartId,
      code: failureCode,
    }, ctx)
    await this.kernel.audit("checkout", checkout.id, "fail", "deny", ctx, {code: failureCode, reason})
  }

  async confirm(checkoutId: string, input: Record<string, any>, ctx: CommerceContext = {}): Promise<CheckoutResult> {
    this.kernel.assertCapability("checkout")
    assertNoCardData(input, "checkout")
    const tenantId = this.kernel.tenantOf(ctx)
    let checkout = await this.findCheckout(checkoutId, tenantId)
    if (checkout.status === "completed" && checkout.orderId) {
      const order = await this.loadOrderView(checkout.orderId, tenantId)
      return {
        checkout: {...checkout, order},
        order,
        replayed: true,
      }
    }
    if (checkout.status === "failed") {
      const definition = commerceErrorFor(checkout.failureCode ?? COMMERCE_ERRORS.PAYMENT_FAILED.code)
      throw new CommerceError(definition, {checkoutId, replayed: true})
    }
    if (checkout.status === "expired") {
      throw new CommerceError(COMMERCE_ERRORS.CHECKOUT_EXPIRED, {checkoutId, status: checkout.status})
    }
    if (checkout.status !== "pending") {
      throw new CommerceError(COMMERCE_ERRORS.CHECKOUT_NOT_ACTIVE, {checkoutId, status: checkout.status})
    }
    if (Date.parse(checkout.expiresAt) <= this.kernel.now()) {
      await this.failPending(checkout, COMMERCE_ERRORS.CHECKOUT_EXPIRED.code, ctx, "expired", "expired")
      throw new CommerceError(COMMERCE_ERRORS.CHECKOUT_EXPIRED, {checkoutId})
    }
    try {
      await this.revalidate(checkout, tenantId, ctx)
    } catch (error) {
      if (error instanceof CommerceError) {
        await this.failPending(checkout, error.code, ctx, "revalidation_failed")
      }
      throw error
    }
    const payment = input.payment && typeof input.payment === "object" ? input.payment : {}
    const paymentMethod = typeof payment.method === "string" && payment.method.trim() ? payment.method.trim() : "fake"
    let paymentReference = `free_${checkout.id}`
    if (checkout.totals.total > 0) {
      let result: PaymentResult
      try {
        result = await this.kernel.payments.capture({
          checkoutId: checkout.id,
          amount: checkout.totals.total,
          currency: checkout.currency,
          method: paymentMethod,
          token: typeof payment.token === "string" ? payment.token : undefined,
          providerReference: typeof payment.providerReference === "string" ? payment.providerReference : undefined,
          outcome: payment.outcome === "fail" ? "fail" : payment.outcome === "succeed" ? "succeed" : undefined,
          idempotencyKey: `checkout:${checkout.id}`,
        })
      } catch (error) {
        if (error instanceof CommerceError && error.code === COMMERCE_ERRORS.PAYMENT_PROVIDER_MISSING.code) {
          throw error
        }
        const code = error instanceof CommerceError ? error.code : COMMERCE_ERRORS.PAYMENT_FAILED.code
        await this.failPending(checkout, code, ctx, "payment_failed")
        throw error instanceof CommerceError
          ? error
          : new CommerceError(COMMERCE_ERRORS.PAYMENT_FAILED, {checkoutId: checkout.id})
      }
      paymentReference = result.reference ?? `paid_${checkout.id}`
    }
    let orderView: OrderView
    try {
      orderView = await this.adapter.transaction(async adapter => {
        if (this.kernel.config.capabilities.includes("inventory")) {
          await this.kernel.inventory.confirmForCheckout(checkout.id, ctx)
        }
        const order = await this.kernel.orders.createFromCheckout(checkout, paymentReference, ctx)
        if (this.kernel.config.capabilities.includes("promotions")) {
          for (const code of checkout.promotionCodes) {
            await this.kernel.promotions.recordUsage(code, checkout.customerKey, ctx)
          }
        }
        const cart = await scopedFind(adapter.carts, checkout.cartId, tenantId)
        if (cart) {
          await adapter.carts.update(cart.id, {status: "checked_out", checkedOutAt: this.kernel.iso()})
        }
        await adapter.checkouts.update(checkout.id, {
          status: "completed",
          orderId: order.id,
          paymentReference,
          paymentMethod,
          completedAt: this.kernel.iso(),
          failureCode: null,
        })
        await this.kernel.audit("checkout", checkout.id, "confirm", "allow", ctx, {
          orderId: order.id,
          paymentReference,
          total: checkout.totals.total,
        })
        return order
      })
    } catch (error) {
      let compensated = false
      if (checkout.totals.total > 0) {
        try {
          await this.kernel.payments.refund({
            orderId: checkout.id,
            amount: checkout.totals.total,
            currency: checkout.currency,
            reason: "order_creation_failed",
            paymentReference,
            idempotencyKey: `checkout:${checkout.id}:compensate`,
          })
          compensated = true
        } catch {
          // The audit trail records that reconciliation is required.
        }
      }
      const code = error instanceof CommerceError ? error.code : COMMERCE_ERRORS.CHECKOUT_INVALID.code
      await this.failPending(checkout, code, ctx, "order_creation_failed")
      await this.kernel.audit("checkout", checkout.id, "compensate", "deny", ctx, {
        reason: "order_creation_failed",
        compensated,
        paymentReference,
      })
      throw error
    }
    checkout = (await this.adapter.checkouts.findById(checkout.id))!
    const view = await this.view(checkout, tenantId)
    await this.kernel.emit(CheckoutCompleted, {
      checkoutId: checkout.id,
      orderId: orderView.id,
      total: checkout.totals.total,
      currency: checkout.currency,
      paymentReference,
    }, ctx)
    await this.kernel.notify("order.confirmed", checkout.email, {
      orderId: orderView.id,
      orderNumber: orderView.orderNumber,
      total: orderView.total,
      currency: orderView.currency,
    })
    return {checkout: view, order: orderView, replayed: false}
  }

  async cancel(checkoutId: string, reason?: string, ctx: CommerceContext = {}): Promise<CheckoutView> {
    this.kernel.assertCapability("checkout")
    const tenantId = this.kernel.tenantOf(ctx)
    const checkout = await this.findCheckout(checkoutId, tenantId)
    if (checkout.status !== "pending") {
      throw new CommerceError(COMMERCE_ERRORS.CHECKOUT_NOT_ACTIVE, {checkoutId, status: checkout.status})
    }
    const updated = await this.adapter.transaction(async adapter => {
      if (this.kernel.config.capabilities.includes("inventory")) {
        await this.kernel.inventory.releaseForCheckout(checkout.id, ctx, "cancelled")
      }
      return (await adapter.checkouts.update(checkout.id, {
        status: "cancelled",
        cancelledAt: this.kernel.iso(),
        failureCode: "CHECKOUT_CANCELLED",
      }))!
    })
    await this.kernel.audit("checkout", checkout.id, "cancel", "allow", ctx, {reason: reason ?? null})
    await this.kernel.emit(CheckoutFailed, {
      checkoutId: checkout.id,
      cartId: checkout.cartId,
      code: "CHECKOUT_CANCELLED",
    }, ctx)
    return this.view(updated, tenantId)
  }

  /** Expires pending checkouts past their TTL and releases their reservations. */
  async expireCheckouts(ctx: CommerceContext = {}, allTenants = false): Promise<number> {
    this.kernel.assertCapability("checkout")
    const tenantId = allTenants ? undefined : this.kernel.tenantOf(ctx)
    const where: Partial<CheckoutSession> = {status: "pending"}
    if (tenantId !== undefined) where.tenantId = tenantId
    const checkouts = await this.adapter.checkouts.findMany(where)
    const now = this.kernel.now()
    let expired = 0
    for (const checkout of checkouts) {
      if (Date.parse(checkout.expiresAt) > now) continue
      const scopedCtx: CommerceContext = {
        ...ctx,
        tenantId: checkout.tenantId ?? ctx.tenantId ?? null,
      }
      await this.failPending(checkout, COMMERCE_ERRORS.CHECKOUT_EXPIRED.code, scopedCtx, "expired", "expired")
      expired += 1
    }
    return expired
  }

  async getCheckout(id: string, ctx: CommerceContext = {}): Promise<CheckoutView> {
    this.kernel.assertCapability("checkout")
    const tenantId = this.kernel.tenantOf(ctx)
    const checkout = await this.findCheckout(id, tenantId)
    return this.view(checkout, tenantId)
  }
}

export type CheckoutAddress = Address
