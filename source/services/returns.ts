import type {KitCommerceKernel} from "../kernel.ts"
import {ReturnApproved, ReturnRejected, ReturnRequested, ReturnRefunded, ReturnRestocked} from "../events.ts"
import {COMMERCE_ERRORS, CommerceError} from "../errors.ts"
import {
  assertNonEmptyString,
  assertPositiveInteger,
  roundHalfUp,
  scopedFind,
} from "./helpers.ts"
import type {
  CommerceContext,
  CreditNote,
  Order,
  OrderLine,
  ReturnItem,
  ReturnItemCondition,
  ReturnRecord,
  ReturnRequestInput,
  ReturnReceiveInput,
  ReturnStatus,
} from "../types.ts"

const CONDITIONS: ReturnItemCondition[] = ["good", "damaged", "defective"]
const INACTIVE_RETURN_STATUSES: ReturnStatus[] = ["rejected", "cancelled"]

export class ReturnsService {
  constructor(private readonly kernel: KitCommerceKernel) {}

  private get adapter() {
    return this.kernel.adapter
  }

  private async findReturn(id: string, tenantId: string | null): Promise<ReturnRecord> {
    const record = await scopedFind(this.adapter.returns, id, tenantId)
    if (!record) throw new CommerceError(COMMERCE_ERRORS.RETURN_NOT_FOUND, {returnId: id})
    return record
  }

  async requestReturn(orderId: string, input: ReturnRequestInput, ctx: CommerceContext = {}): Promise<ReturnRecord> {
    this.kernel.assertCapability("returns")
    this.kernel.assertCapability("orders")
    const tenantId = this.kernel.tenantOf(ctx)
    const order = await scopedFind(this.adapter.orders, orderId, tenantId)
    if (!order) throw new CommerceError(COMMERCE_ERRORS.ORDER_NOT_FOUND, {orderId})
    if (order.status !== "delivered") {
      throw new CommerceError(COMMERCE_ERRORS.RETURN_NOT_ELIGIBLE, {orderId, status: order.status})
    }
    const reason = assertNonEmptyString(input.reason, "reason")
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new CommerceError(COMMERCE_ERRORS.RETURN_INVALID, {field: "items", hint: "Au moins un article est requis."})
    }
    const lines = await this.adapter.orderLines.findMany({orderId: order.id})
    const lineById = new Map(lines.map(line => [line.id, line]))
    const previous = await this.adapter.returns.findMany({tenantId, orderId: order.id})
    const alreadyRequested = new Map<string, number>()
    for (const record of previous) {
      if (INACTIVE_RETURN_STATUSES.includes(record.status)) continue
      for (const item of record.items) {
        alreadyRequested.set(item.orderLineId, (alreadyRequested.get(item.orderLineId) ?? 0) + item.quantity)
      }
    }
    const aggregated = new Map<string, {line: OrderLine; quantity: number; condition: ReturnItemCondition}>()
    for (const [index, requested] of input.items.entries()) {
      const line = lineById.get(requested.orderLineId)
      if (!line) {
        throw new CommerceError(COMMERCE_ERRORS.RETURN_INVALID, {
          field: `items[${index}].orderLineId`,
          orderLineId: requested.orderLineId,
          hint: "La ligne n'appartient pas à cette commande.",
        })
      }
      const quantity = assertPositiveInteger(requested.quantity, `items[${index}].quantity`)
      const condition = (requested.condition ?? "good") as ReturnItemCondition
      if (!CONDITIONS.includes(condition)) {
        throw new CommerceError(COMMERCE_ERRORS.RETURN_INVALID, {field: `items[${index}].condition`, value: condition})
      }
      const existing = aggregated.get(line.id)
      const totalQty = (existing?.quantity ?? 0) + quantity
      const available = line.quantity - (alreadyRequested.get(line.id) ?? 0)
      if (totalQty > available) {
        throw new CommerceError(COMMERCE_ERRORS.RETURN_INVALID, {
          field: `items[${index}].quantity`,
          orderLineId: line.id,
          requested: totalQty,
          returnable: available,
        })
      }
      aggregated.set(line.id, {line, quantity: totalQty, condition: existing?.condition ?? condition})
    }
    const deliveredAt = order.deliveredAt ?? order.placedAt
    const deadline = Date.parse(deliveredAt) + this.kernel.config.returns.windowDays * 86_400_000
    let escalated = false
    if (this.kernel.now() > deadline) {
      if (this.kernel.config.returns.outOfWindowPolicy === "refuse") {
        throw new CommerceError(COMMERCE_ERRORS.RETURN_WINDOW_EXPIRED, {
          orderId: order.id,
          deliveredAt,
          windowDays: this.kernel.config.returns.windowDays,
          policy: "refuse",
        })
      }
      escalated = true
    }
    const now = this.kernel.iso()
    const items: ReturnItem[] = [...aggregated.values()].map(entry => ({
      orderLineId: entry.line.id,
      variantId: entry.line.variantId,
      quantity: entry.quantity,
      condition: entry.condition,
      restocked: false,
    }))
    const record = await this.adapter.returns.create({
      tenantId,
      orderId: order.id,
      customerId: order.customerId ?? null,
      status: "requested",
      reason,
      items,
      escalated,
      requestedAt: now,
      decidedAt: null,
      decidedBy: null,
      decisionReason: escalated ? "outside_return_window_escalated" : null,
      receivedAt: null,
      refundedAt: null,
      refundAmount: null,
      refundReference: null,
      creditNoteId: null,
      history: [{
        at: now,
        status: "requested",
        actorId: ctx.actorId ?? null,
        note: reason,
      }],
    })
    await this.kernel.audit("return", record.id, "request", "allow", ctx, {
      orderId: order.id,
      itemCount: items.length,
      escalated,
    })
    await this.kernel.emit(ReturnRequested, {
      returnId: record.id,
      orderId: order.id,
      itemCount: items.length,
      escalated,
    }, ctx)
    await this.kernel.notify("return.requested", order.email, {returnId: record.id, orderId: order.id})
    return record
  }

  async approve(returnId: string, input: {note?: string} = {}, ctx: CommerceContext = {}): Promise<ReturnRecord> {
    this.kernel.assertCapability("returns")
    const tenantId = this.kernel.tenantOf(ctx)
    const record = await this.findReturn(returnId, tenantId)
    if (record.status !== "requested") {
      throw new CommerceError(COMMERCE_ERRORS.RETURN_INVALID_STATE, {
        returnId,
        status: record.status,
        action: "approve",
      })
    }
    const now = this.kernel.iso()
    const actor = ctx.actorId ?? "system"
    const updated = (await this.adapter.returns.update(record.id, {
      status: "approved",
      decidedAt: now,
      decidedBy: actor,
      decisionReason: input.note ?? null,
      history: [...record.history, {at: now, status: "approved", actorId: actor, note: input.note ?? null}],
    }))!
    await this.kernel.audit("return", record.id, "approve", "allow", ctx, {orderId: record.orderId, note: input.note ?? null})
    await this.kernel.emit(ReturnApproved, {returnId: record.id, orderId: record.orderId}, ctx)
    const order = await scopedFind(this.adapter.orders, record.orderId, tenantId)
    if (order) await this.kernel.notify("return.approved", order.email, {returnId: record.id, orderId: order.id})
    return updated
  }

  async reject(returnId: string, input: {reason: string}, ctx: CommerceContext = {}): Promise<ReturnRecord> {
    this.kernel.assertCapability("returns")
    const tenantId = this.kernel.tenantOf(ctx)
    const reason = assertNonEmptyString(input?.reason, "reason")
    const record = await this.findReturn(returnId, tenantId)
    if (record.status !== "requested") {
      throw new CommerceError(COMMERCE_ERRORS.RETURN_INVALID_STATE, {
        returnId,
        status: record.status,
        action: "reject",
      })
    }
    const now = this.kernel.iso()
    const actor = ctx.actorId ?? "system"
    const updated = (await this.adapter.returns.update(record.id, {
      status: "rejected",
      decidedAt: now,
      decidedBy: actor,
      decisionReason: reason,
      history: [...record.history, {at: now, status: "rejected", actorId: actor, note: reason}],
    }))!
    await this.kernel.audit("return", record.id, "reject", "deny", ctx, {
      orderId: record.orderId,
      reason,
      actor,
    })
    await this.kernel.emit(ReturnRejected, {returnId: record.id, orderId: record.orderId, reason}, ctx)
    const order = await scopedFind(this.adapter.orders, record.orderId, tenantId)
    if (order) await this.kernel.notify("return.rejected", order.email, {returnId: record.id, reason})
    return updated
  }

  async receive(returnId: string, input: ReturnReceiveInput = {}, ctx: CommerceContext = {}): Promise<ReturnRecord> {
    this.kernel.assertCapability("returns")
    const tenantId = this.kernel.tenantOf(ctx)
    const record = await this.findReturn(returnId, tenantId)
    if (record.status !== "approved") {
      throw new CommerceError(COMMERCE_ERRORS.RETURN_INVALID_STATE, {
        returnId,
        status: record.status,
        action: "receive",
      })
    }
    const order = await scopedFind(this.adapter.orders, record.orderId, tenantId)
    if (!order) throw new CommerceError(COMMERCE_ERRORS.ORDER_NOT_FOUND, {orderId: record.orderId})
    const lines = await this.adapter.orderLines.findMany({orderId: order.id})
    const lineById = new Map(lines.map(line => [line.id, line]))
    const overrides = new Map<string, {condition?: ReturnItemCondition; restock?: boolean}>()
    for (const override of input.items ?? []) {
      if (!lineById.has(override.orderLineId)) {
        throw new CommerceError(COMMERCE_ERRORS.RETURN_INVALID, {field: "items", orderLineId: override.orderLineId})
      }
      if (override.condition !== undefined && !CONDITIONS.includes(override.condition)) {
        throw new CommerceError(COMMERCE_ERRORS.RETURN_INVALID, {field: "condition", value: override.condition})
      }
      overrides.set(override.orderLineId, {condition: override.condition, restock: override.restock})
    }
    let refundAmount = 0
    const updatedItems: ReturnItem[] = []
    for (const item of record.items) {
      const line = lineById.get(item.orderLineId)
      if (!line) throw new CommerceError(COMMERCE_ERRORS.RETURN_INVALID, {orderLineId: item.orderLineId})
      const override = overrides.get(item.orderLineId)
      const condition = override?.condition ?? item.condition
      const restock = this.kernel.config.returns.restockGoodItems
        && (override?.restock !== undefined ? Boolean(override.restock) : condition === "good")
      refundAmount += roundHalfUp((line.total * item.quantity) / line.quantity)
      updatedItems.push({...item, condition, restocked: false})
      ;(updatedItems[updatedItems.length - 1] as any).__restock = restock
    }
    const policyFlags = updatedItems.map(item => Boolean((item as any).__restock))
    for (const item of updatedItems) delete (item as any).__restock

    const result = await this.adapter.transaction(async () => {
      let restockedQuantity = 0
      if (this.kernel.config.capabilities.includes("inventory")) {
        for (let index = 0; index < updatedItems.length; index += 1) {
          if (!policyFlags[index]) continue
          const item = updatedItems[index]
          await this.kernel.inventory.restock({variantId: item.variantId, quantity: item.quantity}, ctx)
          item.restocked = true
          restockedQuantity += item.quantity
        }
      }
      const now = this.kernel.iso()
      let refundReference: string | null = null
      let creditNote: CreditNote | null = null
      const shouldRefund = refundAmount > 0 && ["paid", "partially_refunded"].includes(order.paymentStatus)
      if (shouldRefund) {
        const refund = await this.kernel.payments.refund({
          orderId: order.id,
          returnId: record.id,
          amount: refundAmount,
          currency: order.currency,
          reason: `return:${record.id}`,
          paymentReference: order.paymentReference,
          idempotencyKey: `return:${record.id}:refund`,
        })
        refundReference = refund.reference ?? `refund_${record.id}`
        creditNote = await this.adapter.creditNotes.create({
          tenantId,
          returnId: record.id,
          orderId: order.id,
          number: `CN-${record.id.slice(0, 8).toUpperCase()}`,
          amount: refundAmount,
          currency: order.currency,
          reference: refundReference,
        })
      }
      const history = [
        ...record.history,
        {at: now, status: "received" as ReturnStatus, actorId: ctx.actorId ?? null, note: null},
        ...(refundReference
          ? [{at: now, status: "refunded" as ReturnStatus, actorId: ctx.actorId ?? null, note: refundReference}]
          : []),
      ]
      const updated = (await this.adapter.returns.update(record.id, {
        status: refundReference ? "refunded" : "received",
        items: updatedItems,
        receivedAt: now,
        refundedAt: refundReference ? now : null,
        refundAmount: creditNote ? refundAmount : null,
        refundReference,
        creditNoteId: creditNote?.id ?? null,
        history,
      }))!
      if (creditNote) {
        await this.kernel.orders.applyRefund(order, refundAmount, ctx, `return:${record.id}`)
      }
      await this.kernel.audit("return", record.id, "receive", "allow", ctx, {
        orderId: order.id,
        restockedQuantity,
        refundAmount: creditNote?.amount ?? 0,
        creditNoteId: creditNote?.id ?? null,
      })
      if (restockedQuantity > 0) {
        await this.kernel.emit(ReturnRestocked, {
          returnId: record.id,
          orderId: order.id,
          quantity: restockedQuantity,
        }, ctx)
      }
      if (creditNote && refundReference) {
        await this.kernel.emit(ReturnRefunded, {
          returnId: record.id,
          orderId: order.id,
          amount: creditNote.amount,
          currency: creditNote.currency,
          creditNoteId: creditNote.id,
        }, ctx)
      }
      return {updated, restockedQuantity, creditNote}
    })
    await this.kernel.notify(result.creditNote ? "return.refunded" : "return.received", order.email, {
      returnId: record.id,
      orderId: order.id,
      amount: result.creditNote?.amount ?? 0,
    })
    return result.updated
  }

  async getReturn(id: string, ctx: CommerceContext = {}): Promise<ReturnRecord> {
    this.kernel.assertCapability("returns")
    const tenantId = this.kernel.tenantOf(ctx)
    return this.findReturn(id, tenantId)
  }

  async listReturns(
    filters: {orderId?: string; status?: ReturnStatus} = {},
    ctx: CommerceContext = {},
  ): Promise<ReturnRecord[]> {
    this.kernel.assertCapability("returns")
    const tenantId = this.kernel.tenantOf(ctx)
    const where: Partial<ReturnRecord> = {tenantId}
    if (filters.orderId) where.orderId = filters.orderId
    if (filters.status) where.status = filters.status
    const records = await this.adapter.returns.findMany(where)
    return records.sort((left, right) => right.requestedAt.localeCompare(left.requestedAt) || left.id.localeCompare(right.id))
  }
}

export type ReturnOrderReference = Order
