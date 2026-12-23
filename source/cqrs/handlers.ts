import "reflect-metadata"
import {CommandHandler, QueryHandler} from "raiton/cqrs"
import {Hookable} from "raiton/framework"
import {KitCommerceRuntime, type KitCommerceKernel} from "../kernel.ts"
import type {CommerceContext, OrderStatus, ShipmentStatus, EntityStatus, PromotionStatus, ReturnStatus} from "../types.ts"
import * as C from "./contracts.ts"

function kernel(): KitCommerceKernel {
  return KitCommerceRuntime.require()
}

function ctxOf(payload: Record<string, any>): CommerceContext {
  return {
    actorId: payload.actorId ?? null,
    tenantId: payload.tenantId ?? null,
    correlationId: payload.correlationId ?? payload.requestId ?? null,
    requestId: payload.requestId ?? null,
  }
}

function paginate<T>(items: T[], payload: Record<string, any>): {items: T[]; total: number; limit: number; offset: number} {
  const offset = Math.max(0, Number(payload.offset ?? 0))
  const limit = Math.min(200, Math.max(1, Number(payload.limit ?? 50)))
  return {items: items.slice(offset, offset + limit), total: items.length, limit, offset}
}

// --- Catalog ---------------------------------------------------------------

@Hookable()
@CommandHandler(C.CatalogCreateProductCommand)
export class CatalogCreateProductHandler {
  async handle(message: any) {
    return kernel().track("catalog.product.create", () => kernel().catalog.createProduct(message.payload, ctxOf(message.payload)))
  }
}

@Hookable()
@CommandHandler(C.CatalogUpdateProductCommand)
export class CatalogUpdateProductHandler {
  async handle(message: any) {
    return kernel().track("catalog.product.update", () =>
      kernel().catalog.updateProduct(message.payload.productId, message.payload.patch, ctxOf(message.payload)))
  }
}

@Hookable()
@CommandHandler(C.CatalogPublishProductCommand)
export class CatalogPublishProductHandler {
  async handle(message: any) {
    return kernel().track("catalog.product.publish", () =>
      kernel().catalog.publishProduct(message.payload.productId, ctxOf(message.payload)))
  }
}

@Hookable()
@QueryHandler(C.CatalogListProductsQuery)
export class CatalogListProductsHandler {
  async handle(message: any) {
    const p = message.payload
    const products = await kernel().catalog.listProducts({
      ...(p.status ? {status: p.status as EntityStatus} : {}),
      ...(p.categoryId ? {categoryId: p.categoryId} : {}),
      ...(p.search ? {search: p.search} : {}),
    }, ctxOf(p))
    return paginate(products, p)
  }
}

@Hookable()
@QueryHandler(C.CatalogGetProductQuery)
export class CatalogGetProductHandler {
  async handle(message: any) {
    const p = message.payload
    if (p.productId) return kernel().catalog.getProduct(p.productId, ctxOf(p))
    if (p.slug) return kernel().catalog.getProductBySlug(p.slug, ctxOf(p))
    throw new Error("productId ou slug requis")
  }
}

@Hookable()
@CommandHandler(C.CatalogCreateVariantCommand)
export class CatalogCreateVariantHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().catalog.createVariant(p.productId, {
      sku: p.sku,
      ...(p.title !== undefined ? {title: p.title} : {}),
      price: p.price,
      ...(p.currency !== undefined ? {currency: p.currency} : {}),
      ...(p.attributes !== undefined ? {attributes: p.attributes} : {}),
      ...(p.barcode !== undefined ? {barcode: p.barcode} : {}),
      ...(p.active !== undefined ? {active: p.active} : {}),
      ...(p.weightGrams !== undefined ? {weightGrams: p.weightGrams} : {}),
    }, ctxOf(p))
  }
}

@Hookable()
@CommandHandler(C.CatalogUpdateVariantCommand)
export class CatalogUpdateVariantHandler {
  async handle(message: any) {
    return kernel().catalog.updateVariant(message.payload.variantId, message.payload.patch, ctxOf(message.payload))
  }
}

@Hookable()
@QueryHandler(C.CatalogListVariantsQuery)
export class CatalogListVariantsHandler {
  async handle(message: any) {
    const p = message.payload
    const variants = await kernel().catalog.listVariants({
      ...(p.productId ? {productId: p.productId} : {}),
      ...(p.active !== undefined ? {active: p.active} : {}),
      ...(p.sku ? {sku: p.sku} : {}),
    }, ctxOf(p))
    return paginate(variants, p)
  }
}

@Hookable()
@CommandHandler(C.CatalogCreateCategoryCommand)
export class CatalogCreateCategoryHandler {
  async handle(message: any) {
    return kernel().catalog.createCategory(message.payload, ctxOf(message.payload))
  }
}

@Hookable()
@CommandHandler(C.CatalogUpdateCategoryCommand)
export class CatalogUpdateCategoryHandler {
  async handle(message: any) {
    return kernel().catalog.updateCategory(message.payload.categoryId, message.payload.patch, ctxOf(message.payload))
  }
}

@Hookable()
@QueryHandler(C.CatalogListCategoriesQuery)
export class CatalogListCategoriesHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().catalog.listCategories({
      ...(p.parentId !== undefined ? {parentId: p.parentId} : {}),
      ...(p.active !== undefined ? {active: p.active} : {}),
    }, ctxOf(p))
  }
}

// --- Inventory -------------------------------------------------------------

@Hookable()
@CommandHandler(C.InventoryRestockCommand)
export class InventoryRestockHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().track("inventory.restock", () => kernel().inventory.restock({
      variantId: p.variantId,
      ...(p.locationId !== undefined ? {locationId: p.locationId} : {}),
      quantity: p.quantity,
      ...(p.threshold !== undefined ? {threshold: p.threshold} : {}),
    }, ctxOf(p)))
  }
}

@Hookable()
@CommandHandler(C.InventoryReserveCommand)
export class InventoryReserveHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().track("inventory.reserve", () => kernel().inventory.reserve({
      variantId: p.variantId,
      ...(p.locationId !== undefined ? {locationId: p.locationId} : {}),
      quantity: p.quantity,
      ...(p.ttlSeconds !== undefined ? {ttlSeconds: p.ttlSeconds} : {}),
      ...(p.reference !== undefined ? {reference: p.reference} : {}),
      ...(p.checkoutId !== undefined ? {checkoutId: p.checkoutId} : {}),
    }, ctxOf(p)))
  }
}

@Hookable()
@CommandHandler(C.InventoryReleaseCommand)
export class InventoryReleaseHandler {
  async handle(message: any) {
    return kernel().inventory.release(message.payload.reservationId, ctxOf(message.payload))
  }
}

@Hookable()
@QueryHandler(C.InventoryListQuery)
export class InventoryListHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().inventory.listItems({
      ...(p.variantId ? {variantId: p.variantId} : {}),
      ...(p.locationId ? {locationId: p.locationId} : {}),
      ...(p.lowStock !== undefined ? {lowStock: p.lowStock} : {}),
    }, ctxOf(p))
  }
}

// --- Promotions ------------------------------------------------------------

@Hookable()
@CommandHandler(C.PromotionCreateCommand)
export class PromotionCreateHandler {
  async handle(message: any) {
    return kernel().track("promotion.create", () => kernel().promotions.createPromotion(message.payload, ctxOf(message.payload)))
  }
}

@Hookable()
@CommandHandler(C.PromotionUpdateCommand)
export class PromotionUpdateHandler {
  async handle(message: any) {
    return kernel().promotions.updatePromotion(message.payload.promotionId, message.payload.patch, ctxOf(message.payload))
  }
}

@Hookable()
@QueryHandler(C.PromotionListQuery)
export class PromotionListHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().promotions.listPromotions({
      ...(p.status ? {status: p.status as PromotionStatus} : {}),
    }, ctxOf(p))
  }
}

@Hookable()
@QueryHandler(C.PromotionGetQuery)
export class PromotionGetHandler {
  async handle(message: any) {
    const p = message.payload
    if (p.promotionId) return kernel().promotions.getPromotion(p.promotionId, ctxOf(p))
    if (p.code) {
      const promotion = await kernel().promotions.getPromotionByCode(p.code, ctxOf(p))
      if (!promotion) {
        const {CommerceError, COMMERCE_ERRORS} = await import("../errors.ts")
        throw new CommerceError(COMMERCE_ERRORS.PROMOTION_NOT_FOUND, {code: p.code})
      }
      return promotion
    }
    throw new Error("promotionId ou code requis")
  }
}

// --- Cart ------------------------------------------------------------------

@Hookable()
@CommandHandler(C.CartCreateCommand)
export class CartCreateHandler {
  async handle(message: any) {
    return kernel().track("cart.create", () => kernel().cart.createCart(message.payload, ctxOf(message.payload)))
  }
}

@Hookable()
@QueryHandler(C.CartGetQuery)
export class CartGetHandler {
  async handle(message: any) {
    return kernel().cart.getCart(message.payload.cartId, ctxOf(message.payload))
  }
}

@Hookable()
@CommandHandler(C.CartAddLineCommand)
export class CartAddLineHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().track("cart.line.add", () => kernel().cart.addLine(p.cartId, {variantId: p.variantId, quantity: p.quantity}, ctxOf(p)))
  }
}

@Hookable()
@CommandHandler(C.CartUpdateLineCommand)
export class CartUpdateLineHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().cart.updateLine(p.cartId, p.lineId, {quantity: p.quantity}, ctxOf(p))
  }
}

@Hookable()
@CommandHandler(C.CartRemoveLineCommand)
export class CartRemoveLineHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().cart.removeLine(p.cartId, p.lineId, ctxOf(p))
  }
}

@Hookable()
@CommandHandler(C.CartMergeCommand)
export class CartMergeHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().cart.mergeCarts(p.targetCartId, p.sourceCartId, ctxOf(p))
  }
}

@Hookable()
@CommandHandler(C.CartApplyPromotionCommand)
export class CartApplyPromotionHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().track("cart.promotion.apply", () => kernel().cart.applyPromotion(p.cartId, p.code, ctxOf(p)))
  }
}

@Hookable()
@CommandHandler(C.CartRemovePromotionCommand)
export class CartRemovePromotionHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().cart.removePromotion(p.cartId, p.code, ctxOf(p))
  }
}

// --- Taxes -----------------------------------------------------------------

@Hookable()
@QueryHandler(C.TaxQuoteQuery)
export class TaxQuoteHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().taxes.quote({
      destination: p.destination,
      lines: p.lines,
    }, ctxOf(p))
  }
}

// --- Checkout --------------------------------------------------------------

@Hookable()
@CommandHandler(C.CheckoutStartCommand)
export class CheckoutStartHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().track("checkout.start", () => kernel().checkout.start({
      cartId: p.cartId,
      email: p.email,
      shippingAddress: p.shippingAddress,
      ...(p.billingAddress !== undefined ? {billingAddress: p.billingAddress} : {}),
      ...(p.shippingOptionCode !== undefined ? {shippingOptionCode: p.shippingOptionCode} : {}),
      ...(p.idempotencyKey !== undefined ? {idempotencyKey: p.idempotencyKey} : {}),
    }, ctxOf(p)))
  }
}

@Hookable()
@CommandHandler(C.CheckoutConfirmCommand)
export class CheckoutConfirmHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().track("checkout.confirm", () => kernel().checkout.confirm(p.checkoutId, {
      ...(p.payment !== undefined ? {payment: p.payment} : {}),
    }, ctxOf(p)))
  }
}

@Hookable()
@CommandHandler(C.CheckoutCancelCommand)
export class CheckoutCancelHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().checkout.cancel(p.checkoutId, p.reason, ctxOf(p))
  }
}

@Hookable()
@QueryHandler(C.CheckoutGetQuery)
export class CheckoutGetHandler {
  async handle(message: any) {
    return kernel().checkout.getCheckout(message.payload.checkoutId, ctxOf(message.payload))
  }
}

// --- Orders ----------------------------------------------------------------

@Hookable()
@QueryHandler(C.OrderListQuery)
export class OrderListHandler {
  async handle(message: any) {
    const p = message.payload
    const orders = await kernel().orders.listOrders({
      ...(p.status ? {status: p.status as OrderStatus} : {}),
      ...(p.customerId ? {customerId: p.customerId} : {}),
      ...(p.email ? {email: p.email} : {}),
    }, ctxOf(p))
    return paginate(orders, p)
  }
}

@Hookable()
@QueryHandler(C.OrderGetQuery)
export class OrderGetHandler {
  async handle(message: any) {
    return kernel().orders.getOrder(message.payload.orderId, ctxOf(message.payload))
  }
}

@Hookable()
@CommandHandler(C.OrderCancelCommand)
export class OrderCancelHandler {
  async handle(message: any) {
    return kernel().track("order.cancel", () => kernel().orders.cancelOrder(message.payload.orderId, message.payload.reason, ctxOf(message.payload)))
  }
}

// --- Shipping --------------------------------------------------------------

@Hookable()
@CommandHandler(C.ShipmentCreateCommand)
export class ShipmentCreateHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().shipping.createShipment(p.orderId, {
      ...(p.carrier !== undefined ? {carrier: p.carrier} : {}),
      ...(p.service !== undefined ? {service: p.service} : {}),
      ...(p.parcels !== undefined ? {parcels: p.parcels} : {}),
    }, ctxOf(p))
  }
}

@Hookable()
@CommandHandler(C.ShipmentUpdateCommand)
export class ShipmentUpdateHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().shipping.updateStatus(p.shipmentId, {
      status: p.status as ShipmentStatus,
      ...(p.location !== undefined ? {location: p.location} : {}),
      ...(p.description !== undefined ? {description: p.description} : {}),
    }, ctxOf(p))
  }
}

@Hookable()
@QueryHandler(C.ShipmentTrackQuery)
export class ShipmentTrackHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().shipping.track({
      ...(p.trackingNumber ? {trackingNumber: p.trackingNumber} : {}),
      ...(p.shipmentId ? {shipmentId: p.shipmentId} : {}),
    }, ctxOf(p))
  }
}

@Hookable()
@QueryHandler(C.ShipmentListQuery)
export class ShipmentListHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().shipping.listShipments({
      ...(p.orderId ? {orderId: p.orderId} : {}),
      ...(p.status ? {status: p.status as ShipmentStatus} : {}),
    }, ctxOf(p))
  }
}

// --- Returns ---------------------------------------------------------------

@Hookable()
@CommandHandler(C.ReturnRequestCommand)
export class ReturnRequestHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().track("return.request", () => kernel().returns.requestReturn(p.orderId, {
      reason: p.reason,
      items: p.items,
    }, ctxOf(p)))
  }
}

@Hookable()
@CommandHandler(C.ReturnApproveCommand)
export class ReturnApproveHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().returns.approve(p.returnId, p.note !== undefined ? {note: p.note} : {}, ctxOf(p))
  }
}

@Hookable()
@CommandHandler(C.ReturnRejectCommand)
export class ReturnRejectHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().returns.reject(p.returnId, {reason: p.reason}, ctxOf(p))
  }
}

@Hookable()
@CommandHandler(C.ReturnReceiveCommand)
export class ReturnReceiveHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().track("return.receive", () => kernel().returns.receive(p.returnId, {
      ...(p.items !== undefined ? {items: p.items} : {}),
    }, ctxOf(p)))
  }
}

@Hookable()
@QueryHandler(C.ReturnGetQuery)
export class ReturnGetHandler {
  async handle(message: any) {
    return kernel().returns.getReturn(message.payload.returnId, ctxOf(message.payload))
  }
}

@Hookable()
@QueryHandler(C.ReturnListQuery)
export class ReturnListHandler {
  async handle(message: any) {
    const p = message.payload
    return kernel().returns.listReturns({
      ...(p.orderId ? {orderId: p.orderId} : {}),
      ...(p.status ? {status: p.status as ReturnStatus} : {}),
    }, ctxOf(p))
  }
}

// --- Health ----------------------------------------------------------------

@Hookable()
@QueryHandler(C.CommerceHealthQuery)
export class CommerceHealthHandler {
  async handle() {
    return kernel().health()
  }
}
