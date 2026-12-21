/**
 * Studio resources generated from the public commerce contracts.
 * Studio consumes this metadata instead of owning a second admin UI.
 */
export interface CommerceStudioResource {
  name: string
  label: string
  capability: string
  contract: string
  list?: string
  detail?: string
  actions: string[]
  sensitive?: boolean
}

export const COMMERCE_STUDIO_RESOURCES: readonly CommerceStudioResource[] = [
  {
    name: "products",
    label: "Produits",
    capability: "catalog",
    contract: "commerce.catalog.product.list",
    list: "GET /commerce/catalog/products",
    detail: "GET /commerce/catalog/products/:id",
    actions: ["commerce.catalog.product.create", "commerce.catalog.product.update", "commerce.catalog.product.publish"],
  },
  {
    name: "variants",
    label: "Variantes",
    capability: "catalog",
    contract: "commerce.catalog.variant.list",
    list: "GET /commerce/catalog/variants",
    actions: ["commerce.catalog.variant.create", "commerce.catalog.variant.update"],
  },
  {
    name: "categories",
    label: "Catégories",
    capability: "catalog",
    contract: "commerce.catalog.category.list",
    list: "GET /commerce/catalog/categories",
    actions: ["commerce.catalog.category.create", "commerce.catalog.category.update"],
  },
  {
    name: "carts",
    label: "Paniers",
    capability: "cart",
    contract: "commerce.cart.get",
    list: "GET /commerce/carts",
    detail: "GET /commerce/carts/:id",
    actions: ["commerce.cart.line.add", "commerce.cart.promotion.apply"],
  },
  {
    name: "orders",
    label: "Commandes",
    capability: "orders",
    contract: "commerce.order.list",
    list: "GET /commerce/orders",
    detail: "GET /commerce/orders/:id",
    actions: ["commerce.order.cancel"],
    sensitive: true,
  },
  {
    name: "inventory",
    label: "Stock",
    capability: "inventory",
    contract: "commerce.inventory.list",
    list: "GET /commerce/inventory",
    actions: ["commerce.inventory.restock", "commerce.inventory.reserve", "commerce.inventory.release"],
  },
  {
    name: "shipments",
    label: "Expéditions",
    capability: "shipping",
    contract: "commerce.shipment.list",
    list: "GET /commerce/shipments",
    actions: ["commerce.shipment.create", "commerce.shipment.update"],
  },
  {
    name: "returns",
    label: "Retours",
    capability: "returns",
    contract: "commerce.return.list",
    list: "GET /commerce/returns",
    detail: "GET /commerce/returns/:id",
    actions: ["commerce.return.approve", "commerce.return.reject", "commerce.return.receive"],
    sensitive: true,
  },
  {
    name: "promotions",
    label: "Promotions",
    capability: "promotions",
    contract: "commerce.promotion.list",
    list: "GET /commerce/promotions",
    actions: ["commerce.promotion.create", "commerce.promotion.update"],
  },
  {
    name: "taxes",
    label: "Taxes",
    capability: "taxes",
    contract: "commerce.tax.quote",
    actions: ["commerce.tax.quote"],
  },
  {
    name: "health",
    label: "Diagnostic",
    capability: "foundation",
    contract: "commerce.health",
    actions: [],
  },
]
