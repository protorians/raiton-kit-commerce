import "reflect-metadata"
import {Hookable, McpArg, McpServer, McpTool} from "raiton/framework"
import {KitCommerceRuntime} from "../kernel.ts"
import type {CommerceContext} from "../types.ts"

function commerce() {
  return KitCommerceRuntime.require()
}

function ctxOf(actorId?: string, tenantId?: string, correlationId?: string): CommerceContext {
  return {actorId: actorId ?? null, tenantId: tenantId ?? null, correlationId: correlationId ?? null}
}

function dataOf(data: any): Record<string, any> {
  return data && typeof data === "object" ? data : {}
}

/**
 * MCP tools of @raiton/kit-commerce. Every tool declares its scope and
 * delegates to the exact same kernel services as REST, GraphQL and CLI.
 */
@Hookable()
@McpServer({
  name: "commerce",
  version: "0.1.0-beta.2",
  description: "Commerce : catalogue, panier, checkout, commandes et retours.",
  path: "/__raiton/mcp/commerce",
  exposeDestructive: false,
  rateLimitPerMinute: 120,
})
export class KitCommerceMcpServer {
  @McpTool({
    name: "commerce.catalog",
    description: "Lister ou gérer les produits, variantes et catégories.",
    scopes: ["commerce:catalog"],
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false},
  })
  async catalog(
    @McpArg("action", "list, get, create-product, update-product, publish, create-variant, update-variant, create-category, update-category, list-variants, list-categories") action: string,
    @McpArg("data", "Données de l'action") data?: any,
    @McpArg("actorId", "Acteur") actorId?: string,
    @McpArg("tenantId", "Tenant") tenantId?: string,
    @McpArg("correlationId", "Corrélation") correlationId?: string,
  ) {
    const ctx = ctxOf(actorId, tenantId, correlationId)
    const payload = dataOf(data)
    switch (action) {
      case "list": return commerce().catalog.listProducts(payload, ctx)
      case "get": return commerce().catalog.getProduct(payload.productId ?? payload.id, ctx)
      case "create-product": return commerce().catalog.createProduct(payload as any, ctx)
      case "update-product": return commerce().catalog.updateProduct(payload.productId ?? payload.id, payload.patch ?? payload, ctx)
      case "publish": return commerce().catalog.publishProduct(payload.productId ?? payload.id, ctx)
      case "create-variant": return commerce().catalog.createVariant(payload.productId, payload as any, ctx)
      case "update-variant": return commerce().catalog.updateVariant(payload.variantId ?? payload.id, (payload.patch ?? payload) as any, ctx)
      case "list-variants": return commerce().catalog.listVariants(payload, ctx)
      case "create-category": return commerce().catalog.createCategory(payload as any, ctx)
      case "update-category": return commerce().catalog.updateCategory(payload.categoryId ?? payload.id, payload.patch ?? payload, ctx)
      case "list-categories": return commerce().catalog.listCategories(payload, ctx)
      default: {
        const {CommerceError, COMMERCE_ERRORS} = await import("../errors.ts")
        throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "action", value: action})
      }
    }
  }

  @McpTool({
    name: "commerce.cart",
    description: "Créer, lire ou modifier un panier avec calcul serveur des prix.",
    scopes: ["commerce:cart"],
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false},
  })
  async cart(
    @McpArg("action", "create, get, add-line, update-line, remove-line, merge, apply-promotion, remove-promotion") action: string,
    @McpArg("data", "Données de l'action") data?: any,
    @McpArg("actorId", "Acteur") actorId?: string,
    @McpArg("tenantId", "Tenant") tenantId?: string,
    @McpArg("correlationId", "Corrélation") correlationId?: string,
  ) {
    const ctx = ctxOf(actorId, tenantId, correlationId)
    const payload = dataOf(data)
    switch (action) {
      case "create": return commerce().cart.createCart(payload, ctx)
      case "get": return commerce().cart.getCart(payload.cartId ?? payload.id, ctx)
      case "add-line": return commerce().cart.addLine(payload.cartId, {variantId: payload.variantId, quantity: payload.quantity}, ctx)
      case "update-line": return commerce().cart.updateLine(payload.cartId, payload.lineId, {quantity: payload.quantity}, ctx)
      case "remove-line": return commerce().cart.removeLine(payload.cartId, payload.lineId, ctx)
      case "merge": return commerce().cart.mergeCarts(payload.targetCartId, payload.sourceCartId, ctx)
      case "apply-promotion": return commerce().cart.applyPromotion(payload.cartId, payload.code, ctx)
      case "remove-promotion": return commerce().cart.removePromotion(payload.cartId, payload.code, ctx)
      default: {
        const {CommerceError, COMMERCE_ERRORS} = await import("../errors.ts")
        throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "action", value: action})
      }
    }
  }

  @McpTool({
    name: "commerce.checkout",
    description: "Démarrer, confirmer, annuler ou lire un checkout.",
    scopes: ["commerce:checkout"],
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false},
  })
  async checkout(
    @McpArg("action", "start, confirm, cancel, get") action: string,
    @McpArg("data", "Données de l'action") data?: any,
    @McpArg("actorId", "Acteur") actorId?: string,
    @McpArg("tenantId", "Tenant") tenantId?: string,
    @McpArg("correlationId", "Corrélation") correlationId?: string,
  ) {
    const ctx = ctxOf(actorId, tenantId, correlationId)
    const payload = dataOf(data)
    switch (action) {
      case "start": return commerce().checkout.start(payload as any, ctx)
      case "confirm": return commerce().checkout.confirm(payload.checkoutId, {payment: payload.payment}, ctx)
      case "cancel": return commerce().checkout.cancel(payload.checkoutId, payload.reason, ctx)
      case "get": return commerce().checkout.getCheckout(payload.checkoutId ?? payload.id, ctx)
      default: {
        const {CommerceError, COMMERCE_ERRORS} = await import("../errors.ts")
        throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "action", value: action})
      }
    }
  }

  @McpTool({
    name: "commerce.order",
    description: "Lire, lister ou annuler une commande, créer ou suivre une expédition.",
    scopes: ["commerce:order"],
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false},
  })
  async order(
    @McpArg("action", "list, get, cancel, shipment-create, shipment-update, shipment-track, shipment-list") action: string,
    @McpArg("data", "Données de l'action") data?: any,
    @McpArg("actorId", "Acteur") actorId?: string,
    @McpArg("tenantId", "Tenant") tenantId?: string,
    @McpArg("correlationId", "Corrélation") correlationId?: string,
  ) {
    const ctx = ctxOf(actorId, tenantId, correlationId)
    const payload = dataOf(data)
    switch (action) {
      case "list": return commerce().orders.listOrders(payload, ctx)
      case "get": return commerce().orders.getOrder(payload.orderId ?? payload.id, ctx)
      case "cancel": return commerce().orders.cancelOrder(payload.orderId ?? payload.id, payload.reason, ctx)
      case "shipment-create": return commerce().shipping.createShipment(payload.orderId, payload, ctx)
      case "shipment-update": return commerce().shipping.updateStatus(payload.shipmentId, payload as any, ctx)
      case "shipment-track": return commerce().shipping.track(payload, ctx)
      case "shipment-list": return commerce().shipping.listShipments(payload, ctx)
      default: {
        const {CommerceError, COMMERCE_ERRORS} = await import("../errors.ts")
        throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "action", value: action})
      }
    }
  }

  @McpTool({
    name: "commerce.return",
    description: "Demander, approuver, refuser, réceptionner ou lire un retour.",
    scopes: ["commerce:return"],
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false},
  })
  async returns(
    @McpArg("action", "request, approve, reject, receive, get, list") action: string,
    @McpArg("data", "Données de l'action") data?: any,
    @McpArg("actorId", "Acteur") actorId?: string,
    @McpArg("tenantId", "Tenant") tenantId?: string,
    @McpArg("correlationId", "Corrélation") correlationId?: string,
  ) {
    const ctx = ctxOf(actorId, tenantId, correlationId)
    const payload = dataOf(data)
    switch (action) {
      case "request": return commerce().returns.requestReturn(payload.orderId, payload as any, ctx)
      case "approve": return commerce().returns.approve(payload.returnId, payload, ctx)
      case "reject": return commerce().returns.reject(payload.returnId, {reason: payload.reason}, ctx)
      case "receive": return commerce().returns.receive(payload.returnId, payload, ctx)
      case "get": return commerce().returns.getReturn(payload.returnId ?? payload.id, ctx)
      case "list": return commerce().returns.listReturns(payload, ctx)
      default: {
        const {CommerceError, COMMERCE_ERRORS} = await import("../errors.ts")
        throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "action", value: action})
      }
    }
  }
}

export const COMMERCE_MCP_TOOLS = [
  {name: "commerce.catalog", scope: "commerce:catalog"},
  {name: "commerce.cart", scope: "commerce:cart"},
  {name: "commerce.checkout", scope: "commerce:checkout"},
  {name: "commerce.order", scope: "commerce:order"},
  {name: "commerce.return", scope: "commerce:return"},
] as const
