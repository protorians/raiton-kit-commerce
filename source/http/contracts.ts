import {t} from "raiton/contracts"

const actor = {
  actorId: t.optional(t.string()),
  correlationId: t.optional(t.string()),
}

const tenant = {tenantId: t.optional(t.string())}

export const ProductBody = t.object({
  slug: t.string().min(1),
  title: t.string().min(1),
  description: t.optional(t.string()),
  status: t.optional(t.string()),
  categoryIds: t.optional(t.array(t.string())),
  attributes: t.optional(t.any()),
  media: t.optional(t.any()),
  metadata: t.optional(t.any()),
  ...tenant,
  ...actor,
})

export const UpdateProductBody = t.object({
  patch: t.any(),
})

export const VariantBody = t.object({
  sku: t.string().min(1),
  title: t.optional(t.string()),
  price: t.number(),
  currency: t.optional(t.string()),
  attributes: t.optional(t.any()),
  barcode: t.optional(t.string()),
  active: t.optional(t.boolean()),
  weightGrams: t.optional(t.number()),
})

export const UpdateVariantBody = t.object({patch: t.any()})

export const CategoryBody = t.object({
  name: t.string().min(1),
  slug: t.string().min(1),
  description: t.optional(t.string()),
  parentId: t.optional(t.string()),
  position: t.optional(t.number()),
  active: t.optional(t.boolean()),
})

export const UpdateCategoryBody = t.object({patch: t.any()})

export const InventoryRestockBody = t.object({
  variantId: t.string().min(1),
  locationId: t.optional(t.string()),
  quantity: t.number(),
  threshold: t.optional(t.number()),
})

export const InventoryReserveBody = t.object({
  variantId: t.string().min(1),
  locationId: t.optional(t.string()),
  quantity: t.number(),
  ttlSeconds: t.optional(t.number()),
  reference: t.optional(t.string()),
})

export const PromotionBody = t.object({
  code: t.string().min(1),
  name: t.optional(t.string()),
  description: t.optional(t.string()),
  kind: t.string().min(1),
  percent: t.optional(t.number()),
  amount: t.optional(t.number()),
  currency: t.optional(t.string()),
  status: t.optional(t.string()),
  minSubtotal: t.optional(t.number()),
  maxDiscount: t.optional(t.number()),
  variantIds: t.optional(t.array(t.string())),
  productIds: t.optional(t.array(t.string())),
  categoryIds: t.optional(t.array(t.string())),
  excludedVariantIds: t.optional(t.array(t.string())),
  excludedProductIds: t.optional(t.array(t.string())),
  excludedCategoryIds: t.optional(t.array(t.string())),
  usageLimit: t.optional(t.number()),
  perCustomerLimit: t.optional(t.number()),
  priority: t.optional(t.number()),
  startsAt: t.optional(t.string()),
  endsAt: t.optional(t.string()),
  incompatibleWith: t.optional(t.array(t.string())),
  stackable: t.optional(t.boolean()),
})

export const UpdatePromotionBody = t.object({patch: t.any()})

export const CartCreateBody = t.object({
  customerId: t.optional(t.string()),
  sessionId: t.optional(t.string()),
  currency: t.optional(t.string()),
  destination: t.optional(t.any()),
  ...tenant,
  ...actor,
})

export const CartAddLineBody = t.object({
  variantId: t.string().min(1),
  quantity: t.number(),
})

export const CartUpdateLineBody = t.object({quantity: t.number()})

export const CartMergeBody = t.object({sourceCartId: t.string().min(1)})

export const CartPromotionBody = t.object({code: t.string().min(1)})

export const TaxQuoteBody = t.object({
  destination: t.any(),
  lines: t.array(t.object({
    variantId: t.string().min(1),
    quantity: t.number(),
  })),
})

export const TaxRuleBody = t.object({
  name: t.string().min(1),
  country: t.string().min(2),
  region: t.optional(t.string()),
  categoryId: t.optional(t.string()),
  productId: t.optional(t.string()),
  variantId: t.optional(t.string()),
  rate: t.number(),
  exempt: t.optional(t.boolean()),
  priority: t.optional(t.number()),
  active: t.optional(t.boolean()),
})

export const CheckoutStartBody = t.object({
  cartId: t.string().min(1),
  email: t.string().min(1),
  shippingAddress: t.any(),
  billingAddress: t.optional(t.any()),
  shippingOptionCode: t.optional(t.string()),
  idempotencyKey: t.optional(t.string()),
  ...tenant,
  ...actor,
})

export const CheckoutConfirmBody = t.object({
  payment: t.optional(t.any()),
  correlationId: t.optional(t.string()),
})

export const CheckoutCancelBody = t.object({reason: t.optional(t.string())})

export const OrderCancelBody = t.object({reason: t.string().min(1)})

export const ShipmentCreateBody = t.object({
  carrier: t.optional(t.string()),
  service: t.optional(t.string()),
  parcels: t.optional(t.any()),
})

export const ShipmentUpdateBody = t.object({
  status: t.string().min(1),
  location: t.optional(t.string()),
  description: t.optional(t.string()),
})

export const ReturnRequestBody = t.object({
  reason: t.string().min(1),
  items: t.array(t.object({
    orderLineId: t.string().min(1),
    quantity: t.number(),
    condition: t.optional(t.string()),
  })),
})

export const ReturnApproveBody = t.object({note: t.optional(t.string())})

export const ReturnRejectBody = t.object({reason: t.string().min(1)})

export const ReturnReceiveBody = t.object({items: t.optional(t.any())})

export const ListQuery = t.object({
  status: t.optional(t.string()),
  categoryId: t.optional(t.string()),
  productId: t.optional(t.string()),
  search: t.optional(t.string()),
  active: t.optional(t.string()),
  parentId: t.optional(t.string()),
  variantId: t.optional(t.string()),
  locationId: t.optional(t.string()),
  lowStock: t.optional(t.string()),
  customerId: t.optional(t.string()),
  email: t.optional(t.string()),
  orderId: t.optional(t.string()),
  limit: t.optional(t.any()),
  offset: t.optional(t.any()),
})

export const HealthOutput = t.object({
  status: t.string(),
  adapter: t.string(),
  adapterVersion: t.string(),
  capabilities: t.array(t.string()),
  pendingMigrations: t.array(t.string()),
  checks: t.any(),
})

export const ProductOutput = t.any()
export const CartOutput = t.any()
export const CheckoutOutput = t.any()
export const OrderOutput = t.any()
export const ShipmentOutput = t.any()
export const ReturnOutput = t.any()
export const View = t.any()

export interface CommerceHttpContract {
  method: "GET" | "POST" | "PATCH" | "DELETE"
  path: string
  scopes: readonly string[]
  body?: any
  output?: any
}

export const COMMERCE_HTTP_CONTRACTS = {
  health: {method: "GET", path: "/commerce/health", scopes: [], output: HealthOutput},
  createProduct: {method: "POST", path: "/commerce/catalog/products", scopes: ["commerce:catalog"], body: ProductBody, output: ProductOutput},
  updateProduct: {method: "PATCH", path: "/commerce/catalog/products/:id", scopes: ["commerce:catalog"], body: UpdateProductBody, output: ProductOutput},
  publishProduct: {method: "POST", path: "/commerce/catalog/products/:id/publish", scopes: ["commerce:catalog"], output: ProductOutput},
  listProducts: {method: "GET", path: "/commerce/catalog/products", scopes: ["commerce:read"], output: ProductOutput},
  getProduct: {method: "GET", path: "/commerce/catalog/products/:id", scopes: ["commerce:read"], output: ProductOutput},
  createVariant: {method: "POST", path: "/commerce/catalog/products/:id/variants", scopes: ["commerce:catalog"], body: VariantBody},
  updateVariant: {method: "PATCH", path: "/commerce/catalog/variants/:id", scopes: ["commerce:catalog"], body: UpdateVariantBody},
  listVariants: {method: "GET", path: "/commerce/catalog/variants", scopes: ["commerce:read"]},
  createCategory: {method: "POST", path: "/commerce/catalog/categories", scopes: ["commerce:catalog"], body: CategoryBody},
  updateCategory: {method: "PATCH", path: "/commerce/catalog/categories/:id", scopes: ["commerce:catalog"], body: UpdateCategoryBody},
  listCategories: {method: "GET", path: "/commerce/catalog/categories", scopes: ["commerce:read"]},
  restock: {method: "POST", path: "/commerce/inventory/restock", scopes: ["commerce:write"], body: InventoryRestockBody},
  reserve: {method: "POST", path: "/commerce/inventory/reserve", scopes: ["commerce:write"], body: InventoryReserveBody},
  releaseReservation: {method: "POST", path: "/commerce/inventory/reservations/:id/release", scopes: ["commerce:write"]},
  listInventory: {method: "GET", path: "/commerce/inventory", scopes: ["commerce:read"]},
  createPromotion: {method: "POST", path: "/commerce/promotions", scopes: ["commerce:write"], body: PromotionBody},
  updatePromotion: {method: "PATCH", path: "/commerce/promotions/:id", scopes: ["commerce:write"], body: UpdatePromotionBody},
  listPromotions: {method: "GET", path: "/commerce/promotions", scopes: ["commerce:read"]},
  createTaxRule: {method: "POST", path: "/commerce/taxes/rules", scopes: ["commerce:write"], body: TaxRuleBody},
  listTaxRules: {method: "GET", path: "/commerce/taxes/rules", scopes: ["commerce:read"]},
  quoteTaxes: {method: "POST", path: "/commerce/taxes/quote", scopes: ["commerce:checkout"], body: TaxQuoteBody},
  createCart: {method: "POST", path: "/commerce/carts", scopes: ["commerce:cart"], body: CartCreateBody, output: CartOutput},
  getCart: {method: "GET", path: "/commerce/carts/:id", scopes: ["commerce:cart"], output: CartOutput},
  addLine: {method: "POST", path: "/commerce/carts/:id/lines", scopes: ["commerce:cart"], body: CartAddLineBody, output: CartOutput},
  updateLine: {method: "PATCH", path: "/commerce/carts/:id/lines/:lineId", scopes: ["commerce:cart"], body: CartUpdateLineBody, output: CartOutput},
  removeLine: {method: "DELETE", path: "/commerce/carts/:id/lines/:lineId", scopes: ["commerce:cart"], output: CartOutput},
  mergeCarts: {method: "POST", path: "/commerce/carts/:id/merge", scopes: ["commerce:cart"], body: CartMergeBody, output: CartOutput},
  applyPromotion: {method: "POST", path: "/commerce/carts/:id/promotions", scopes: ["commerce:cart"], body: CartPromotionBody, output: CartOutput},
  removePromotion: {method: "DELETE", path: "/commerce/carts/:id/promotions/:code", scopes: ["commerce:cart"], output: CartOutput},
  startCheckout: {method: "POST", path: "/commerce/checkouts", scopes: ["commerce:checkout"], body: CheckoutStartBody, output: CheckoutOutput},
  getCheckout: {method: "GET", path: "/commerce/checkouts/:id", scopes: ["commerce:checkout"], output: CheckoutOutput},
  confirmCheckout: {method: "POST", path: "/commerce/checkouts/:id/confirm", scopes: ["commerce:checkout"], body: CheckoutConfirmBody, output: CheckoutOutput},
  cancelCheckout: {method: "POST", path: "/commerce/checkouts/:id/cancel", scopes: ["commerce:checkout"], body: CheckoutCancelBody, output: CheckoutOutput},
  listOrders: {method: "GET", path: "/commerce/orders", scopes: ["commerce:order"], output: OrderOutput},
  getOrder: {method: "GET", path: "/commerce/orders/:id", scopes: ["commerce:order"], output: OrderOutput},
  cancelOrder: {method: "POST", path: "/commerce/orders/:id/cancel", scopes: ["commerce:order"], body: OrderCancelBody, output: OrderOutput},
  createShipment: {method: "POST", path: "/commerce/orders/:id/shipments", scopes: ["commerce:order"], body: ShipmentCreateBody, output: ShipmentOutput},
  listShipments: {method: "GET", path: "/commerce/shipments", scopes: ["commerce:read"], output: ShipmentOutput},
  trackShipment: {method: "GET", path: "/commerce/shipments/track", scopes: ["commerce:read"], output: ShipmentOutput},
  updateShipment: {method: "POST", path: "/commerce/shipments/:id/status", scopes: ["commerce:order"], body: ShipmentUpdateBody, output: ShipmentOutput},
  requestReturn: {method: "POST", path: "/commerce/orders/:id/returns", scopes: ["commerce:return"], body: ReturnRequestBody, output: ReturnOutput},
  approveReturn: {method: "POST", path: "/commerce/returns/:id/approve", scopes: ["commerce:return"], body: ReturnApproveBody, output: ReturnOutput},
  rejectReturn: {method: "POST", path: "/commerce/returns/:id/reject", scopes: ["commerce:return"], body: ReturnRejectBody, output: ReturnOutput},
  receiveReturn: {method: "POST", path: "/commerce/returns/:id/receive", scopes: ["commerce:return"], body: ReturnReceiveBody, output: ReturnOutput},
  getReturn: {method: "GET", path: "/commerce/returns/:id", scopes: ["commerce:return"], output: ReturnOutput},
  listReturns: {method: "GET", path: "/commerce/returns", scopes: ["commerce:return"], output: ReturnOutput},
} as const satisfies Record<string, CommerceHttpContract>
