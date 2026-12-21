/**
 * Public domain types of @raiton/kit-commerce.
 *
 * The kit is ORM agnostic: these types are the canonical model consumed by the
 * core, the memory adapter and every generated adapter. Optional Raiton Bolts
 * (payments, storage, search, notify, workflow, compliance, vault, agents) are
 * reached through injected hooks, never through static imports.
 */

export const CAPABILITIES = [
  "foundation",
  "catalog",
  "cart",
  "checkout",
  "orders",
  "inventory",
  "shipping",
  "returns",
  "promotions",
  "taxes",
] as const

export type CapabilityId = (typeof CAPABILITIES)[number]

export const CAPABILITY_CODES = {
  foundation: "001",
  catalog: "002",
  cart: "003",
  checkout: "004",
  orders: "005",
  inventory: "006",
  shipping: "007",
  returns: "008",
  promotions: "009",
  taxes: "010",
} as const

export type CapabilityCode = (typeof CAPABILITY_CODES)[CapabilityId]

/** Anything accepted on input: canonical name, legacy code or alias. */
export type CapabilityInput = CapabilityId | CapabilityCode | string

export interface CapabilityDefinition {
  id: CapabilityId
  code: CapabilityCode
  label: string
  summary: string
  requires: readonly CapabilityId[]
  aliases: readonly string[]
  routes: readonly string[]
  commands: readonly string[]
  mcpTools: readonly string[]
  events: readonly string[]
}

export const CAPABILITY_DEFINITIONS: readonly CapabilityDefinition[] = [
  {
    id: "foundation",
    code: "001",
    label: "Socle et configuration",
    summary: "Noyau, configuration, adaptateur de persistance, plugin Raiton, diagnostic et CLI.",
    requires: [],
    aliases: ["core", "socle", "base"],
    routes: ["/commerce/health"],
    commands: ["raiton kit-commerce init", "raiton kit-commerce doctor", "raiton kit-commerce capabilities"],
    mcpTools: [],
    events: ["commerce.installation.completed", "commerce.started", "commerce.audit.recorded"],
  },
  {
    id: "catalog",
    code: "002",
    label: "Catalogue",
    summary: "Produits, variantes, catégories, attributs, médias et publication.",
    requires: ["foundation"],
    aliases: ["catalogue", "products", "produits"],
    routes: ["/commerce/catalog/products", "/commerce/catalog/variants", "/commerce/catalog/categories"],
    commands: ["raiton kit-commerce seed"],
    mcpTools: ["commerce.catalog"],
    events: ["commerce.product.published"],
  },
  {
    id: "cart",
    code: "003",
    label: "Panier",
    summary: "Panier persistant, lignes, quantités, prix serveur, fusion et promotion.",
    requires: ["foundation", "catalog"],
    aliases: ["panier", "carts", "basket"],
    routes: ["/commerce/carts"],
    commands: ["raiton kit-commerce cart"],
    mcpTools: ["commerce.cart"],
    events: ["commerce.cart.updated", "commerce.promotion.applied"],
  },
  {
    id: "checkout",
    code: "004",
    label: "Checkout",
    summary: "Parcours de commande, adresses, livraison, taxes, paiement et confirmation idempotente.",
    requires: ["foundation", "cart"],
    aliases: ["caisse", "checkouts", "payment"],
    routes: ["/commerce/checkouts"],
    commands: ["raiton kit-commerce checkout"],
    mcpTools: ["commerce.checkout"],
    events: ["commerce.checkout.started", "commerce.checkout.completed", "commerce.checkout.failed"],
  },
  {
    id: "orders",
    code: "005",
    label: "Commandes",
    summary: "Commandes, lignes, statuts, annulations, historique et preuves.",
    requires: ["foundation", "checkout"],
    aliases: ["commandes", "order"],
    routes: ["/commerce/orders"],
    commands: ["raiton kit-commerce orders"],
    mcpTools: ["commerce.order"],
    events: ["commerce.order.created", "commerce.order.updated", "commerce.order.cancelled"],
  },
  {
    id: "inventory",
    code: "006",
    label: "Stock",
    summary: "Stock par variante et emplacement, réservations atomiques, seuils et réapprovisionnement.",
    requires: ["foundation", "catalog"],
    aliases: ["stock", "stocks", "inventaire"],
    routes: ["/commerce/inventory"],
    commands: ["raiton kit-commerce inventory"],
    mcpTools: [],
    events: ["commerce.stock.reserved", "commerce.stock.released", "commerce.stock.restocked"],
  },
  {
    id: "shipping",
    code: "007",
    label: "Livraison",
    summary: "Options, transporteurs, colis, suivi et livraison.",
    requires: ["foundation", "orders"],
    aliases: ["livraison", "delivery", "shipments"],
    routes: ["/commerce/shipping"],
    commands: ["raiton kit-commerce shipping"],
    mcpTools: [],
    events: ["commerce.shipment.created", "commerce.shipment.delivered"],
  },
  {
    id: "returns",
    code: "008",
    label: "Retours",
    summary: "Retours, motifs, remboursements, avoirs et réintégration du stock.",
    requires: ["foundation", "orders"],
    aliases: ["retours", "return", "refunds"],
    routes: ["/commerce/returns"],
    commands: ["raiton kit-commerce returns"],
    mcpTools: ["commerce.return"],
    events: [
      "commerce.return.requested",
      "commerce.return.approved",
      "commerce.return.rejected",
      "commerce.return.restocked",
      "commerce.return.refunded",
    ],
  },
  {
    id: "promotions",
    code: "009",
    label: "Promotions",
    summary: "Codes, règles, remises, limites, priorité et incompatibilités.",
    requires: ["foundation", "cart"],
    aliases: ["promo", "promos", "discounts"],
    routes: ["/commerce/promotions"],
    commands: ["raiton kit-commerce promotions"],
    mcpTools: [],
    events: ["commerce.promotion.applied"],
  },
  {
    id: "taxes",
    code: "010",
    label: "Taxes",
    summary: "TVA, taxes locales, exonérations et calcul par destination.",
    requires: ["foundation", "checkout"],
    aliases: ["tax", "taxe", "tva", "vat"],
    routes: ["/commerce/taxes"],
    commands: ["raiton kit-commerce taxes"],
    mcpTools: [],
    events: [],
  },
] as const

export type EntityStatus = "draft" | "active" | "archived"

export interface BaseRecord {
  id: string
  createdAt: string
  updatedAt: string
  tenantId?: string | null
}

export interface MediaReference {
  reference: string
  alt?: string | null
  contentType?: string | null
  position?: number
}

export interface Product extends BaseRecord {
  slug: string
  title: string
  description?: string | null
  status: EntityStatus
  categoryIds: string[]
  attributes: Record<string, unknown>
  media: MediaReference[]
  metadata?: Record<string, unknown>
}

export interface ProductView extends Product {
  variants: Variant[]
}

export interface Variant extends BaseRecord {
  productId: string
  sku: string
  title?: string | null
  /** Price in minor units (integer). Never a float. */
  price: number
  currency: string
  attributes: Record<string, unknown>
  barcode?: string | null
  active: boolean
  weightGrams?: number
}

export interface Category extends BaseRecord {
  name: string
  slug: string
  description?: string | null
  parentId?: string | null
  position: number
  active: boolean
}

export type CartStatus = "active" | "checked_out" | "abandoned"

export interface Destination {
  country: string
  region?: string | null
}

export interface CommerceTotals {
  subtotal: number
  discount: number
  tax: number
  shipping: number
  total: number
  currency: string
}

export interface CartLine extends BaseRecord {
  cartId: string
  variantId: string
  productId: string
  sku: string
  title: string
  quantity: number
  unitPrice: number
  currency: string
  discount: number
  taxAmount: number
  taxRate: number
  total: number
  addedAt: string
}

export interface Cart extends BaseRecord {
  customerId?: string | null
  sessionId?: string | null
  currency: string
  status: CartStatus
  destination: Destination
  promotionCodes: string[]
  shippingOptionCode?: string | null
  totals: CommerceTotals
  lastActivityAt: string
  checkedOutAt?: string | null
  abandonedAt?: string | null
}

export interface CartView extends Cart {
  lines: CartLine[]
}

export interface Address {
  fullName: string
  line1: string
  line2?: string | null
  postalCode: string
  city: string
  region?: string | null
  country: string
  phone?: string | null
}

export interface OrderLine extends BaseRecord {
  orderId: string
  variantId: string
  productId: string
  sku: string
  title: string
  quantity: number
  unitPrice: number
  discount: number
  taxRate: number
  taxAmount: number
  taxIncluded: boolean
  total: number
  currency: string
}

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "refunded"
  | "returned"

export type PaymentStatus = "unpaid" | "paid" | "partially_refunded" | "refunded"

export interface OrderHistoryEntry {
  at: string
  status: OrderStatus | PaymentStatus | string
  actorId?: string | null
  note?: string | null
}

export interface Order extends BaseRecord {
  orderNumber: string
  checkoutId?: string | null
  cartId?: string | null
  customerId?: string | null
  email: string
  currency: string
  status: OrderStatus
  paymentStatus: PaymentStatus
  paymentMethod?: string | null
  paymentReference?: string | null
  subtotal: number
  discountTotal: number
  taxTotal: number
  shippingTotal: number
  total: number
  refundedAmount: number
  shippingAddress: Address
  billingAddress?: Address | null
  shippingOptionCode?: string | null
  promotionCodes: string[]
  history: OrderHistoryEntry[]
  placedAt: string
  deliveredAt?: string | null
  cancelledAt?: string | null
  metadata?: Record<string, unknown>
}

export interface OrderView extends Order {
  lines: OrderLine[]
}

export type ReservationStatus = "active" | "confirmed" | "released" | "expired"

export interface InventoryItem extends BaseRecord {
  variantId: string
  locationId: string
  onHand: number
  reserved: number
  available: number
  threshold: number
  lastSyncAt?: string | null
}

export interface InventoryReservation extends BaseRecord {
  variantId: string
  locationId: string
  itemId: string
  quantity: number
  status: ReservationStatus
  reference?: string | null
  checkoutId?: string | null
  expiresAt: string
  confirmedAt?: string | null
  releasedAt?: string | null
}

export type ShipmentStatus =
  | "pending"
  | "label_created"
  | "shipped"
  | "in_transit"
  | "delivered"
  | "failed"
  | "cancelled"

export interface ShipmentParcel {
  reference?: string | null
  weightGrams?: number
  lengthCm?: number
  widthCm?: number
  heightCm?: number
  description?: string | null
}

export interface TrackingEvent {
  at: string
  status: ShipmentStatus | string
  location?: string | null
  description?: string | null
}

export interface Shipment extends BaseRecord {
  orderId: string
  carrier: string
  service?: string | null
  status: ShipmentStatus
  parcels: ShipmentParcel[]
  trackingNumber: string
  labelReference?: string | null
  events: TrackingEvent[]
  shippedAt?: string | null
  deliveredAt?: string | null
  cancelledAt?: string | null
}

export interface ShippingOption extends BaseRecord {
  code: string
  name: string
  carrier: string
  countries: string[]
  regions?: string[] | null
  minWeightGrams?: number | null
  maxWeightGrams?: number | null
  rate: number
  freeAboveSubtotal?: number | null
  active: boolean
}

export interface ShippingQuote {
  code: string
  name: string
  carrier: string
  rate: number
  currency: string
}

export type ReturnStatus = "requested" | "approved" | "rejected" | "received" | "refunded" | "cancelled"

export type ReturnItemCondition = "good" | "damaged" | "defective"

export interface ReturnItem {
  orderLineId: string
  variantId: string
  quantity: number
  condition: ReturnItemCondition
  restocked?: boolean
}

export interface ReturnHistoryEntry {
  at: string
  status: ReturnStatus
  actorId?: string | null
  note?: string | null
}

export interface ReturnRecord extends BaseRecord {
  orderId: string
  customerId?: string | null
  status: ReturnStatus
  reason: string
  items: ReturnItem[]
  escalated: boolean
  requestedAt: string
  decidedAt?: string | null
  decidedBy?: string | null
  decisionReason?: string | null
  receivedAt?: string | null
  refundedAt?: string | null
  refundAmount?: number | null
  refundReference?: string | null
  creditNoteId?: string | null
  history: ReturnHistoryEntry[]
}

export interface CreditNote extends BaseRecord {
  returnId: string
  orderId: string
  number: string
  amount: number
  currency: string
  reference: string
}

export type PromotionKind = "percentage" | "fixed" | "free_shipping"
export type PromotionStatus = "active" | "archived"

export interface Promotion extends BaseRecord {
  code: string
  name?: string | null
  description?: string | null
  kind: PromotionKind
  percent?: number | null
  amount?: number | null
  currency?: string | null
  status: PromotionStatus
  minSubtotal?: number | null
  maxDiscount?: number | null
  variantIds: string[]
  productIds: string[]
  categoryIds: string[]
  excludedVariantIds: string[]
  excludedProductIds: string[]
  excludedCategoryIds: string[]
  usageLimit?: number | null
  perCustomerLimit?: number | null
  usedCount: number
  usageByCustomer: Record<string, number>
  priority: number
  startsAt?: string | null
  endsAt?: string | null
  incompatibleWith: string[]
  stackable: boolean
}

export interface TaxRule extends BaseRecord {
  name: string
  country: string
  region?: string | null
  categoryId?: string | null
  productId?: string | null
  variantId?: string | null
  /** Percentage rate, 0..100. Deterministic half-up rounding. */
  rate: number
  exempt: boolean
  priority: number
  active: boolean
}

export interface TaxCalculationLine {
  lineId?: string | null
  variantId: string
  productId?: string | null
  categoryIds?: string[]
  grossAmount: number
  quantity?: number
}

export interface TaxLineResult {
  lineId?: string | null
  rate: number
  exempt: boolean
  ruleId?: string | null
  ruleName?: string | null
  grossAmount: number
  netAmount: number
  taxAmount: number
}

export interface TaxCalculationResult {
  lines: TaxLineResult[]
  totalGross: number
  totalNet: number
  totalTax: number
  taxIncluded: boolean
  destination: Destination
}

export interface CheckoutLineSnapshot {
  variantId: string
  productId: string
  sku: string
  title: string
  quantity: number
  unitPrice: number
  discount: number
  taxRate: number
  taxAmount: number
  taxIncluded: boolean
  total: number
}

export type CheckoutStatus = "pending" | "completed" | "failed" | "expired" | "cancelled"

export interface CheckoutSession extends BaseRecord {
  cartId: string
  customerId?: string | null
  customerKey: string
  email: string
  currency: string
  status: CheckoutStatus
  idempotencyKey: string
  shippingAddress: Address
  billingAddress?: Address | null
  shippingOptionCode?: string | null
  shippingOptionName?: string | null
  shippingRate: number
  weightGrams: number
  promotionCodes: string[]
  lines: CheckoutLineSnapshot[]
  totals: CommerceTotals
  reservationIds: string[]
  paymentMethod?: string | null
  paymentReference?: string | null
  orderId?: string | null
  failureCode?: string | null
  expiresAt: string
  completedAt?: string | null
  cancelledAt?: string | null
  expiredAt?: string | null
}

export interface CheckoutView extends CheckoutSession {
  order?: OrderView | null
}

export interface Audit extends BaseRecord {
  actorId?: string | null
  resourceType: string
  resourceId: string
  action: string
  decision: string
  correlationId?: string | null
  at: string
  metadata?: Record<string, unknown>
  signature?: string | null
}

export interface IdempotencyRecord extends BaseRecord {
  key: string
  operation: string
  status: "completed"
  result?: unknown
}

export interface CommerceContext {
  actorId?: string | null
  tenantId?: string | null
  correlationId?: string | null
  requestId?: string | null
  ip?: string | null
  metadata?: Record<string, unknown>
}

export interface CommerceSecretsConfig {
  signingKeyEnv: string
  encryptionKeyEnv: string
}

export interface CommercePersistenceConfig {
  orm?: "prisma" | "drizzle" | "typeorm" | "kysely" | "sequelize" | "generic"
  dialect: "postgres" | "mysql" | "sqlite"
  directory: string
  tablePrefix: string
  strategy: "row" | "schema" | "database"
  manifest: string
}

export interface CommerceObservabilityConfig {
  logLevel: "debug" | "info" | "warn" | "error" | "silent"
  metrics: boolean
  traces: boolean
}

export interface CommerceCartConfig {
  maxLines: number
  maxQuantityPerLine: number
  abandonmentMinutes: number
}

export interface CommerceInventoryConfig {
  defaultLocation: string
  reservationTtlSeconds: number
  lowStockThreshold: number
}

export interface CommerceCheckoutConfig {
  ttlSeconds: number
}

export interface CommerceReturnsConfig {
  windowDays: number
  outOfWindowPolicy: "refuse" | "escalate"
  restockGoodItems: boolean
}

export interface CommerceOrdersConfig {
  cancellableStatuses: OrderStatus[]
}

export interface CommerceTaxesConfig {
  taxIncluded: boolean
  allowFallback: boolean
  fallbackRate: number | null
}

export interface CommercePaymentsConfig {
  provider: "fake" | "hook"
}

export interface CommerceQuotasConfig {
  maxActiveCarts: number
  maxProducts: number
  maxOrdersPerDay: number
}

export interface CommerceModuleConfig {
  capabilities: CapabilityId[]
  multiTenant: boolean
  currency: string
  defaultLocale: string
  defaultRegion: string
  cart: CommerceCartConfig
  inventory: CommerceInventoryConfig
  checkout: CommerceCheckoutConfig
  returns: CommerceReturnsConfig
  orders: CommerceOrdersConfig
  taxes: CommerceTaxesConfig
  payments: CommercePaymentsConfig
  persistence: CommercePersistenceConfig
  secrets: CommerceSecretsConfig
  observability: CommerceObservabilityConfig
  quotas: CommerceQuotasConfig
}

export interface CommerceModuleConfigInput {
  capabilities?: CapabilityInput[] | string
  multiTenant?: boolean
  currency?: string
  defaultLocale?: string
  defaultRegion?: string
  cart?: Partial<CommerceCartConfig>
  inventory?: Partial<CommerceInventoryConfig>
  checkout?: Partial<CommerceCheckoutConfig>
  returns?: Partial<CommerceReturnsConfig>
  orders?: Partial<CommerceOrdersConfig>
  taxes?: Partial<CommerceTaxesConfig>
  payments?: Partial<CommercePaymentsConfig>
  persistence?: Partial<CommercePersistenceConfig>
  secrets?: Partial<CommerceSecretsConfig>
  observability?: Partial<CommerceObservabilityConfig>
  quotas?: Partial<CommerceQuotasConfig>
  adapter?: unknown
  hooks?: CommerceHooks
  [key: string]: unknown
}

export interface PaymentCaptureInput {
  checkoutId: string
  amount: number
  currency: string
  method: string
  token?: string
  providerReference?: string
  idempotencyKey: string
  outcome?: "succeed" | "fail"
}

export interface PaymentRefundInput {
  orderId: string
  returnId?: string
  amount: number
  currency: string
  reason: string
  paymentReference?: string | null
  idempotencyKey: string
}

export interface PaymentResult {
  success: boolean
  reference?: string
  code?: string
  message?: string
}

export interface CarrierShipmentResult {
  carrier?: string
  trackingNumber?: string
  labelReference?: string
}

export interface CommerceHooks {
  payments?: {
    capture?(input: PaymentCaptureInput): Promise<PaymentResult> | PaymentResult
    refund?(input: PaymentRefundInput): Promise<PaymentResult> | PaymentResult
  }
  storage?: {
    put?(input: {key: string; contentType?: string; data?: unknown}): Promise<{reference: string}> | {reference: string}
    remove?(reference: string): Promise<void> | void
    resolveUrl?(reference: string): Promise<string> | string
  }
  search?: {
    index?(document: {
      id: string
      type: "product"
      tenantId?: string | null
      text: string
      data: Record<string, unknown>
    }): Promise<void> | void
    remove?(id: string): Promise<void> | void
    query?(input: {text: string; tenantId?: string | null; limit?: number}): Promise<{items: unknown[]}> | {items: unknown[]}
  }
  notify?: {
    send?(message: {
      channel: "email" | "sms" | "webhook" | "in_app"
      template: string
      to?: string | null
      data?: Record<string, unknown>
    }): Promise<void> | void
  }
  workflow?: {
    start?(input: {workflow: string; input: Record<string, unknown>; idempotencyKey?: string}): Promise<{id: string}> | {id: string}
  }
  compliance?: {
    evidence?(entry: {
      resourceType: string
      resourceId: string
      action: string
      decision: string
      actorId?: string | null
      tenantId?: string | null
      correlationId?: string | null
      metadata?: Record<string, unknown>
    }): Promise<void> | void
  }
  vault?: {
    encrypt?(value: unknown, input: {tenantId?: string | null; purpose: string}): Promise<unknown> | unknown
    sign?(value: unknown): Promise<string> | string
  }
  inventory?: {
    sync?(item: InventoryItem): Promise<void> | void
  }
  shipping?: {
    createShipment?(input: {
      order: Order
      parcels: ShipmentParcel[]
      carrier: string
      idempotencyKey: string
    }): Promise<CarrierShipmentResult> | CarrierShipmentResult
    sync?(shipment: Shipment): Promise<TrackingEvent[]> | TrackingEvent[]
  }
  tax?: {
    resolve?(input: {
      destination: Destination
      variantId: string
      productId?: string | null
      categoryIds: string[]
      tenantId?: string | null
    }): Promise<TaxRule | null> | TaxRule | null
  }
}

export interface RepositoryQuery {
  limit?: number
  offset?: number
  orderBy?: string
  order?: "asc" | "desc"
}

export interface Repository<T extends BaseRecord> {
  findById(id: string): Promise<T | null>
  findOne(where: Partial<T>): Promise<T | null>
  findMany(where?: Partial<T>, query?: RepositoryQuery): Promise<T[]>
  count(where?: Partial<T>): Promise<number>
  create(data: Omit<T, "id" | "createdAt" | "updatedAt"> & Partial<Pick<T, "id" | "createdAt" | "updatedAt">>): Promise<T>
  update(id: string, patch: Partial<T>): Promise<T | null>
  delete(id: string): Promise<boolean>
  clear(): Promise<void>
}

export const ADAPTER_COLLECTIONS = [
  "products",
  "variants",
  "categories",
  "carts",
  "cartLines",
  "orders",
  "orderLines",
  "inventory",
  "reservations",
  "shipments",
  "shippingOptions",
  "returns",
  "creditNotes",
  "promotions",
  "taxRules",
  "checkouts",
  "audits",
] as const

export type AdapterCollection = (typeof ADAPTER_COLLECTIONS)[number]

export interface KitCommerceAdapter {
  readonly name: string
  readonly version: string
  readonly capabilities: CapabilityId[]
  products: Repository<Product>
  variants: Repository<Variant>
  categories: Repository<Category>
  carts: Repository<Cart>
  cartLines: Repository<CartLine>
  orders: Repository<Order>
  orderLines: Repository<OrderLine>
  inventory: Repository<InventoryItem>
  reservations: Repository<InventoryReservation>
  shipments: Repository<Shipment>
  shippingOptions: Repository<ShippingOption>
  returns: Repository<ReturnRecord>
  creditNotes: Repository<CreditNote>
  promotions: Repository<Promotion>
  taxRules: Repository<TaxRule>
  checkouts: Repository<CheckoutSession>
  audits: Repository<Audit>
  transaction<T>(fn: (adapter: KitCommerceAdapter) => Promise<T>): Promise<T>
}

export interface CommerceHealthCheck {
  name: string
  status: "pass" | "warn" | "fail"
  message?: string
  remediation?: string
}

export interface CommerceHealthReport {
  status: "healthy" | "degraded" | "unhealthy"
  adapter: string
  adapterVersion: string
  capabilities: CapabilityId[]
  pendingMigrations: string[]
  checks: CommerceHealthCheck[]
}

export interface CommerceProductInput {
  slug: string
  title: string
  description?: string | null
  status?: EntityStatus
  categoryIds?: string[]
  attributes?: Record<string, unknown>
  media?: MediaReference[]
  metadata?: Record<string, unknown>
}

export interface CommerceVariantInput {
  productId?: string
  sku: string
  title?: string | null
  price: number
  currency?: string
  attributes?: Record<string, unknown>
  barcode?: string | null
  active?: boolean
  weightGrams?: number
}

export interface CommerceCategoryInput {
  name: string
  slug: string
  description?: string | null
  parentId?: string | null
  position?: number
  active?: boolean
}

export interface CartLineInput {
  variantId: string
  quantity: number
}

export interface PromotionInput {
  code: string
  name?: string | null
  description?: string | null
  kind: PromotionKind
  percent?: number | null
  amount?: number | null
  currency?: string | null
  status?: PromotionStatus
  minSubtotal?: number | null
  maxDiscount?: number | null
  variantIds?: string[]
  productIds?: string[]
  categoryIds?: string[]
  excludedVariantIds?: string[]
  excludedProductIds?: string[]
  excludedCategoryIds?: string[]
  usageLimit?: number | null
  perCustomerLimit?: number | null
  priority?: number
  startsAt?: string | null
  endsAt?: string | null
  incompatibleWith?: string[]
  stackable?: boolean
}

export interface PromotionCalculation {
  codes: string[]
  discountTotal: number
  lineDiscounts: Record<string, number>
  shippingDiscount: number
  freeShipping: boolean
  promotions: Array<{code: string; discount: number; shippingDiscount: number}>
}

export interface TaxQuoteInput {
  destination: Destination
  lines: Array<{variantId: string; quantity: number; unitPrice?: number}>
  lineId?: string
}

export interface CheckoutStartInput {
  cartId: string
  email: string
  shippingAddress: Address
  billingAddress?: Address | null
  shippingOptionCode?: string | null
  idempotencyKey?: string
}

export interface CheckoutPaymentInput {
  method?: string
  token?: string
  providerReference?: string
  outcome?: "succeed" | "fail"
}

export interface CheckoutConfirmInput {
  checkoutId: string
  payment?: CheckoutPaymentInput
}

export interface CheckoutResult {
  checkout: CheckoutView
  order?: OrderView | null
  replayed: boolean
}

export interface ShipmentInput {
  carrier?: string
  service?: string | null
  parcels?: ShipmentParcel[]
}

export interface ReturnRequestInput {
  reason: string
  items: Array<{orderLineId: string; quantity: number; condition?: ReturnItemCondition}>
}

export interface ReturnReceiveInput {
  items?: Array<{orderLineId: string; condition?: ReturnItemCondition; restock?: boolean}>
}

export interface CommerceEventContext {
  tenantId?: string | null
  actorId?: string | null
  correlationId?: string | null
}
