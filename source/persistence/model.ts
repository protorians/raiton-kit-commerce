import type {CapabilityId} from "../types.ts"

export const MODEL_VERSION = 1
export const GENERATOR_VERSION = "0.1.0-beta.2"

export type EntityArtifact = "schema" | "model" | "repository" | "migration" | "adapter"
export const DEFAULT_ARTIFACTS: EntityArtifact[] = ["schema", "model", "repository", "migration", "adapter"]

export type FieldType = "uuid" | "string" | "text" | "integer" | "number" | "boolean" | "timestamp" | "json" | "enum"

export interface CanonicalField {
  name: string
  type: FieldType
  nullable?: boolean
  unique?: boolean
  index?: boolean
  reference?: string
  sensitivity?: "public" | "personal" | "encrypted"
}

export interface GenerationOptions {
  workdir: string
  orm: "prisma" | "drizzle" | "typeorm" | "kysely" | "sequelize" | "generic"
  dialect: "postgres" | "mysql" | "sqlite"
  capabilities?: string[]
  entities?: string[]
  artifacts?: EntityArtifact[]
  tablePrefix?: string
  tenantStrategy?: "row" | "schema" | "database"
  mode?: "create" | "patch"
  directory?: string
}

export interface GeneratedFilePlan {
  path: string
  artifact: EntityArtifact
  capability: CapabilityId
  entity: string
  content: string
  hash: string
  status?: "create" | "update" | "conflict"
}

export interface GenerationPlan {
  orm: GenerationOptions["orm"]
  dialect: GenerationOptions["dialect"]
  tablePrefix: string
  capabilities: string[]
  entities: string[]
  files: GeneratedFilePlan[]
}

export interface CanonicalEntity {
  name: string
  table: string
  capability: CapabilityId
  fields: CanonicalField[]
  constraints: string[]
  indexes: string[]
  dependencies: string[]
}

const base: CanonicalField[] = [
  {name: "id", type: "uuid", unique: true},
  {name: "created_at", type: "timestamp"},
  {name: "updated_at", type: "timestamp"},
  {name: "tenant_id", type: "uuid", nullable: true, index: true},
]

function entity(
  name: string,
  table: string,
  capability: CapabilityId,
  fields: CanonicalField[],
  options: Partial<Pick<CanonicalEntity, "constraints" | "indexes" | "dependencies">> = {},
): CanonicalEntity {
  return {
    name,
    table,
    capability,
    fields: [...base, ...fields],
    constraints: options.constraints ?? [],
    indexes: options.indexes ?? [],
    dependencies: options.dependencies ?? [],
  }
}

export const CANONICAL_ENTITIES: CanonicalEntity[] = [
  entity("Product", "product", "catalog", [
    {name: "slug", type: "string"},
    {name: "title", type: "string"},
    {name: "description", type: "text", nullable: true},
    {name: "status", type: "enum", index: true},
    {name: "category_ids", type: "json"},
    {name: "attributes", type: "json"},
    {name: "media", type: "json"},
    {name: "metadata", type: "json", nullable: true},
  ], {constraints: ["uq(tenant_id, slug)"]}),
  entity("Variant", "variant", "catalog", [
    {name: "product_id", type: "uuid", reference: "Product", index: true},
    {name: "sku", type: "string", index: true},
    {name: "title", type: "string", nullable: true},
    {name: "price", type: "integer"},
    {name: "currency", type: "string"},
    {name: "attributes", type: "json"},
    {name: "barcode", type: "string", nullable: true},
    {name: "active", type: "boolean"},
    {name: "weight_grams", type: "integer", nullable: true},
  ], {constraints: ["uq(tenant_id, sku)"], dependencies: ["Product"]}),
  entity("Category", "category", "catalog", [
    {name: "name", type: "string"},
    {name: "slug", type: "string"},
    {name: "description", type: "text", nullable: true},
    {name: "parent_id", type: "uuid", nullable: true, reference: "Category"},
    {name: "position", type: "integer"},
    {name: "active", type: "boolean"},
  ], {constraints: ["uq(tenant_id, slug)"]}),
  entity("Cart", "cart", "cart", [
    {name: "customer_id", type: "string", nullable: true, index: true},
    {name: "session_id", type: "string", nullable: true, index: true},
    {name: "currency", type: "string"},
    {name: "status", type: "enum", index: true},
    {name: "destination", type: "json"},
    {name: "promotion_codes", type: "json"},
    {name: "shipping_option_code", type: "string", nullable: true},
    {name: "totals", type: "json"},
    {name: "last_activity_at", type: "timestamp"},
    {name: "checked_out_at", type: "timestamp", nullable: true},
    {name: "abandoned_at", type: "timestamp", nullable: true},
  ]),
  entity("CartLine", "cart_line", "cart", [
    {name: "cart_id", type: "uuid", reference: "Cart", index: true},
    {name: "variant_id", type: "uuid", reference: "Variant"},
    {name: "product_id", type: "uuid", reference: "Product"},
    {name: "sku", type: "string"},
    {name: "title", type: "string"},
    {name: "quantity", type: "integer"},
    {name: "unit_price", type: "integer"},
    {name: "currency", type: "string"},
    {name: "discount", type: "integer"},
    {name: "tax_amount", type: "integer"},
    {name: "tax_rate", type: "number"},
    {name: "total", type: "integer"},
    {name: "added_at", type: "timestamp"},
  ], {constraints: ["uq(cart_id, variant_id)"], dependencies: ["Cart", "Variant"]}),
  entity("CheckoutSession", "checkout_session", "checkout", [
    {name: "cart_id", type: "uuid", reference: "Cart"},
    {name: "customer_id", type: "string", nullable: true},
    {name: "customer_key", type: "string"},
    {name: "email", type: "string", sensitivity: "personal"},
    {name: "currency", type: "string"},
    {name: "status", type: "enum", index: true},
    {name: "idempotency_key", type: "string"},
    {name: "shipping_address", type: "json", sensitivity: "personal"},
    {name: "billing_address", type: "json", nullable: true, sensitivity: "personal"},
    {name: "shipping_option_code", type: "string", nullable: true},
    {name: "shipping_option_name", type: "string", nullable: true},
    {name: "shipping_rate", type: "integer"},
    {name: "weight_grams", type: "integer"},
    {name: "promotion_codes", type: "json"},
    {name: "lines", type: "json"},
    {name: "totals", type: "json"},
    {name: "reservation_ids", type: "json"},
    {name: "payment_method", type: "string", nullable: true},
    {name: "payment_reference", type: "string", nullable: true},
    {name: "order_id", type: "uuid", nullable: true},
    {name: "failure_code", type: "string", nullable: true},
    {name: "expires_at", type: "timestamp", index: true},
    {name: "completed_at", type: "timestamp", nullable: true},
    {name: "cancelled_at", type: "timestamp", nullable: true},
    {name: "expired_at", type: "timestamp", nullable: true},
  ], {constraints: ["uq(tenant_id, idempotency_key)"], dependencies: ["Cart"]}),
  entity("Order", "order", "orders", [
    {name: "order_number", type: "string"},
    {name: "checkout_id", type: "uuid", nullable: true},
    {name: "cart_id", type: "uuid", nullable: true},
    {name: "customer_id", type: "string", nullable: true, index: true},
    {name: "email", type: "string", sensitivity: "personal"},
    {name: "currency", type: "string"},
    {name: "status", type: "enum", index: true},
    {name: "payment_status", type: "enum"},
    {name: "payment_method", type: "string", nullable: true},
    {name: "payment_reference", type: "string", nullable: true},
    {name: "subtotal", type: "integer"},
    {name: "discount_total", type: "integer"},
    {name: "tax_total", type: "integer"},
    {name: "shipping_total", type: "integer"},
    {name: "total", type: "integer"},
    {name: "refunded_amount", type: "integer"},
    {name: "shipping_address", type: "json", sensitivity: "personal"},
    {name: "billing_address", type: "json", nullable: true, sensitivity: "personal"},
    {name: "shipping_option_code", type: "string", nullable: true},
    {name: "promotion_codes", type: "json"},
    {name: "history", type: "json"},
    {name: "placed_at", type: "timestamp"},
    {name: "delivered_at", type: "timestamp", nullable: true},
    {name: "cancelled_at", type: "timestamp", nullable: true},
    {name: "metadata", type: "json", nullable: true},
  ], {constraints: ["uq(tenant_id, order_number)"], dependencies: ["CheckoutSession"]}),
  entity("OrderLine", "order_line", "orders", [
    {name: "order_id", type: "uuid", reference: "Order", index: true},
    {name: "variant_id", type: "uuid", reference: "Variant"},
    {name: "product_id", type: "uuid", reference: "Product"},
    {name: "sku", type: "string"},
    {name: "title", type: "string"},
    {name: "quantity", type: "integer"},
    {name: "unit_price", type: "integer"},
    {name: "discount", type: "integer"},
    {name: "tax_rate", type: "number"},
    {name: "tax_amount", type: "integer"},
    {name: "tax_included", type: "boolean"},
    {name: "total", type: "integer"},
    {name: "currency", type: "string"},
  ], {dependencies: ["Order"]}),
  entity("InventoryItem", "inventory_item", "inventory", [
    {name: "variant_id", type: "uuid", reference: "Variant", index: true},
    {name: "location_id", type: "string"},
    {name: "on_hand", type: "integer"},
    {name: "reserved", type: "integer"},
    {name: "available", type: "integer"},
    {name: "threshold", type: "integer"},
    {name: "last_sync_at", type: "timestamp", nullable: true},
  ], {constraints: ["uq(tenant_id, variant_id, location_id)"], dependencies: ["Variant"]}),
  entity("InventoryReservation", "inventory_reservation", "inventory", [
    {name: "variant_id", type: "uuid", reference: "Variant"},
    {name: "location_id", type: "string"},
    {name: "item_id", type: "uuid", reference: "InventoryItem"},
    {name: "quantity", type: "integer"},
    {name: "status", type: "enum", index: true},
    {name: "reference", type: "string", nullable: true},
    {name: "checkout_id", type: "uuid", nullable: true, index: true},
    {name: "expires_at", type: "timestamp", index: true},
    {name: "confirmed_at", type: "timestamp", nullable: true},
    {name: "released_at", type: "timestamp", nullable: true},
  ], {dependencies: ["InventoryItem"]}),
  entity("ShippingOption", "shipping_option", "shipping", [
    {name: "code", type: "string"},
    {name: "name", type: "string"},
    {name: "carrier", type: "string"},
    {name: "countries", type: "json"},
    {name: "regions", type: "json", nullable: true},
    {name: "min_weight_grams", type: "integer", nullable: true},
    {name: "max_weight_grams", type: "integer", nullable: true},
    {name: "rate", type: "integer"},
    {name: "free_above_subtotal", type: "integer", nullable: true},
    {name: "active", type: "boolean"},
  ], {constraints: ["uq(tenant_id, code)"]}),
  entity("Shipment", "shipment", "shipping", [
    {name: "order_id", type: "uuid", reference: "Order", index: true},
    {name: "carrier", type: "string"},
    {name: "service", type: "string", nullable: true},
    {name: "status", type: "enum", index: true},
    {name: "parcels", type: "json"},
    {name: "tracking_number", type: "string", index: true},
    {name: "label_reference", type: "string", nullable: true},
    {name: "events", type: "json"},
    {name: "shipped_at", type: "timestamp", nullable: true},
    {name: "delivered_at", type: "timestamp", nullable: true},
    {name: "cancelled_at", type: "timestamp", nullable: true},
  ], {dependencies: ["Order"]}),
  entity("Return", "return", "returns", [
    {name: "order_id", type: "uuid", reference: "Order", index: true},
    {name: "customer_id", type: "string", nullable: true},
    {name: "status", type: "enum", index: true},
    {name: "reason", type: "text"},
    {name: "items", type: "json"},
    {name: "escalated", type: "boolean"},
    {name: "requested_at", type: "timestamp"},
    {name: "decided_at", type: "timestamp", nullable: true},
    {name: "decided_by", type: "string", nullable: true},
    {name: "decision_reason", type: "text", nullable: true},
    {name: "received_at", type: "timestamp", nullable: true},
    {name: "refunded_at", type: "timestamp", nullable: true},
    {name: "refund_amount", type: "integer", nullable: true},
    {name: "refund_reference", type: "string", nullable: true},
    {name: "credit_note_id", type: "uuid", nullable: true},
    {name: "history", type: "json"},
  ], {dependencies: ["Order"]}),
  entity("CreditNote", "credit_note", "returns", [
    {name: "return_id", type: "uuid", reference: "Return", index: true},
    {name: "order_id", type: "uuid", reference: "Order"},
    {name: "number", type: "string"},
    {name: "amount", type: "integer"},
    {name: "currency", type: "string"},
    {name: "reference", type: "string"},
  ], {dependencies: ["Return"]}),
  entity("Promotion", "promotion", "promotions", [
    {name: "code", type: "string"},
    {name: "name", type: "string", nullable: true},
    {name: "description", type: "text", nullable: true},
    {name: "kind", type: "enum"},
    {name: "percent", type: "number", nullable: true},
    {name: "amount", type: "integer", nullable: true},
    {name: "currency", type: "string", nullable: true},
    {name: "status", type: "enum", index: true},
    {name: "min_subtotal", type: "integer", nullable: true},
    {name: "max_discount", type: "integer", nullable: true},
    {name: "variant_ids", type: "json"},
    {name: "product_ids", type: "json"},
    {name: "category_ids", type: "json"},
    {name: "excluded_variant_ids", type: "json"},
    {name: "excluded_product_ids", type: "json"},
    {name: "excluded_category_ids", type: "json"},
    {name: "usage_limit", type: "integer", nullable: true},
    {name: "per_customer_limit", type: "integer", nullable: true},
    {name: "used_count", type: "integer"},
    {name: "usage_by_customer", type: "json"},
    {name: "priority", type: "integer"},
    {name: "starts_at", type: "timestamp", nullable: true},
    {name: "ends_at", type: "timestamp", nullable: true},
    {name: "incompatible_with", type: "json"},
    {name: "stackable", type: "boolean"},
  ], {constraints: ["uq(tenant_id, code)"]}),
  entity("TaxRule", "tax_rule", "taxes", [
    {name: "name", type: "string"},
    {name: "country", type: "string"},
    {name: "region", type: "string", nullable: true},
    {name: "category_id", type: "uuid", nullable: true},
    {name: "product_id", type: "uuid", nullable: true},
    {name: "variant_id", type: "uuid", nullable: true},
    {name: "rate", type: "number"},
    {name: "exempt", type: "boolean"},
    {name: "priority", type: "integer"},
    {name: "active", type: "boolean"},
  ]),
  entity("Audit", "audit", "foundation", [
    {name: "actor_id", type: "string", nullable: true},
    {name: "resource_type", type: "string"},
    {name: "resource_id", type: "string"},
    {name: "action", type: "string"},
    {name: "decision", type: "string"},
    {name: "correlation_id", type: "string", nullable: true},
    {name: "at", type: "timestamp"},
    {name: "metadata", type: "json", nullable: true},
    {name: "signature", type: "string", nullable: true},
  ]),
]

export function entityForCapabilities(capabilities: string[]): CanonicalEntity[] {
  const set = new Set(capabilities)
  return CANONICAL_ENTITIES.filter(entity => set.has(entity.capability))
}
