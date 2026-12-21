import type {KitCommerceKernel} from "../kernel.ts"
import {OrderCancelled, OrderCreated, OrderUpdated} from "../events.ts"
import {COMMERCE_ERRORS, CommerceError} from "../errors.ts"
import {
  assertNonEmptyString,
  assertNonNegativeInteger,
  scopedFind,
} from "./helpers.ts"
import type {
  CheckoutSession,
  CommerceContext,
  Order,
  OrderHistoryEntry,
  OrderLine,
  OrderStatus,
  OrderView,
  PaymentStatus,
} from "../types.ts"

const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["processing", "shipped", "cancelled"],
  processing: ["shipped", "cancelled"],
  shipped: ["delivered", "returned"],
  delivered: ["returned", "refunded"],
  returned: ["refunded"],
  cancelled: [],
  refunded: [],
}

export class OrdersService {
  constructor(private readonly kernel: KitCommerceKernel) {}

  private get adapter() {
    return this.kernel.adapter
  }

  private async linesOf(orderId: string): Promise<OrderLine[]> {
    const lines = await this.adapter.orderLines.findMany({orderId})
    return lines.sort((left, right) => left.sku.localeCompare(right.sku) || left.id.localeCompare(right.id))
  }

  private async view(order: Order): Promise<OrderView> {
    return {...order, lines: await this.linesOf(order.id)}
  }

  private async nextOrderNumber(tenantId: string | null): Promise<string> {
    const count = await this.adapter.orders.count({tenantId})
    for (let offset = 1; offset <= 100; offset += 1) {
      const candidate = `ORD-${String(count + offset).padStart(6, "0")}`
      const existing = await this.adapter.orders.findOne({tenantId, orderNumber: candidate})
      if (!existing) return candidate
    }
    return `ORD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
  }

  /** Internal: creates the paid order from a confirmed checkout snapshot. */
  async createFromCheckout(
    checkout: CheckoutSession,
    paymentReference: string,
    ctx: CommerceContext = {},
  ): Promise<OrderView> {
    const tenantId = this.kernel.tenantOf(ctx)
    const orderNumber = await this.nextOrderNumber(tenantId)
    const now = this.kernel.iso()
    const history: OrderHistoryEntry[] = [{
      at: now,
      status: "confirmed",
      actorId: ctx.actorId ?? null,
      note: "payment_captured",
    }]
    const order = await this.adapter.orders.create({
      tenantId,
      orderNumber,
      checkoutId: checkout.id,
      cartId: checkout.cartId,
      customerId: checkout.customerId ?? null,
      email: checkout.email,
      currency: checkout.currency,
      status: "confirmed",
      paymentStatus: "paid",
      paymentMethod: checkout.paymentMethod ?? "fake",
      paymentReference,
      subtotal: checkout.totals.subtotal,
      discountTotal: checkout.totals.discount,
      taxTotal: checkout.totals.tax,
      shippingTotal: checkout.totals.shipping,
      total: checkout.totals.total,
      refundedAmount: 0,
      shippingAddress: checkout.shippingAddress,
      billingAddress: checkout.billingAddress ?? checkout.shippingAddress,
      shippingOptionCode: checkout.shippingOptionCode ?? null,
      promotionCodes: [...checkout.promotionCodes],
      history,
      placedAt: now,
      deliveredAt: null,
      cancelledAt: null,
    })
    for (const line of checkout.lines) {
      await this.adapter.orderLines.create({
        tenantId,
        orderId: order.id,
        variantId: line.variantId,
        productId: line.productId,
        sku: line.sku,
        title: line.title,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discount: line.discount,
        taxRate: line.taxRate,
        taxAmount: line.taxAmount,
        taxIncluded: line.taxIncluded,
        total: line.total,
        currency: checkout.currency,
      })
    }
    await this.kernel.audit("order", order.id, "create", "allow", ctx, {
      orderNumber,
      checkoutId: checkout.id,
      total: order.total,
    })
    const view = await this.view(order)
    await this.kernel.emit(OrderCreated, {
      orderId: order.id,
      orderNumber,
      total: order.total,
      currency: order.currency,
    }, ctx)
    return view
  }

  async getOrder(id: string, ctx: CommerceContext = {}): Promise<OrderView> {
    this.kernel.assertCapability("orders")
    const tenantId = this.kernel.tenantOf(ctx)
    const order = await scopedFind(this.adapter.orders, id, tenantId)
    if (!order) throw new CommerceError(COMMERCE_ERRORS.ORDER_NOT_FOUND, {orderId: id})
    return this.view(order)
  }

  async getOrderByNumber(orderNumber: string, ctx: CommerceContext = {}): Promise<OrderView> {
    this.kernel.assertCapability("orders")
    const tenantId = this.kernel.tenantOf(ctx)
    const order = await this.adapter.orders.findOne({tenantId, orderNumber})
    if (!order) throw new CommerceError(COMMERCE_ERRORS.ORDER_NOT_FOUND, {orderNumber})
    return this.view(order)
  }

  async listOrders(
    filters: {status?: OrderStatus; customerId?: string; email?: string; limit?: number; offset?: number} = {},
    ctx: CommerceContext = {},
  ): Promise<OrderView[]> {
    this.kernel.assertCapability("orders")
    const tenantId = this.kernel.tenantOf(ctx)
    const where: Partial<Order> = {tenantId}
    if (filters.status) where.status = filters.status
    if (filters.customerId) where.customerId = filters.customerId
    if (filters.email) where.email = filters.email
    let orders = await this.adapter.orders.findMany(where)
    orders = orders.sort((left, right) => right.placedAt.localeCompare(left.placedAt) || left.orderNumber.localeCompare(right.orderNumber))
    const offset = Math.max(0, filters.offset ?? 0)
    const limit = filters.limit === undefined ? orders.length : Math.max(0, filters.limit)
    return Promise.all(orders.slice(offset, offset + limit).map(order => this.view(order)))
  }

  private assertTransition(order: Order, target: OrderStatus): void {
    if (order.status === target) return
    const allowed = ORDER_TRANSITIONS[order.status] ?? []
    if (!allowed.includes(target)) {
      throw new CommerceError(COMMERCE_ERRORS.ORDER_INVALID_TRANSITION, {
        orderId: order.id,
        from: order.status,
        to: target,
        allowed,
      })
    }
  }

  async updateStatus(
    orderId: string,
    status: OrderStatus,
    ctx: CommerceContext = {},
    note?: string,
  ): Promise<OrderView> {
    this.kernel.assertCapability("orders")
    const tenantId = this.kernel.tenantOf(ctx)
    const order = await scopedFind(this.adapter.orders, orderId, tenantId)
    if (!order) throw new CommerceError(COMMERCE_ERRORS.ORDER_NOT_FOUND, {orderId})
    if (order.status === status) return this.view(order)
    this.assertTransition(order, status)
    const now = this.kernel.iso()
    const history: OrderHistoryEntry[] = [
      ...order.history,
      {at: now, status, actorId: ctx.actorId ?? null, note: note ?? null},
    ]
    const patch: Partial<Order> = {status, history}
    if (status === "delivered") patch.deliveredAt = now
    if (status === "cancelled") patch.cancelledAt = now
    const updated = (await this.adapter.orders.update(order.id, patch))!
    await this.kernel.audit("order", order.id, "status", "allow", ctx, {from: order.status, to: status})
    await this.kernel.emit(OrderUpdated, {
      orderId: order.id,
      status: updated.status,
      paymentStatus: updated.paymentStatus,
    }, ctx)
    return this.view(updated)
  }

  async cancelOrder(orderId: string, reason: string, ctx: CommerceContext = {}): Promise<OrderView> {
    this.kernel.assertCapability("orders")
    const normalizedReason = assertNonEmptyString(reason, "reason")
    const tenantId = this.kernel.tenantOf(ctx)
    const order = await scopedFind(this.adapter.orders, orderId, tenantId)
    if (!order) throw new CommerceError(COMMERCE_ERRORS.ORDER_NOT_FOUND, {orderId})
    const allowedStatuses = this.kernel.config.orders.cancellableStatuses
    if (!allowedStatuses.includes(order.status) || !ORDER_TRANSITIONS[order.status].includes("cancelled")) {
      throw new CommerceError(COMMERCE_ERRORS.ORDER_NOT_CANCELLABLE, {
        orderId: order.id,
        status: order.status,
        allowed: allowedStatuses,
      })
    }
    let refunded = false
    let refundReference: string | null = null
    const view = await this.adapter.transaction(async () => {
      const lines = await this.linesOf(order.id)
      if (this.kernel.config.capabilities.includes("inventory")) {
        for (const line of lines) {
          await this.kernel.inventory.restock({
            variantId: line.variantId,
            quantity: line.quantity,
          }, ctx)
        }
      }
      let paymentStatus: PaymentStatus = order.paymentStatus
      let refundedAmount = order.refundedAmount
      if (order.paymentStatus === "paid" && order.total > 0) {
        const result = await this.kernel.payments.refund({
          orderId: order.id,
          amount: order.total - order.refundedAmount,
          currency: order.currency,
          reason: `order_cancel:${normalizedReason}`,
          paymentReference: order.paymentReference,
          idempotencyKey: `order:${order.id}:cancel`,
        })
        refundReference = result.reference ?? null
        refunded = true
        refundedAmount = order.total
        paymentStatus = "refunded"
      }
      const now = this.kernel.iso()
      const history: OrderHistoryEntry[] = [
        ...order.history,
        {at: now, status: "cancelled", actorId: ctx.actorId ?? null, note: normalizedReason},
        ...(refunded ? [{at: now, status: "refunded", actorId: ctx.actorId ?? null, note: refundReference ?? "refund"}] : []),
      ]
      const updated = (await this.adapter.orders.update(order.id, {
        status: "cancelled",
        cancelledAt: now,
        paymentStatus,
        refundedAmount,
        history,
      }))!
      await this.kernel.audit("order", order.id, "cancel", "allow", ctx, {
        reason: normalizedReason,
        refunded,
        refundReference,
      })
      await this.kernel.emit(OrderCancelled, {
        orderId: order.id,
        reason: normalizedReason,
        refunded,
      }, ctx)
      await this.kernel.emit(OrderUpdated, {
        orderId: order.id,
        status: updated.status,
        paymentStatus: updated.paymentStatus,
      }, ctx)
      return this.view(updated)
    })
    await this.kernel.notify("order.cancelled", order.email, {
      orderId: order.id,
      orderNumber: order.orderNumber,
      refunded,
    })
    return view
  }

  /** Applies a refund amount to an order (used by returns). */
  async applyRefund(
    order: Order,
    amount: number,
    ctx: CommerceContext = {},
    note?: string,
  ): Promise<Order> {
    const safeAmount = assertNonNegativeInteger(amount, "amount")
    const refundedAmount = order.refundedAmount + safeAmount
    const paymentStatus: PaymentStatus = refundedAmount >= order.total ? "refunded" : "partially_refunded"
    const status: OrderStatus = paymentStatus === "refunded"
      ? "refunded"
      : order.status === "delivered" ? "returned" : order.status
    const history: OrderHistoryEntry[] = [
      ...order.history,
      {at: this.kernel.iso(), status: paymentStatus, actorId: ctx.actorId ?? null, note: note ?? null},
    ]
    const updated = (await this.adapter.orders.update(order.id, {
      refundedAmount,
      paymentStatus,
      status,
      history,
    }))!
    await this.kernel.emit(OrderUpdated, {
      orderId: updated.id,
      status: updated.status,
      paymentStatus: updated.paymentStatus,
    }, ctx)
    return updated
  }
}
