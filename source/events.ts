import {defineEvent, t} from "raiton/contracts"
import type {CommerceEventContext} from "./types.ts"

const envelope = {
  eventId: t.string(),
  occurredAt: t.string(),
  tenantId: t.optional(t.string()),
  actorId: t.optional(t.string()),
  correlationId: t.optional(t.string()),
}

export const InstallationCompleted = defineEvent({
  name: "commerce.installation.completed",
  version: 1,
  payload: t.object({
    ...envelope,
    capabilities: t.array(t.string()),
    adapter: t.string(),
  }),
})

export const Started = defineEvent({
  name: "commerce.started",
  version: 1,
  payload: t.object({
    ...envelope,
    capabilities: t.array(t.string()),
    adapter: t.string(),
    currency: t.string(),
  }),
})

export const ProductPublished = defineEvent({
  name: "commerce.product.published",
  version: 1,
  payload: t.object({
    ...envelope,
    productId: t.string(),
    slug: t.string(),
    variantCount: t.number(),
  }),
})

export const CartUpdated = defineEvent({
  name: "commerce.cart.updated",
  version: 1,
  payload: t.object({
    ...envelope,
    cartId: t.string(),
    status: t.string(),
    total: t.number(),
    currency: t.string(),
    lineCount: t.number(),
  }),
})

export const PromotionApplied = defineEvent({
  name: "commerce.promotion.applied",
  version: 1,
  payload: t.object({
    ...envelope,
    cartId: t.string(),
    code: t.string(),
    discount: t.number(),
  }),
})

export const CheckoutStarted = defineEvent({
  name: "commerce.checkout.started",
  version: 1,
  payload: t.object({
    ...envelope,
    checkoutId: t.string(),
    cartId: t.string(),
    total: t.number(),
    currency: t.string(),
  }),
})

export const CheckoutCompleted = defineEvent({
  name: "commerce.checkout.completed",
  version: 1,
  payload: t.object({
    ...envelope,
    checkoutId: t.string(),
    orderId: t.string(),
    total: t.number(),
    currency: t.string(),
    paymentReference: t.optional(t.string()),
  }),
})

export const CheckoutFailed = defineEvent({
  name: "commerce.checkout.failed",
  version: 1,
  payload: t.object({
    ...envelope,
    checkoutId: t.string(),
    code: t.string(),
    cartId: t.optional(t.string()),
  }),
})

export const OrderCreated = defineEvent({
  name: "commerce.order.created",
  version: 1,
  payload: t.object({
    ...envelope,
    orderId: t.string(),
    orderNumber: t.string(),
    total: t.number(),
    currency: t.string(),
  }),
})

export const OrderUpdated = defineEvent({
  name: "commerce.order.updated",
  version: 1,
  payload: t.object({
    ...envelope,
    orderId: t.string(),
    status: t.string(),
    paymentStatus: t.string(),
  }),
})

export const OrderCancelled = defineEvent({
  name: "commerce.order.cancelled",
  version: 1,
  payload: t.object({
    ...envelope,
    orderId: t.string(),
    reason: t.optional(t.string()),
    refunded: t.boolean(),
  }),
})

export const StockReserved = defineEvent({
  name: "commerce.stock.reserved",
  version: 1,
  payload: t.object({
    ...envelope,
    reservationId: t.string(),
    variantId: t.string(),
    locationId: t.string(),
    quantity: t.number(),
  }),
})

export const StockReleased = defineEvent({
  name: "commerce.stock.released",
  version: 1,
  payload: t.object({
    ...envelope,
    reservationId: t.string(),
    variantId: t.string(),
    locationId: t.string(),
    quantity: t.number(),
    reason: t.optional(t.string()),
  }),
})

export const StockRestocked = defineEvent({
  name: "commerce.stock.restocked",
  version: 1,
  payload: t.object({
    ...envelope,
    variantId: t.string(),
    locationId: t.string(),
    quantity: t.number(),
    onHand: t.number(),
  }),
})

export const ShipmentCreated = defineEvent({
  name: "commerce.shipment.created",
  version: 1,
  payload: t.object({
    ...envelope,
    shipmentId: t.string(),
    orderId: t.string(),
    carrier: t.string(),
    trackingNumber: t.string(),
  }),
})

export const ShipmentDelivered = defineEvent({
  name: "commerce.shipment.delivered",
  version: 1,
  payload: t.object({
    ...envelope,
    shipmentId: t.string(),
    orderId: t.string(),
    trackingNumber: t.string(),
  }),
})

export const ReturnRequested = defineEvent({
  name: "commerce.return.requested",
  version: 1,
  payload: t.object({
    ...envelope,
    returnId: t.string(),
    orderId: t.string(),
    itemCount: t.number(),
    escalated: t.boolean(),
  }),
})

export const ReturnApproved = defineEvent({
  name: "commerce.return.approved",
  version: 1,
  payload: t.object({
    ...envelope,
    returnId: t.string(),
    orderId: t.string(),
  }),
})

export const ReturnRejected = defineEvent({
  name: "commerce.return.rejected",
  version: 1,
  payload: t.object({
    ...envelope,
    returnId: t.string(),
    orderId: t.string(),
    reason: t.string(),
  }),
})

export const ReturnRestocked = defineEvent({
  name: "commerce.return.restocked",
  version: 1,
  payload: t.object({
    ...envelope,
    returnId: t.string(),
    orderId: t.string(),
    quantity: t.number(),
  }),
})

export const ReturnRefunded = defineEvent({
  name: "commerce.return.refunded",
  version: 1,
  payload: t.object({
    ...envelope,
    returnId: t.string(),
    orderId: t.string(),
    amount: t.number(),
    currency: t.string(),
    creditNoteId: t.string(),
  }),
})

export const AuditRecorded = defineEvent({
  name: "commerce.audit.recorded",
  version: 1,
  payload: t.object({
    ...envelope,
    auditId: t.string(),
    resourceType: t.string(),
    resourceId: t.string(),
    action: t.string(),
    decision: t.string(),
  }),
})

export const COMMERCE_EVENTS = {
  InstallationCompleted,
  Started,
  ProductPublished,
  CartUpdated,
  PromotionApplied,
  CheckoutStarted,
  CheckoutCompleted,
  CheckoutFailed,
  OrderCreated,
  OrderUpdated,
  OrderCancelled,
  StockReserved,
  StockReleased,
  StockRestocked,
  ShipmentCreated,
  ShipmentDelivered,
  ReturnRequested,
  ReturnApproved,
  ReturnRejected,
  ReturnRestocked,
  ReturnRefunded,
  AuditRecorded,
} as const

const SENSITIVE_KEY = /(secret|password|passwd|token|authorization|api[-_]?key|signing[-_]?key|encryption[-_]?key|cvv|cvc|cvv2|security[-_]?code|card[-_]?number|cardnumber|pan|credit[-_]?card|email|phone)/i

/** Recursively removes secrets, card data and unnecessary PII from events and audits. */
export function sanitizeCommerceData(value: unknown, depth = 0): unknown {
  if (depth > 8) return "[TRUNCATED]"
  if (Array.isArray(value)) return value.map(item => sanitizeCommerceData(item, depth + 1))
  if (value && typeof value === "object") {
    const result: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY.test(key)) {
        result[key] = "[REDACTED]"
      } else if (entry && typeof entry === "object") {
        result[key] = sanitizeCommerceData(entry, depth + 1)
      } else {
        result[key] = entry
      }
    }
    return result
  }
  return value
}

export type CommerceEventListener = (
  name: string,
  payload: Record<string, unknown>,
  context?: CommerceEventContext,
) => void | Promise<void>

export type CommerceEventHost = (
  definition: {name: string; version?: number},
  payload: Record<string, unknown>,
  metadata: Record<string, unknown>,
) => Promise<void> | void

/** Lightweight event publisher with optional Raiton EventBus host bridge. */
export class CommerceEventPublisher {
  private readonly listeners = new Map<string, Set<CommerceEventListener>>()
  private host: CommerceEventHost | null = null

  setHost(host: CommerceEventHost | null): void {
    this.host = host
  }

  on(name: string, listener: CommerceEventListener): () => void {
    const listeners = this.listeners.get(name) ?? new Set<CommerceEventListener>()
    listeners.add(listener)
    this.listeners.set(name, listeners)
    return () => listeners.delete(listener)
  }

  async publish(
    definition: {name: string; version?: number},
    payload: Record<string, unknown>,
    context: CommerceEventContext = {},
    occurredAt: string = new Date().toISOString(),
  ): Promise<Record<string, unknown>> {
    const envelope = {
      eventId: crypto.randomUUID(),
      occurredAt,
      ...(context.tenantId ? {tenantId: context.tenantId} : {}),
      ...(context.actorId ? {actorId: context.actorId} : {}),
      ...(context.correlationId ? {correlationId: context.correlationId} : {}),
      ...(sanitizeCommerceData(payload) as Record<string, unknown>),
    }
    for (const listener of this.listeners.get(definition.name) ?? []) {
      await listener(definition.name, envelope, context)
    }
    for (const listener of this.listeners.get("*") ?? []) {
      await listener(definition.name, envelope, context)
    }
    if (this.host) {
      await this.host(definition, envelope, {
        actorId: context.actorId ?? null,
        tenantId: context.tenantId ?? null,
        correlationId: context.correlationId ?? null,
      })
    }
    return envelope
  }
}
