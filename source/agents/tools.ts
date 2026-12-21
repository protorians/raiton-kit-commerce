import {defineTool} from "raiton/framework"
import {KitCommerceRuntime} from "../kernel.ts"
import type {CommerceContext} from "../types.ts"
import {CommerceError, COMMERCE_ERRORS} from "../errors.ts"

function commerce() {
  return KitCommerceRuntime.require()
}

function ctxOf(input: Record<string, any>): CommerceContext {
  return {
    actorId: (input.actorId as string | undefined) ?? "agent",
    tenantId: (input.tenantId as string | undefined) ?? null,
    correlationId: (input.correlationId as string | undefined) ?? null,
  }
}

/**
 * Agent tools exposed when @raiton/agents or @raiton/ai is active. Thin
 * adapters over the same kernel services as HTTP/MCP, without an LLM coupling.
 */
export const commerceCatalogTool = defineTool({
  name: "commerce.catalog",
  description: "Liste les produits ou gère produits, variantes et catégories.",
  scopes: ["commerce:catalog"],
  destructive: false,
  inputSchema: {
    type: "object",
    properties: {
      action: {type: "string", enum: ["list", "get", "create-product", "update-product", "publish", "create-variant", "update-variant", "create-category"]},
      data: {type: "object"},
      tenantId: {type: "string"},
      actorId: {type: "string"},
    },
  },
  async execute(input: any) {
    const ctx = ctxOf(input)
    const data = (input.data ?? {}) as Record<string, any>
    switch (input.action ?? "list") {
      case "list": return commerce().catalog.listProducts(data, ctx)
      case "get": return commerce().catalog.getProduct(data.productId ?? data.id, ctx)
      case "create-product": return commerce().catalog.createProduct(data as any, ctx)
      case "update-product": return commerce().catalog.updateProduct(data.productId ?? data.id, (data.patch ?? data) as any, ctx)
      case "publish": return commerce().catalog.publishProduct(data.productId ?? data.id, ctx)
      case "create-variant": return commerce().catalog.createVariant(data.productId, data as any, ctx)
      case "update-variant": return commerce().catalog.updateVariant(data.variantId ?? data.id, (data.patch ?? data) as any, ctx)
      case "create-category": return commerce().catalog.createCategory(data as any, ctx)
      default: throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "action", value: input.action})
    }
  },
})

export const commerceCartTool = defineTool({
  name: "commerce.cart",
  description: "Gère un panier : création, lignes, fusion et promotions.",
  scopes: ["commerce:cart"],
  destructive: false,
  inputSchema: {
    type: "object",
    properties: {
      action: {type: "string", enum: ["create", "get", "add-line", "update-line", "remove-line", "merge", "apply-promotion"]},
      data: {type: "object"},
      tenantId: {type: "string"},
      actorId: {type: "string"},
    },
  },
  async execute(input: any) {
    const ctx = ctxOf(input)
    const data = (input.data ?? {}) as Record<string, any>
    switch (input.action ?? "get") {
      case "create": return commerce().cart.createCart(data, ctx)
      case "get": return commerce().cart.getCart(data.cartId ?? data.id, ctx)
      case "add-line": return commerce().cart.addLine(data.cartId, {variantId: data.variantId, quantity: data.quantity}, ctx)
      case "update-line": return commerce().cart.updateLine(data.cartId, data.lineId, {quantity: data.quantity}, ctx)
      case "remove-line": return commerce().cart.removeLine(data.cartId, data.lineId, ctx)
      case "merge": return commerce().cart.mergeCarts(data.targetCartId, data.sourceCartId, ctx)
      case "apply-promotion": return commerce().cart.applyPromotion(data.cartId, data.code, ctx)
      default: throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "action", value: input.action})
    }
  },
})

export const commerceCheckoutTool = defineTool({
  name: "commerce.checkout",
  description: "Démarre, confirme ou annule un checkout (jeton de paiement uniquement).",
  scopes: ["commerce:checkout"],
  destructive: false,
  inputSchema: {
    type: "object",
    properties: {
      action: {type: "string", enum: ["start", "confirm", "cancel", "get"]},
      data: {type: "object"},
      tenantId: {type: "string"},
      actorId: {type: "string"},
    },
  },
  async execute(input: any) {
    const ctx = ctxOf(input)
    const data = (input.data ?? {}) as Record<string, any>
    switch (input.action ?? "get") {
      case "start": return commerce().checkout.start(data as any, ctx)
      case "confirm": return commerce().checkout.confirm(data.checkoutId, {payment: data.payment}, ctx)
      case "cancel": return commerce().checkout.cancel(data.checkoutId, data.reason, ctx)
      case "get": return commerce().checkout.getCheckout(data.checkoutId ?? data.id, ctx)
      default: throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "action", value: input.action})
    }
  },
})

export const commerceOrderTool = defineTool({
  name: "commerce.order",
  description: "Lit, liste ou annule une commande et gère les expéditions.",
  scopes: ["commerce:order"],
  destructive: false,
  inputSchema: {
    type: "object",
    properties: {
      action: {type: "string", enum: ["list", "get", "cancel", "shipment-create", "shipment-update", "shipment-track"]},
      data: {type: "object"},
      tenantId: {type: "string"},
      actorId: {type: "string"},
    },
  },
  async execute(input: any) {
    const ctx = ctxOf(input)
    const data = (input.data ?? {}) as Record<string, any>
    switch (input.action ?? "list") {
      case "list": return commerce().orders.listOrders(data, ctx)
      case "get": return commerce().orders.getOrder(data.orderId ?? data.id, ctx)
      case "cancel": return commerce().orders.cancelOrder(data.orderId ?? data.id, data.reason, ctx)
      case "shipment-create": return commerce().shipping.createShipment(data.orderId, data, ctx)
      case "shipment-update": return commerce().shipping.updateStatus(data.shipmentId, data as any, ctx)
      case "shipment-track": return commerce().shipping.track(data, ctx)
      default: throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "action", value: input.action})
    }
  },
})

export const commerceReturnTool = defineTool({
  name: "commerce.return",
  description: "Demande, approuve, refuse ou réceptionne un retour.",
  scopes: ["commerce:return"],
  destructive: false,
  inputSchema: {
    type: "object",
    properties: {
      action: {type: "string", enum: ["request", "approve", "reject", "receive", "get", "list"]},
      data: {type: "object"},
      tenantId: {type: "string"},
      actorId: {type: "string"},
    },
  },
  async execute(input: any) {
    const ctx = ctxOf(input)
    const data = (input.data ?? {}) as Record<string, any>
    switch (input.action ?? "list") {
      case "request": return commerce().returns.requestReturn(data.orderId, data as any, ctx)
      case "approve": return commerce().returns.approve(data.returnId, data, ctx)
      case "reject": return commerce().returns.reject(data.returnId, {reason: data.reason}, ctx)
      case "receive": return commerce().returns.receive(data.returnId, data, ctx)
      case "get": return commerce().returns.getReturn(data.returnId ?? data.id, ctx)
      case "list": return commerce().returns.listReturns(data, ctx)
      default: throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "action", value: input.action})
    }
  },
})

export const COMMERCE_AGENT_TOOLS = [
  commerceCatalogTool,
  commerceCartTool,
  commerceCheckoutTool,
  commerceOrderTool,
  commerceReturnTool,
] as const
