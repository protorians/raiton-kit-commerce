import {defineCommand, defineQuery, t} from "raiton/contracts"

const ctx = {
  actorId: t.optional(t.string()),
  tenantId: t.optional(t.string()),
  correlationId: t.optional(t.string()),
  requestId: t.optional(t.string()),
}

// --- Catalog ---------------------------------------------------------------

export const CatalogCreateProductCommand = defineCommand({
  name: "commerce.catalog.product.create",
  version: 1,
  description: "Créer un produit en brouillon.",
  payload: t.object({
    slug: t.string().min(1),
    title: t.string().min(1),
    description: t.optional(t.string()),
    status: t.optional(t.string()),
    categoryIds: t.optional(t.array(t.string())),
    attributes: t.optional(t.any()),
    media: t.optional(t.any()),
    metadata: t.optional(t.any()),
    ...ctx,
  }),
})

export const CatalogUpdateProductCommand = defineCommand({
  name: "commerce.catalog.product.update",
  version: 1,
  description: "Mettre à jour un produit.",
  payload: t.object({productId: t.string().min(1), patch: t.any(), ...ctx}),
})

export const CatalogPublishProductCommand = defineCommand({
  name: "commerce.catalog.product.publish",
  version: 1,
  description: "Publier un produit disposant d'au moins une variante active tarifée.",
  payload: t.object({productId: t.string().min(1), ...ctx}),
})

export const CatalogListProductsQuery = defineQuery({
  name: "commerce.catalog.product.list",
  version: 1,
  payload: t.object({
    status: t.optional(t.string()),
    categoryId: t.optional(t.string()),
    search: t.optional(t.string()),
    limit: t.optional(t.number()),
    offset: t.optional(t.number()),
    ...ctx,
  }),
})

export const CatalogGetProductQuery = defineQuery({
  name: "commerce.catalog.product.get",
  version: 1,
  payload: t.object({productId: t.optional(t.string()), slug: t.optional(t.string()), ...ctx}),
})

export const CatalogCreateVariantCommand = defineCommand({
  name: "commerce.catalog.variant.create",
  version: 1,
  description: "Créer une variante tarifée en unités mineures.",
  payload: t.object({
    productId: t.string().min(1),
    sku: t.string().min(1),
    title: t.optional(t.string()),
    price: t.number(),
    currency: t.optional(t.string()),
    attributes: t.optional(t.any()),
    barcode: t.optional(t.string()),
    active: t.optional(t.boolean()),
    weightGrams: t.optional(t.number()),
    ...ctx,
  }),
})

export const CatalogUpdateVariantCommand = defineCommand({
  name: "commerce.catalog.variant.update",
  version: 1,
  description: "Mettre à jour une variante.",
  payload: t.object({variantId: t.string().min(1), patch: t.any(), ...ctx}),
})

export const CatalogListVariantsQuery = defineQuery({
  name: "commerce.catalog.variant.list",
  version: 1,
  payload: t.object({
    productId: t.optional(t.string()),
    active: t.optional(t.boolean()),
    sku: t.optional(t.string()),
    limit: t.optional(t.number()),
    offset: t.optional(t.number()),
    ...ctx,
  }),
})

export const CatalogCreateCategoryCommand = defineCommand({
  name: "commerce.catalog.category.create",
  version: 1,
  description: "Créer une catégorie.",
  payload: t.object({
    name: t.string().min(1),
    slug: t.string().min(1),
    description: t.optional(t.string()),
    parentId: t.optional(t.string()),
    position: t.optional(t.number()),
    active: t.optional(t.boolean()),
    ...ctx,
  }),
})

export const CatalogUpdateCategoryCommand = defineCommand({
  name: "commerce.catalog.category.update",
  version: 1,
  description: "Mettre à jour une catégorie.",
  payload: t.object({categoryId: t.string().min(1), patch: t.any(), ...ctx}),
})

export const CatalogListCategoriesQuery = defineQuery({
  name: "commerce.catalog.category.list",
  version: 1,
  payload: t.object({
    parentId: t.optional(t.string()),
    active: t.optional(t.boolean()),
    ...ctx,
  }),
})

// --- Inventory -------------------------------------------------------------

export const InventoryRestockCommand = defineCommand({
  name: "commerce.inventory.restock",
  version: 1,
  description: "Réapprovisionner une variante.",
  payload: t.object({
    variantId: t.string().min(1),
    locationId: t.optional(t.string()),
    quantity: t.number(),
    threshold: t.optional(t.number()),
    ...ctx,
  }),
})

export const InventoryReserveCommand = defineCommand({
  name: "commerce.inventory.reserve",
  version: 1,
  description: "Réserver du stock de manière atomique.",
  payload: t.object({
    variantId: t.string().min(1),
    locationId: t.optional(t.string()),
    quantity: t.number(),
    ttlSeconds: t.optional(t.number()),
    reference: t.optional(t.string()),
    checkoutId: t.optional(t.string()),
    ...ctx,
  }),
})

export const InventoryReleaseCommand = defineCommand({
  name: "commerce.inventory.release",
  version: 1,
  description: "Libérer une réservation de stock.",
  payload: t.object({reservationId: t.string().min(1), ...ctx}),
})

export const InventoryListQuery = defineQuery({
  name: "commerce.inventory.list",
  version: 1,
  payload: t.object({
    variantId: t.optional(t.string()),
    locationId: t.optional(t.string()),
    lowStock: t.optional(t.boolean()),
    ...ctx,
  }),
})

// --- Promotions ------------------------------------------------------------

export const PromotionCreateCommand = defineCommand({
  name: "commerce.promotion.create",
  version: 1,
  description: "Créer une promotion.",
  payload: t.object({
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
    ...ctx,
  }),
})

export const PromotionUpdateCommand = defineCommand({
  name: "commerce.promotion.update",
  version: 1,
  description: "Mettre à jour ou archiver une promotion.",
  payload: t.object({promotionId: t.string().min(1), patch: t.any(), ...ctx}),
})

export const PromotionListQuery = defineQuery({
  name: "commerce.promotion.list",
  version: 1,
  payload: t.object({status: t.optional(t.string()), ...ctx}),
})

export const PromotionGetQuery = defineQuery({
  name: "commerce.promotion.get",
  version: 1,
  payload: t.object({promotionId: t.optional(t.string()), code: t.optional(t.string()), ...ctx}),
})

// --- Cart ------------------------------------------------------------------

export const CartCreateCommand = defineCommand({
  name: "commerce.cart.create",
  version: 1,
  description: "Créer un panier persistant.",
  payload: t.object({
    customerId: t.optional(t.string()),
    sessionId: t.optional(t.string()),
    currency: t.optional(t.string()),
    destination: t.optional(t.any()),
    ...ctx,
  }),
})

export const CartGetQuery = defineQuery({
  name: "commerce.cart.get",
  version: 1,
  payload: t.object({cartId: t.string().min(1), ...ctx}),
})

export const CartAddLineCommand = defineCommand({
  name: "commerce.cart.line.add",
  version: 1,
  description: "Ajouter une variante au panier avec prix serveur.",
  payload: t.object({
    cartId: t.string().min(1),
    variantId: t.string().min(1),
    quantity: t.number(),
    ...ctx,
  }),
})

export const CartUpdateLineCommand = defineCommand({
  name: "commerce.cart.line.update",
  version: 1,
  description: "Modifier la quantité d'une ligne de panier.",
  payload: t.object({
    cartId: t.string().min(1),
    lineId: t.string().min(1),
    quantity: t.number(),
    ...ctx,
  }),
})

export const CartRemoveLineCommand = defineCommand({
  name: "commerce.cart.line.remove",
  version: 1,
  description: "Retirer une ligne du panier.",
  payload: t.object({
    cartId: t.string().min(1),
    lineId: t.string().min(1),
    ...ctx,
  }),
})

export const CartMergeCommand = defineCommand({
  name: "commerce.cart.merge",
  version: 1,
  description: "Fusionner deux paniers dans la limite du stock.",
  payload: t.object({
    targetCartId: t.string().min(1),
    sourceCartId: t.string().min(1),
    ...ctx,
  }),
})

export const CartApplyPromotionCommand = defineCommand({
  name: "commerce.cart.promotion.apply",
  version: 1,
  description: "Appliquer un code promotionnel calculé côté serveur.",
  payload: t.object({
    cartId: t.string().min(1),
    code: t.string().min(1),
    ...ctx,
  }),
})

export const CartRemovePromotionCommand = defineCommand({
  name: "commerce.cart.promotion.remove",
  version: 1,
  description: "Retirer un code promotionnel du panier.",
  payload: t.object({
    cartId: t.string().min(1),
    code: t.string().min(1),
    ...ctx,
  }),
})

// --- Taxes -----------------------------------------------------------------

export const TaxQuoteQuery = defineQuery({
  name: "commerce.tax.quote",
  version: 1,
  description: "Calculer les taxes d'un panier pour une destination (prix serveur).",
  payload: t.object({
    destination: t.any(),
    lines: t.array(t.object({
      variantId: t.string().min(1),
      quantity: t.number(),
    })),
    ...ctx,
  }),
})

// --- Checkout --------------------------------------------------------------

export const CheckoutStartCommand = defineCommand({
  name: "commerce.checkout.start",
  version: 1,
  description: "Démarrer un checkout idempotent depuis un panier.",
  payload: t.object({
    cartId: t.string().min(1),
    email: t.string().min(1),
    shippingAddress: t.any(),
    billingAddress: t.optional(t.any()),
    shippingOptionCode: t.optional(t.string()),
    idempotencyKey: t.optional(t.string()),
    ...ctx,
  }),
})

export const CheckoutConfirmCommand = defineCommand({
  name: "commerce.checkout.confirm",
  version: 1,
  description: "Confirmer un checkout avec un paiement délégué (jamais de données carte).",
  payload: t.object({
    checkoutId: t.string().min(1),
    payment: t.optional(t.any()),
    ...ctx,
  }),
})

export const CheckoutCancelCommand = defineCommand({
  name: "commerce.checkout.cancel",
  version: 1,
  description: "Annuler un checkout en attente et libérer ses réservations.",
  payload: t.object({
    checkoutId: t.string().min(1),
    reason: t.optional(t.string()),
    ...ctx,
  }),
})

export const CheckoutGetQuery = defineQuery({
  name: "commerce.checkout.get",
  version: 1,
  payload: t.object({checkoutId: t.string().min(1), ...ctx}),
})

// --- Orders ----------------------------------------------------------------

export const OrderListQuery = defineQuery({
  name: "commerce.order.list",
  version: 1,
  payload: t.object({
    status: t.optional(t.string()),
    customerId: t.optional(t.string()),
    email: t.optional(t.string()),
    limit: t.optional(t.number()),
    offset: t.optional(t.number()),
    ...ctx,
  }),
})

export const OrderGetQuery = defineQuery({
  name: "commerce.order.get",
  version: 1,
  payload: t.object({orderId: t.string().min(1), ...ctx}),
})

export const OrderCancelCommand = defineCommand({
  name: "commerce.order.cancel",
  version: 1,
  description: "Annuler une commande selon la politique et rembourser si payée.",
  payload: t.object({
    orderId: t.string().min(1),
    reason: t.string().min(1),
    ...ctx,
  }),
})

// --- Shipping --------------------------------------------------------------

export const ShipmentCreateCommand = defineCommand({
  name: "commerce.shipment.create",
  version: 1,
  description: "Créer une expédition pour une commande.",
  payload: t.object({
    orderId: t.string().min(1),
    carrier: t.optional(t.string()),
    service: t.optional(t.string()),
    parcels: t.optional(t.any()),
    ...ctx,
  }),
})

export const ShipmentUpdateCommand = defineCommand({
  name: "commerce.shipment.update",
  version: 1,
  description: "Mettre à jour le statut de suivi d'une expédition.",
  payload: t.object({
    shipmentId: t.string().min(1),
    status: t.string().min(1),
    location: t.optional(t.string()),
    description: t.optional(t.string()),
    ...ctx,
  }),
})

export const ShipmentTrackQuery = defineQuery({
  name: "commerce.shipment.track",
  version: 1,
  payload: t.object({
    trackingNumber: t.optional(t.string()),
    shipmentId: t.optional(t.string()),
    ...ctx,
  }),
})

export const ShipmentListQuery = defineQuery({
  name: "commerce.shipment.list",
  version: 1,
  payload: t.object({
    orderId: t.optional(t.string()),
    status: t.optional(t.string()),
    ...ctx,
  }),
})

// --- Returns ---------------------------------------------------------------

export const ReturnRequestCommand = defineCommand({
  name: "commerce.return.request",
  version: 1,
  description: "Demander un retour dans la fenêtre autorisée.",
  payload: t.object({
    orderId: t.string().min(1),
    reason: t.string().min(1),
    items: t.array(t.object({
      orderLineId: t.string().min(1),
      quantity: t.number(),
      condition: t.optional(t.string()),
    })),
    ...ctx,
  }),
})

export const ReturnApproveCommand = defineCommand({
  name: "commerce.return.approve",
  version: 1,
  payload: t.object({returnId: t.string().min(1), note: t.optional(t.string()), ...ctx}),
})

export const ReturnRejectCommand = defineCommand({
  name: "commerce.return.reject",
  version: 1,
  payload: t.object({returnId: t.string().min(1), reason: t.string().min(1), ...ctx}),
})

export const ReturnReceiveCommand = defineCommand({
  name: "commerce.return.receive",
  version: 1,
  description: "Réceptionner un retour, réintégrer le stock et rembourser.",
  payload: t.object({
    returnId: t.string().min(1),
    items: t.optional(t.any()),
    ...ctx,
  }),
})

export const ReturnGetQuery = defineQuery({
  name: "commerce.return.get",
  version: 1,
  payload: t.object({returnId: t.string().min(1), ...ctx}),
})

export const ReturnListQuery = defineQuery({
  name: "commerce.return.list",
  version: 1,
  payload: t.object({
    orderId: t.optional(t.string()),
    status: t.optional(t.string()),
    ...ctx,
  }),
})

// --- Health ----------------------------------------------------------------

export const CommerceHealthQuery = defineQuery({
  name: "commerce.health",
  version: 1,
  payload: t.object({...ctx}),
})

export const COMMERCE_CQRS_CONTRACTS = {
  CatalogCreateProductCommand,
  CatalogUpdateProductCommand,
  CatalogPublishProductCommand,
  CatalogListProductsQuery,
  CatalogGetProductQuery,
  CatalogCreateVariantCommand,
  CatalogUpdateVariantCommand,
  CatalogListVariantsQuery,
  CatalogCreateCategoryCommand,
  CatalogUpdateCategoryCommand,
  CatalogListCategoriesQuery,
  InventoryRestockCommand,
  InventoryReserveCommand,
  InventoryReleaseCommand,
  InventoryListQuery,
  PromotionCreateCommand,
  PromotionUpdateCommand,
  PromotionListQuery,
  PromotionGetQuery,
  CartCreateCommand,
  CartGetQuery,
  CartAddLineCommand,
  CartUpdateLineCommand,
  CartRemoveLineCommand,
  CartMergeCommand,
  CartApplyPromotionCommand,
  CartRemovePromotionCommand,
  TaxQuoteQuery,
  CheckoutStartCommand,
  CheckoutConfirmCommand,
  CheckoutCancelCommand,
  CheckoutGetQuery,
  OrderListQuery,
  OrderGetQuery,
  OrderCancelCommand,
  ShipmentCreateCommand,
  ShipmentUpdateCommand,
  ShipmentTrackQuery,
  ShipmentListQuery,
  ReturnRequestCommand,
  ReturnApproveCommand,
  ReturnRejectCommand,
  ReturnReceiveCommand,
  ReturnGetQuery,
  ReturnListQuery,
  CommerceHealthQuery,
} as const
