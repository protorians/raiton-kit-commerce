import "reflect-metadata"
import {MemoryKitCommerceAdapter} from "../source/adapters/memory.ts"
import {createKitCommerceKernel, KitCommerceKernel, KitCommerceRuntime, setKitCommerceAdapter} from "../source/kernel.ts"
import {
  CAPABILITIES,
  type CapabilityId,
  type CommerceContext,
  type CommerceHooks,
  type CommerceModuleConfigInput,
  type ProductView,
  type Variant,
  type CartView,
  type OrderView,
  type CheckoutResult,
  type Address,
} from "../source/types.ts"

process.env.COMMERCE_SIGNING_KEY = "test-commerce-signing-key"
process.env.COMMERCE_ENCRYPTION_KEY = "test-commerce-encryption-key"

export const ALL_CAPABILITIES: CapabilityId[] = [...CAPABILITIES]

export class TestClock {
  current: number
  constructor(start = Date.parse("2026-01-01T00:00:00.000Z")) {
    this.current = start
  }
  now = (): number => this.current
  advance(ms: number): number {
    this.current += ms
    return this.current
  }
  advanceDays(days: number): number {
    return this.advance(days * 86_400_000)
  }
}

export function config(input: CommerceModuleConfigInput = {}): CommerceModuleConfigInput {
  return {capabilities: [...ALL_CAPABILITIES], ...input}
}

export interface KernelHarness {
  kernel: KitCommerceKernel
  adapter: MemoryKitCommerceAdapter
  clock: TestClock
}

export function makeKernel(
  input: CommerceModuleConfigInput = {},
  options: {
    adapter?: MemoryKitCommerceAdapter
    clock?: TestClock
    hooks?: CommerceHooks
    env?: Record<string, string | undefined>
  } = {},
): KernelHarness {
  const adapter = options.adapter ?? new MemoryKitCommerceAdapter()
  const clock = options.clock ?? new TestClock()
  KitCommerceRuntime.reset()
  const kernel = createKitCommerceKernel(config(input), {
    adapter,
    now: clock.now,
    hooks: options.hooks,
    validateSecrets: false,
  })
  KitCommerceRuntime.use(kernel)
  return {kernel, adapter, clock}
}

export function adminContext(overrides: CommerceContext = {}): CommerceContext {
  return {
    actorId: "operator-1",
    correlationId: "corr-1",
    ...overrides,
  }
}

export const address: Address = {
  fullName: "Ada Lovelace",
  line1: "1 Market Street",
  postalCode: "75001",
  city: "Paris",
  country: "FR",
}

export async function seedCatalog(
  kernel: KitCommerceKernel,
  overrides: {price?: number; stock?: number; slug?: string; sku?: string} = {},
  ctx: CommerceContext = adminContext(),
): Promise<{product: ProductView; variant: Variant}> {
  const product = await kernel.catalog.createProduct({
    slug: overrides.slug ?? "test-product",
    title: "Test Product",
    description: "A product used by tests",
    categoryIds: [],
    attributes: {test: true},
  }, ctx)
  const variant = await kernel.catalog.createVariant(product.id, {
    sku: overrides.sku ?? "TEST-SKU-1",
    title: "Default",
    price: overrides.price ?? 2000,
    currency: "EUR",
    active: true,
    weightGrams: 250,
  }, ctx)
  const published = await kernel.catalog.publishProduct(product.id, ctx)
  if (kernel.config.capabilities.includes("inventory")) {
    await kernel.inventory.restock({
      variantId: variant.id,
      quantity: overrides.stock ?? 10,
      threshold: 2,
    }, ctx)
  }
  return {product: published, variant}
}

export async function seedCommercialSetup(
  kernel: KitCommerceKernel,
  overrides: {price?: number; stock?: number; taxRate?: number; shippingRate?: number; slug?: string; sku?: string} = {},
  ctx: CommerceContext = adminContext(),
) {
  const catalog = await seedCatalog(kernel, overrides, ctx)
  if (kernel.config.capabilities.includes("taxes")) {
    const rules = await kernel.taxes.listRules({country: "FR"}, ctx)
    if (rules.length === 0) {
      await kernel.taxes.createRule({
        name: "TVA France",
        country: "FR",
        rate: overrides.taxRate ?? 20,
      }, ctx)
    }
  }
  if (kernel.config.capabilities.includes("shipping")) {
    const options = await kernel.shipping.listOptions({}, ctx)
    if (!options.some(option => option.code === "STANDARD")) {
      await kernel.shipping.createOption({
        code: "STANDARD",
        name: "Standard",
        carrier: "fake",
        countries: ["FR"],
        rate: overrides.shippingRate ?? 500,
      }, ctx)
    }
  }
  return catalog
}

export async function seedCartWithItem(
  kernel: KitCommerceKernel,
  variantId: string,
  quantity = 1,
  ctx: CommerceContext = adminContext(),
): Promise<CartView> {
  const cart = await kernel.cart.createCart({currency: "EUR", destination: {country: "FR"}}, ctx)
  return kernel.cart.addLine(cart.id, {variantId, quantity}, ctx)
}

export async function placeOrder(
  kernel: KitCommerceKernel,
  overrides: {price?: number; stock?: number; taxRate?: number; shippingRate?: number; quantity?: number; slug?: string; sku?: string} = {},
  ctx: CommerceContext = adminContext(),
): Promise<{order: OrderView; checkout: CheckoutResult; variant: Variant}> {
  const {variant} = await seedCommercialSetup(kernel, overrides, ctx)
  const cart = await seedCartWithItem(kernel, variant.id, overrides.quantity ?? 1, ctx)
  if (kernel.config.capabilities.includes("shipping")) {
    await kernel.cart.setShippingOption(cart.id, "STANDARD", ctx)
  }
  const checkout = await kernel.checkout.start({
    cartId: cart.id,
    email: "ada@example.test",
    shippingAddress: address,
    shippingOptionCode: kernel.config.capabilities.includes("shipping") ? "STANDARD" : undefined,
  }, ctx)
  const result = await kernel.checkout.confirm(checkout.id, {}, ctx)
  return {order: result.order!, checkout: result, variant}
}

export function clean(): void {
  KitCommerceRuntime.reset()
  setKitCommerceAdapter(null)
}
