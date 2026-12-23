import "reflect-metadata"
import {Arg, GqlContext, GqlCurrentUser, Mutation, Query, Resolver} from "raiton/graphql"
import {Authenticate} from "raiton/auth"
import {t} from "raiton/contracts"
import type {AuthPrincipal} from "raiton/types"
import {Hookable} from "raiton/framework"
import {KitCommerceRuntime} from "../kernel.ts"
import {requestContext} from "../controllers/commerce.controller.ts"
import {COMMERCE_ERRORS, CommerceError} from "../errors.ts"

function commerce() {
  return KitCommerceRuntime.require()
}

function requirePrincipal(principal: AuthPrincipal | null): AuthPrincipal {
  if (!principal) {
    throw Object.assign(
      new CommerceError(COMMERCE_ERRORS.PERMISSION_DENIED, {reason: "unauthenticated"}),
      {status: 401},
    )
  }
  return principal
}

/**
 * Optional GraphQL surface. Every field delegates to the same kernel service
 * and guards as REST/MCP, without duplicating business rules.
 */
@Hookable()
@Resolver("CommerceQuery")
@Authenticate("jwt")
export class KitCommerceGraphQLResolver {
  @Query("commerceProducts", {result: t.array(t.any()), scopes: ["commerce:read"]})
  products(
    @GqlCurrentUser() principal: AuthPrincipal | null,
    @Arg("status", t.optional(t.string())) status: string | undefined,
    @Arg("search", t.optional(t.string())) search: string | undefined,
    @GqlContext() context: any,
  ) {
    requirePrincipal(principal)
    return commerce().catalog.listProducts({
      ...(status ? {status: status as any} : {}),
      ...(search ? {search} : {}),
    }, requestContext(context, principal))
  }

  @Query("commerceProduct", {result: t.any(), scopes: ["commerce:read"]})
  product(
    @GqlCurrentUser() principal: AuthPrincipal | null,
    @Arg("productId", t.string()) productId: string,
    @GqlContext() context: any,
  ) {
    requirePrincipal(principal)
    return commerce().catalog.getProduct(productId, requestContext(context, principal))
  }

  @Query("commerceCart", {result: t.any(), scopes: ["commerce:cart"]})
  cart(
    @GqlCurrentUser() principal: AuthPrincipal | null,
    @Arg("cartId", t.string()) cartId: string,
    @GqlContext() context: any,
  ) {
    requirePrincipal(principal)
    return commerce().cart.getCart(cartId, requestContext(context, principal))
  }

  @Query("commerceOrders", {result: t.array(t.any()), scopes: ["commerce:order"]})
  orders(
    @GqlCurrentUser() principal: AuthPrincipal | null,
    @Arg("status", t.optional(t.string())) status: string | undefined,
    @GqlContext() context: any,
  ) {
    requirePrincipal(principal)
    return commerce().orders.listOrders(status ? {status: status as any} : {}, requestContext(context, principal))
  }

  @Query("commerceOrder", {result: t.any(), scopes: ["commerce:order"]})
  order(
    @GqlCurrentUser() principal: AuthPrincipal | null,
    @Arg("orderId", t.string()) orderId: string,
    @GqlContext() context: any,
  ) {
    requirePrincipal(principal)
    return commerce().orders.getOrder(orderId, requestContext(context, principal))
  }

  @Mutation("createCommerceProduct", {result: t.any(), scopes: ["commerce:catalog"]})
  createProduct(
    @GqlCurrentUser() principal: AuthPrincipal | null,
    @Arg("input", t.any()) input: any,
    @GqlContext() context: any,
  ) {
    requirePrincipal(principal)
    return commerce().catalog.createProduct(input, requestContext(context, principal))
  }

  @Mutation("addCommerceCartLine", {result: t.any(), scopes: ["commerce:cart"]})
  addToCart(
    @GqlCurrentUser() principal: AuthPrincipal | null,
    @Arg("cartId", t.string()) cartId: string,
    @Arg("variantId", t.string()) variantId: string,
    @Arg("quantity", t.number()) quantity: number,
    @GqlContext() context: any,
  ) {
    requirePrincipal(principal)
    return commerce().cart.addLine(cartId, {variantId, quantity}, requestContext(context, principal))
  }

  @Mutation("startCommerceCheckout", {result: t.any(), scopes: ["commerce:checkout"]})
  startCheckout(
    @GqlCurrentUser() principal: AuthPrincipal | null,
    @Arg("input", t.any()) input: any,
    @GqlContext() context: any,
  ) {
    requirePrincipal(principal)
    return commerce().checkout.start(input, requestContext(context, principal))
  }

  @Mutation("confirmCommerceCheckout", {result: t.any(), scopes: ["commerce:checkout"]})
  confirmCheckout(
    @GqlCurrentUser() principal: AuthPrincipal | null,
    @Arg("checkoutId", t.string()) checkoutId: string,
    @Arg("payment", t.optional(t.any())) payment: any,
    @GqlContext() context: any,
  ) {
    requirePrincipal(principal)
    return commerce().checkout.confirm(checkoutId, payment ? {payment} : {}, requestContext(context, principal))
  }

  @Mutation("cancelCommerceOrder", {result: t.any(), scopes: ["commerce:order"]})
  cancelOrder(
    @GqlCurrentUser() principal: AuthPrincipal | null,
    @Arg("orderId", t.string()) orderId: string,
    @Arg("reason", t.string()) reason: string,
    @GqlContext() context: any,
  ) {
    requirePrincipal(principal)
    return commerce().orders.cancelOrder(orderId, reason, requestContext(context, principal))
  }

  @Mutation("requestCommerceReturn", {result: t.any(), scopes: ["commerce:return"]})
  requestReturn(
    @GqlCurrentUser() principal: AuthPrincipal | null,
    @Arg("orderId", t.string()) orderId: string,
    @Arg("input", t.any()) input: any,
    @GqlContext() context: any,
  ) {
    requirePrincipal(principal)
    return commerce().returns.requestReturn(orderId, input, requestContext(context, principal))
  }
}

export const COMMERCE_GRAPHQL_FIELDS = [
  {field: "commerceProducts", type: "CommerceProductPage", contract: "commerce.catalog.product.list", args: ["status", "search"]},
  {field: "commerceProduct", type: "CommerceProduct", contract: "commerce.catalog.product.get", args: ["productId"]},
  {field: "commerceCart", type: "CommerceCart", contract: "commerce.cart.get", args: ["cartId"]},
  {field: "commerceOrders", type: "CommerceOrderPage", contract: "commerce.order.list", args: ["status"]},
  {field: "commerceOrder", type: "CommerceOrder", contract: "commerce.order.get", args: ["orderId"]},
  {field: "createCommerceProduct", type: "CommerceProduct", contract: "commerce.catalog.product.create", args: ["input"], mutation: true},
  {field: "addCommerceCartLine", type: "CommerceCart", contract: "commerce.cart.line.add", args: ["cartId", "variantId", "quantity"], mutation: true},
  {field: "startCommerceCheckout", type: "CommerceCheckout", contract: "commerce.checkout.start", args: ["input"], mutation: true},
  {field: "confirmCommerceCheckout", type: "CommerceCheckoutResult", contract: "commerce.checkout.confirm", args: ["checkoutId", "payment"], mutation: true},
  {field: "cancelCommerceOrder", type: "CommerceOrder", contract: "commerce.order.cancel", args: ["orderId", "reason"], mutation: true},
  {field: "requestCommerceReturn", type: "CommerceReturn", contract: "commerce.return.request", args: ["orderId", "input"], mutation: true},
] as const
