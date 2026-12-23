import "reflect-metadata"
import {Authenticate, CurrentUser, Public, Scopes} from "raiton/auth"
import {Body, Controllable, Delete, Get, HealthCheck, Hookable, Param, Patch, Post, Req} from "raiton/framework"
import {Input, Output} from "raiton/contracts"
import type {AuthPrincipal} from "raiton/types"
import {KitCommerceRuntime} from "../kernel.ts"
import {kitCommerceHealth} from "../plugin.ts"
import {COMMERCE_ERRORS, CommerceError, isCommerceError} from "../errors.ts"
import {assertNoCardData} from "../services/helpers.ts"
import type {CommerceContext, EntityStatus, PromotionStatus, ReturnStatus, ShipmentStatus} from "../types.ts"
import {
  CartAddLineBody,
  CartCreateBody,
  CartMergeBody,
  CartPromotionBody,
  CartUpdateLineBody,
  CategoryBody,
  CheckoutCancelBody,
  CheckoutConfirmBody,
  CheckoutStartBody,
  HealthOutput,
  InventoryReserveBody,
  InventoryRestockBody,
  ListQuery,
  OrderCancelBody,
  ProductBody,
  PromotionBody,
  ReturnApproveBody,
  ReturnReceiveBody,
  ReturnRejectBody,
  ReturnRequestBody,
  ShipmentCreateBody,
  ShipmentUpdateBody,
  TaxQuoteBody,
  TaxRuleBody,
  UpdateCategoryBody,
  UpdateProductBody,
  UpdatePromotionBody,
  UpdateVariantBody,
  VariantBody,
  View,
} from "../http/contracts.ts"

function commerce() {
  return KitCommerceRuntime.require()
}

export async function run<T>(work: () => Promise<T> | T): Promise<T | Record<string, unknown>> {
  try {
    return await work()
  } catch (error) {
    if (isCommerceError(error)) {
      return {
        error: true,
        code: error.code,
        status: error.status,
        statusCode: error.status,
        message: error.message,
        ...(error.details ? {details: error.details} : {}),
        docsUrl: error.docsUrl,
      }
    }
    throw error
  }
}

function header(req: any, name: string): string | undefined {
  const headers = req?.headers
  if (!headers) return undefined
  if (typeof headers.get === "function") return headers.get(name) ?? undefined
  return headers[name] ?? headers[name.toLowerCase()] ?? undefined
}

export function requestContext(req: any, principal: AuthPrincipal | null = null): CommerceContext {
  const tenantHeader = header(req, "x-tenant-id") ?? header(req, "x-organization-id")
  const principalTenant = (principal?.attributes as any)?.tenantId ?? (principal?.attributes as any)?.organizationId ?? null
  return {
    actorId: principal?.id ?? null,
    tenantId: tenantHeader ?? principalTenant ?? null,
    correlationId: req?.state?.requestId ?? header(req, "x-correlation-id") ?? null,
    requestId: req?.state?.requestId ?? null,
    ip: req?.ip ?? header(req, "x-forwarded-for") ?? null,
  }
}

export function unauthorized(): never {
  throw Object.assign(
    new CommerceError(COMMERCE_ERRORS.PERMISSION_DENIED, {reason: "unauthenticated"}),
    {status: 401},
  )
}

function principalOrFail(principal: AuthPrincipal | null): AuthPrincipal {
  if (!principal) unauthorized()
  return principal!
}

function query(req: any): Record<string, any> {
  return req?.query ?? {}
}

@Hookable()
@Controllable("/commerce")
export class KitCommerceController {
  @Get("/health")
  @Public()
  @HealthCheck({summary: "Santé de @raiton/kit-commerce"})
  @Output(HealthOutput)
  health() {
    return run(() => kitCommerceHealth())
  }

  // --- Catalog -------------------------------------------------------------

  @Post("/catalog/products")
  @Authenticate("jwt")
  @Scopes("commerce:catalog")
  @Input(ProductBody)
  @Output(View)
  createProduct(@CurrentUser() principal: AuthPrincipal | null, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().catalog.createProduct(body, requestContext(req, principal)))
  }

  @Patch("/catalog/products/:id")
  @Authenticate("jwt")
  @Scopes("commerce:catalog")
  @Input(UpdateProductBody)
  @Output(View)
  updateProduct(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().catalog.updateProduct(id, body.patch ?? body, requestContext(req, principal)))
  }

  @Post("/catalog/products/:id/publish")
  @Authenticate("jwt")
  @Scopes("commerce:catalog")
  @Output(View)
  publishProduct(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().catalog.publishProduct(id, requestContext(req, principal)))
  }

  @Get("/catalog/products")
  @Authenticate("jwt")
  @Scopes("commerce:read")
  @Input({query: ListQuery})
  @Output(View)
  listProducts(@CurrentUser() principal: AuthPrincipal | null, @Req() req: any) {
    principalOrFail(principal)
    const q = query(req)
    return run(() => commerce().catalog.listProducts({
      ...(q.status ? {status: q.status as EntityStatus} : {}),
      ...(q.categoryId ? {categoryId: q.categoryId} : {}),
      ...(q.search ? {search: q.search} : {}),
      ...(q.limit !== undefined ? {limit: Number(q.limit)} : {}),
      ...(q.offset !== undefined ? {offset: Number(q.offset)} : {}),
    }, requestContext(req, principal)))
  }

  @Get("/catalog/products/:id")
  @Authenticate("jwt")
  @Scopes("commerce:read")
  @Output(View)
  getProduct(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().catalog.getProduct(id, requestContext(req, principal)))
  }

  @Post("/catalog/products/:id/variants")
  @Authenticate("jwt")
  @Scopes("commerce:catalog")
  @Input(VariantBody)
  @Output(View)
  createVariant(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().catalog.createVariant(id, body, requestContext(req, principal)))
  }

  @Patch("/catalog/variants/:id")
  @Authenticate("jwt")
  @Scopes("commerce:catalog")
  @Input(UpdateVariantBody)
  @Output(View)
  updateVariant(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().catalog.updateVariant(id, body.patch ?? body, requestContext(req, principal)))
  }

  @Get("/catalog/variants")
  @Authenticate("jwt")
  @Scopes("commerce:read")
  @Input({query: ListQuery})
  @Output(View)
  listVariants(@CurrentUser() principal: AuthPrincipal | null, @Req() req: any) {
    principalOrFail(principal)
    const q = query(req)
    return run(() => commerce().catalog.listVariants({
      ...(q.productId ? {productId: q.productId} : {}),
      ...(q.sku ? {sku: q.sku} : {}),
      ...(q.active !== undefined ? {active: q.active === true || q.active === "true"} : {}),
    }, requestContext(req, principal)))
  }

  @Post("/catalog/categories")
  @Authenticate("jwt")
  @Scopes("commerce:catalog")
  @Input(CategoryBody)
  @Output(View)
  createCategory(@CurrentUser() principal: AuthPrincipal | null, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().catalog.createCategory(body, requestContext(req, principal)))
  }

  @Patch("/catalog/categories/:id")
  @Authenticate("jwt")
  @Scopes("commerce:catalog")
  @Input(UpdateCategoryBody)
  @Output(View)
  updateCategory(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().catalog.updateCategory(id, body.patch ?? body, requestContext(req, principal)))
  }

  @Get("/catalog/categories")
  @Authenticate("jwt")
  @Scopes("commerce:read")
  @Input({query: ListQuery})
  @Output(View)
  listCategories(@CurrentUser() principal: AuthPrincipal | null, @Req() req: any) {
    principalOrFail(principal)
    const q = query(req)
    return run(() => commerce().catalog.listCategories({
      ...(q.parentId !== undefined ? {parentId: q.parentId} : {}),
      ...(q.active !== undefined ? {active: q.active === true || q.active === "true"} : {}),
    }, requestContext(req, principal)))
  }

  // --- Inventory -----------------------------------------------------------

  @Post("/inventory/restock")
  @Authenticate("jwt")
  @Scopes("commerce:write")
  @Input(InventoryRestockBody)
  @Output(View)
  restock(@CurrentUser() principal: AuthPrincipal | null, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().inventory.restock(body, requestContext(req, principal)))
  }

  @Post("/inventory/reserve")
  @Authenticate("jwt")
  @Scopes("commerce:write")
  @Input(InventoryReserveBody)
  @Output(View)
  reserve(@CurrentUser() principal: AuthPrincipal | null, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().inventory.reserve(body, requestContext(req, principal)))
  }

  @Post("/inventory/reservations/:id/release")
  @Authenticate("jwt")
  @Scopes("commerce:write")
  @Output(View)
  releaseReservation(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().inventory.release(id, requestContext(req, principal)))
  }

  @Get("/inventory")
  @Authenticate("jwt")
  @Scopes("commerce:read")
  @Input({query: ListQuery})
  @Output(View)
  listInventory(@CurrentUser() principal: AuthPrincipal | null, @Req() req: any) {
    principalOrFail(principal)
    const q = query(req)
    return run(() => commerce().inventory.listItems({
      ...(q.variantId ? {variantId: q.variantId} : {}),
      ...(q.locationId ? {locationId: q.locationId} : {}),
      ...(q.lowStock !== undefined ? {lowStock: q.lowStock === true || q.lowStock === "true"} : {}),
    }, requestContext(req, principal)))
  }

  // --- Promotions ----------------------------------------------------------

  @Post("/promotions")
  @Authenticate("jwt")
  @Scopes("commerce:write")
  @Input(PromotionBody)
  @Output(View)
  createPromotion(@CurrentUser() principal: AuthPrincipal | null, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().promotions.createPromotion(body, requestContext(req, principal)))
  }

  @Patch("/promotions/:id")
  @Authenticate("jwt")
  @Scopes("commerce:write")
  @Input(UpdatePromotionBody)
  @Output(View)
  updatePromotion(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().promotions.updatePromotion(id, body.patch ?? body, requestContext(req, principal)))
  }

  @Get("/promotions")
  @Authenticate("jwt")
  @Scopes("commerce:read")
  @Input({query: ListQuery})
  @Output(View)
  listPromotions(@CurrentUser() principal: AuthPrincipal | null, @Req() req: any) {
    principalOrFail(principal)
    const q = query(req)
    return run(() => commerce().promotions.listPromotions({
      ...(q.status ? {status: q.status as PromotionStatus} : {}),
    }, requestContext(req, principal)))
  }

  // --- Taxes ---------------------------------------------------------------

  @Post("/taxes/rules")
  @Authenticate("jwt")
  @Scopes("commerce:write")
  @Input(TaxRuleBody)
  @Output(View)
  createTaxRule(@CurrentUser() principal: AuthPrincipal | null, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().taxes.createRule(body, requestContext(req, principal)))
  }

  @Get("/taxes/rules")
  @Authenticate("jwt")
  @Scopes("commerce:read")
  @Output(View)
  listTaxRules(@CurrentUser() principal: AuthPrincipal | null, @Req() req: any) {
    principalOrFail(principal)
    const q = query(req)
    return run(() => commerce().taxes.listRules({
      ...(q.country ? {country: q.country} : {}),
      ...(q.active !== undefined ? {active: q.active === true || q.active === "true"} : {}),
    }, requestContext(req, principal)))
  }

  @Post("/taxes/quote")
  @Authenticate("jwt")
  @Scopes("commerce:checkout")
  @Input(TaxQuoteBody)
  @Output(View)
  quoteTaxes(@CurrentUser() principal: AuthPrincipal | null, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().taxes.quote(body, requestContext(req, principal)))
  }

  // --- Cart ----------------------------------------------------------------

  @Post("/carts")
  @Authenticate("jwt")
  @Scopes("commerce:cart")
  @Input(CartCreateBody)
  @Output(View)
  createCart(@CurrentUser() principal: AuthPrincipal | null, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().cart.createCart(body, requestContext(req, principal)))
  }

  @Get("/carts/:id")
  @Authenticate("jwt")
  @Scopes("commerce:cart")
  @Output(View)
  getCart(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().cart.getCart(id, requestContext(req, principal)))
  }

  @Post("/carts/:id/lines")
  @Authenticate("jwt")
  @Scopes("commerce:cart")
  @Input(CartAddLineBody)
  @Output(View)
  addLine(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().cart.addLine(id, body, requestContext(req, principal)))
  }

  @Patch("/carts/:id/lines/:lineId")
  @Authenticate("jwt")
  @Scopes("commerce:cart")
  @Input(CartUpdateLineBody)
  @Output(View)
  updateLine(
    @CurrentUser() principal: AuthPrincipal | null,
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    principalOrFail(principal)
    return run(() => commerce().cart.updateLine(id, lineId, body, requestContext(req, principal)))
  }

  @Delete("/carts/:id/lines/:lineId")
  @Authenticate("jwt")
  @Scopes("commerce:cart")
  @Output(View)
  removeLine(
    @CurrentUser() principal: AuthPrincipal | null,
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @Req() req: any,
  ) {
    principalOrFail(principal)
    return run(() => commerce().cart.removeLine(id, lineId, requestContext(req, principal)))
  }

  @Post("/carts/:id/merge")
  @Authenticate("jwt")
  @Scopes("commerce:cart")
  @Input(CartMergeBody)
  @Output(View)
  mergeCarts(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().cart.mergeCarts(id, body.sourceCartId, requestContext(req, principal)))
  }

  @Post("/carts/:id/promotions")
  @Authenticate("jwt")
  @Scopes("commerce:cart")
  @Input(CartPromotionBody)
  @Output(View)
  applyPromotion(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().cart.applyPromotion(id, body.code, requestContext(req, principal)))
  }

  @Delete("/carts/:id/promotions/:code")
  @Authenticate("jwt")
  @Scopes("commerce:cart")
  @Output(View)
  removePromotion(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Param("code") code: string, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().cart.removePromotion(id, code, requestContext(req, principal)))
  }

  // --- Checkout ------------------------------------------------------------

  @Post("/checkouts")
  @Authenticate("jwt")
  @Scopes("commerce:checkout")
  @Input(CheckoutStartBody)
  @Output(View)
  startCheckout(@CurrentUser() principal: AuthPrincipal | null, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    assertNoCardData(body, "checkout")
    return run(() => commerce().checkout.start(body, requestContext(req, principal)))
  }

  @Get("/checkouts/:id")
  @Authenticate("jwt")
  @Scopes("commerce:checkout")
  @Output(View)
  getCheckout(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().checkout.getCheckout(id, requestContext(req, principal)))
  }

  @Post("/checkouts/:id/confirm")
  @Authenticate("jwt")
  @Scopes("commerce:checkout")
  @Input(CheckoutConfirmBody)
  @Output(View)
  confirmCheckout(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    assertNoCardData(body, "checkout.payment")
    return run(() => commerce().checkout.confirm(id, body, requestContext(req, principal)))
  }

  @Post("/checkouts/:id/cancel")
  @Authenticate("jwt")
  @Scopes("commerce:checkout")
  @Input(CheckoutCancelBody)
  @Output(View)
  cancelCheckout(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().checkout.cancel(id, body?.reason, requestContext(req, principal)))
  }

  // --- Orders --------------------------------------------------------------

  @Get("/orders")
  @Authenticate("jwt")
  @Scopes("commerce:order")
  @Input({query: ListQuery})
  @Output(View)
  listOrders(@CurrentUser() principal: AuthPrincipal | null, @Req() req: any) {
    principalOrFail(principal)
    const q = query(req)
    return run(() => commerce().orders.listOrders({
      ...(q.status ? {status: q.status} : {}),
      ...(q.customerId ? {customerId: q.customerId} : {}),
      ...(q.email ? {email: q.email} : {}),
      ...(q.limit !== undefined ? {limit: Number(q.limit)} : {}),
      ...(q.offset !== undefined ? {offset: Number(q.offset)} : {}),
    } as any, requestContext(req, principal)))
  }

  @Get("/orders/:id")
  @Authenticate("jwt")
  @Scopes("commerce:order")
  @Output(View)
  getOrder(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().orders.getOrder(id, requestContext(req, principal)))
  }

  @Post("/orders/:id/cancel")
  @Authenticate("jwt")
  @Scopes("commerce:order")
  @Input(OrderCancelBody)
  @Output(View)
  cancelOrder(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().orders.cancelOrder(id, body.reason, requestContext(req, principal)))
  }

  // --- Shipping ------------------------------------------------------------

  @Post("/orders/:id/shipments")
  @Authenticate("jwt")
  @Scopes("commerce:order")
  @Input(ShipmentCreateBody)
  @Output(View)
  createShipment(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().shipping.createShipment(id, body ?? {}, requestContext(req, principal)))
  }

  @Get("/shipments")
  @Authenticate("jwt")
  @Scopes("commerce:read")
  @Input({query: ListQuery})
  @Output(View)
  listShipments(@CurrentUser() principal: AuthPrincipal | null, @Req() req: any) {
    principalOrFail(principal)
    const q = query(req)
    return run(() => commerce().shipping.listShipments({
      ...(q.orderId ? {orderId: q.orderId} : {}),
      ...(q.status ? {status: q.status as ShipmentStatus} : {}),
    }, requestContext(req, principal)))
  }

  @Get("/shipments/track")
  @Authenticate("jwt")
  @Scopes("commerce:read")
  @Input({query: ListQuery})
  @Output(View)
  trackShipment(@CurrentUser() principal: AuthPrincipal | null, @Req() req: any) {
    principalOrFail(principal)
    const q = query(req)
    return run(() => commerce().shipping.track({
      ...(q.trackingNumber ? {trackingNumber: q.trackingNumber} : {}),
      ...(q.shipmentId ? {shipmentId: q.shipmentId} : {}),
    }, requestContext(req, principal)))
  }

  @Post("/shipments/:id/status")
  @Authenticate("jwt")
  @Scopes("commerce:order")
  @Input(ShipmentUpdateBody)
  @Output(View)
  updateShipment(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().shipping.updateStatus(id, {
      status: body.status as ShipmentStatus,
      ...(body.location !== undefined ? {location: body.location} : {}),
      ...(body.description !== undefined ? {description: body.description} : {}),
    }, requestContext(req, principal)))
  }

  // --- Returns -------------------------------------------------------------

  @Post("/orders/:id/returns")
  @Authenticate("jwt")
  @Scopes("commerce:return")
  @Input(ReturnRequestBody)
  @Output(View)
  requestReturn(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().returns.requestReturn(id, body, requestContext(req, principal)))
  }

  @Get("/returns")
  @Authenticate("jwt")
  @Scopes("commerce:return")
  @Input({query: ListQuery})
  @Output(View)
  listReturns(@CurrentUser() principal: AuthPrincipal | null, @Req() req: any) {
    principalOrFail(principal)
    const q = query(req)
    return run(() => commerce().returns.listReturns({
      ...(q.orderId ? {orderId: q.orderId} : {}),
      ...(q.status ? {status: q.status as ReturnStatus} : {}),
    }, requestContext(req, principal)))
  }

  @Get("/returns/:id")
  @Authenticate("jwt")
  @Scopes("commerce:return")
  @Output(View)
  getReturn(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().returns.getReturn(id, requestContext(req, principal)))
  }

  @Post("/returns/:id/approve")
  @Authenticate("jwt")
  @Scopes("commerce:return")
  @Input(ReturnApproveBody)
  @Output(View)
  approveReturn(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().returns.approve(id, body ?? {}, requestContext(req, principal)))
  }

  @Post("/returns/:id/reject")
  @Authenticate("jwt")
  @Scopes("commerce:return")
  @Input(ReturnRejectBody)
  @Output(View)
  rejectReturn(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().returns.reject(id, {reason: body.reason}, requestContext(req, principal)))
  }

  @Post("/returns/:id/receive")
  @Authenticate("jwt")
  @Scopes("commerce:return")
  @Input(ReturnReceiveBody)
  @Output(View)
  receiveReturn(@CurrentUser() principal: AuthPrincipal | null, @Param("id") id: string, @Body() body: any, @Req() req: any) {
    principalOrFail(principal)
    return run(() => commerce().returns.receive(id, body ?? {}, requestContext(req, principal)))
  }
}
