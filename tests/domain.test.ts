import "reflect-metadata"
import {afterEach, describe, expect, it} from "bun:test"
import {
  COMMERCE_ERRORS,
  CommerceError,
} from "../source/index.ts"
import {
  adminContext,
  address,
  clean,
  makeKernel,
  placeOrder,
  seedCartWithItem,
  seedCatalog,
  seedCommercialSetup,
  TestClock,
} from "./helpers.ts"

afterEach(() => clean())

describe("catalog", () => {
  it("creates products in draft and requires an active priced variant before publishing", async () => {
    const {kernel} = makeKernel()
    const ctx = adminContext()
    const product = await kernel.catalog.createProduct({slug: "espresso", title: "Espresso"}, ctx)
    expect(product.status).toBe("draft")
    expect(product.variants).toHaveLength(0)
    await expect(kernel.catalog.publishProduct(product.id, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.PRODUCT_NOT_PUBLISHABLE.code,
    })
    const variant = await kernel.catalog.createVariant(product.id, {sku: "ESP-1", price: 1500}, ctx)
    expect(variant.currency).toBe("EUR")
    const published = await kernel.catalog.publishProduct(product.id, ctx)
    expect(published.status).toBe("active")
    await expect(kernel.catalog.createProduct({slug: "espresso", title: "Duplicate"}, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.PRODUCT_CONFLICT.code,
    })
    await expect(kernel.catalog.createVariant(product.id, {sku: "ESP-1", price: 1600}, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.VARIANT_CONFLICT.code,
    })
    await expect(kernel.catalog.createProduct({slug: "Bad Slug", title: "Bad"}, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.VALIDATION_FAILED.code,
    })
    await expect(kernel.catalog.createVariant(product.id, {sku: "DEC", price: 10.5}, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.VALIDATION_FAILED.code,
    })
    await expect(kernel.catalog.getProductBySlug("espresso", ctx)).resolves.toMatchObject({id: product.id})
    await expect(kernel.catalog.getProductBySlug("missing", ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.PRODUCT_NOT_FOUND.code,
    })
  })

  it("manages categories, rejects cycles, and searches locally", async () => {
    const {kernel} = makeKernel({capabilities: ["catalog"]})
    const ctx = adminContext()
    const parent = await kernel.catalog.createCategory({name: "Drinks", slug: "drinks"}, ctx)
    const child = await kernel.catalog.createCategory({name: "Coffee", slug: "coffee", parentId: parent.id}, ctx)
    await expect(kernel.catalog.updateCategory(parent.id, {parentId: child.id}, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.CATEGORY_CYCLE.code,
    })
    expect((await kernel.catalog.listCategories({parentId: parent.id}, ctx)).map(c => c.id)).toEqual([child.id])
    const product = await kernel.catalog.createProduct({
      slug: "latte",
      title: "Latte",
      categoryIds: [child.id],
    }, ctx)
    expect((await kernel.catalog.listProducts({categoryId: child.id}, ctx)).map(p => p.id)).toEqual([product.id])
    expect((await kernel.catalog.listProducts({search: "lat"}, ctx)).map(p => p.id)).toEqual([product.id])
    await expect(kernel.catalog.createCategory({name: "Bad", slug: "bad slug"}, ctx)).rejects.toBeInstanceOf(CommerceError)
  })
})

describe("inventory", () => {
  it("restocks, reserves atomically, releases and confirms stock", async () => {
    const {kernel} = makeKernel()
    const ctx = adminContext()
    const {variant} = await seedCatalog(kernel, {stock: 5}, ctx)
    expect((await kernel.inventory.getItem(variant.id, undefined, ctx))?.available).toBe(5)

    const reservation = await kernel.inventory.reserve({variantId: variant.id, quantity: 3}, ctx)
    expect((await kernel.inventory.getItem(variant.id, undefined, ctx))?.available).toBe(2)
    await expect(kernel.inventory.reserve({variantId: variant.id, quantity: 3}, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.INSUFFICIENT_STOCK.code,
    })
    const released = await kernel.inventory.release(reservation.id, ctx)
    expect(released.status).toBe("released")
    expect((await kernel.inventory.getItem(variant.id, undefined, ctx))?.available).toBe(5)

    const second = await kernel.inventory.reserve({variantId: variant.id, quantity: 4}, ctx)
    const confirmed = await kernel.inventory.confirm(second.id, ctx)
    expect(confirmed.status).toBe("confirmed")
    const item = await kernel.inventory.getItem(variant.id, undefined, ctx)
    expect(item?.onHand).toBe(1)
    expect(item?.reserved).toBe(0)
    expect(item?.available).toBe(1)
    expect((await kernel.inventory.lowStock(ctx)).map(entry => entry.variantId)).toContain(variant.id)
    await expect(kernel.inventory.confirm(second.id, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.RESERVATION_NOT_ACTIVE.code,
    })
  })

  it("expires due reservations and releases stock", async () => {
    const clock = new TestClock()
    const {kernel} = makeKernel({}, {clock})
    const ctx = adminContext()
    const {variant} = await seedCatalog(kernel, {stock: 2}, ctx)
    await kernel.inventory.reserve({variantId: variant.id, quantity: 2, ttlSeconds: 60}, ctx)
    expect(await kernel.inventory.expireReservations(ctx)).toBe(0)
    clock.advance(61_000)
    expect(await kernel.inventory.expireReservations(ctx)).toBe(1)
    expect((await kernel.inventory.getItem(variant.id, undefined, ctx))?.available).toBe(2)
  })
})

describe("taxes, shipping and promotions", () => {
  it("computes destination taxes deterministically and refuses unknown rates", async () => {
    const {kernel} = makeKernel()
    const ctx = adminContext()
    const {variant} = await seedCatalog(kernel, {price: 1999}, ctx)
    await expect(kernel.taxes.quote({
      destination: {country: "FR"},
      lines: [{variantId: variant.id, quantity: 1}],
    }, ctx)).rejects.toMatchObject({code: COMMERCE_ERRORS.TAX_RATE_MISSING.code})

    await kernel.taxes.createRule({name: "TVA 20", country: "FR", rate: 20}, ctx)
    await kernel.taxes.createRule({name: "Exempt DE", country: "DE", rate: 19, exempt: true}, ctx)
    const quote = await kernel.taxes.quote({
      destination: {country: "FR"},
      lines: [{variantId: variant.id, quantity: 2}],
    }, ctx)
    expect(quote.totalGross).toBe(3998)
    expect(quote.totalTax).toBe(800)
    expect(quote.currency).toBe("EUR")

    const exempt = await kernel.taxes.quote({
      destination: {country: "DE"},
      lines: [{variantId: variant.id, quantity: 1}],
    }, ctx)
    expect(exempt.totalTax).toBe(0)
    expect(exempt.lines[0].exempt).toBe(true)
  })

  it("handles tax-inclusive pricing", async () => {
    const {kernel} = makeKernel({taxes: {taxIncluded: true}})
    const ctx = adminContext()
    const {variant} = await seedCatalog(kernel, {price: 1200}, ctx)
    await kernel.taxes.createRule({name: "TVA 20", country: "FR", rate: 20}, ctx)
    const quote = await kernel.taxes.quote({
      destination: {country: "FR"},
      lines: [{variantId: variant.id, quantity: 1}],
    }, ctx)
    expect(quote.lines[0].taxAmount).toBe(200)
    expect(quote.lines[0].netAmount).toBe(1000)
    expect(quote.taxIncluded).toBe(true)
  })

  it("quotes shipping options by country, weight and free threshold", async () => {
    const {kernel} = makeKernel()
    const ctx = adminContext()
    await kernel.shipping.createOption({
      code: "STANDARD",
      name: "Standard",
      countries: ["FR"],
      rate: 500,
      freeAboveSubtotal: 5000,
      maxWeightGrams: 1000,
    }, ctx)
    await kernel.shipping.createOption({
      code: "WORLD",
      name: "World",
      countries: ["*"],
      rate: 1500,
      minWeightGrams: 501,
    }, ctx)
    const fr = await kernel.shipping.quote({country: "FR", weightGrams: 500, subtotal: 1000}, ctx)
    expect(fr.map(option => option.code)).toEqual(["STANDARD"])
    const free = await kernel.shipping.quote({country: "FR", weightGrams: 500, subtotal: 6000}, ctx)
    expect(free[0].rate).toBe(0)
    const world = await kernel.shipping.quote({country: "US", weightGrams: 600}, ctx)
    expect(world.map(option => option.code)).toEqual(["WORLD"])
    await expect(kernel.shipping.quote({country: "US", weightGrams: 100}, ctx)).resolves.toEqual([])
    await expect(kernel.shipping.quote({code: "STANDARD", country: "US"}, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.SHIPPING_OPTION_NOT_FOUND.code,
    })
  })

  it("applies percentage, fixed and free-shipping promotions with limits and compatibility", async () => {
    const {kernel} = makeKernel()
    const ctx = adminContext()
    const {variant} = await seedCommercialSetup(kernel, {price: 4000}, ctx)
    await kernel.promotions.createPromotion({
      code: "SAVE10", kind: "percentage", percent: 10, maxDiscount: 300,
    }, ctx)
    await kernel.promotions.createPromotion({
      code: "FLAT", kind: "fixed", amount: 500, stackable: false,
    }, ctx)
    await kernel.promotions.createPromotion({
      code: "SHIP", kind: "free_shipping", stackable: true,
    }, ctx)
    await kernel.promotions.createPromotion({
      code: "USED", kind: "percentage", percent: 5, usageLimit: 1,
    }, ctx)

    const cart = await seedCartWithItem(kernel, variant.id, 1, ctx)
    await kernel.cart.setShippingOption(cart.id, "STANDARD", ctx)
    let updated = await kernel.cart.applyPromotion(cart.id, "SAVE10", ctx)
    expect(updated.totals.discount).toBe(300)
    updated = await kernel.cart.applyPromotion(cart.id, "SHIP", ctx)
    expect(updated.totals.shipping).toBe(0)
    expect(updated.totals.discount).toBe(300)
    await expect(kernel.cart.applyPromotion(cart.id, "FLAT", ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.PROMOTION_INCOMPATIBLE.code,
    })
    updated = await kernel.cart.removePromotion(cart.id, "SHIP", ctx)
    expect(updated.totals.shipping).toBe(500)
    updated = await kernel.cart.applyPromotion(cart.id, "USED", ctx)
    expect(updated.totals.discount).toBe(485)
    await expect(kernel.cart.applyPromotion(cart.id, "UNKNOWN", ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.PROMOTION_NOT_FOUND.code,
    })
  })
})

describe("cart and checkout", () => {
  it("recalculates prices server-side and merges carts", async () => {
    const {kernel, clock} = makeKernel()
    const ctx = adminContext()
    const {variant, product} = await seedCommercialSetup(kernel, {stock: 10}, ctx)
    const cartA = await kernel.cart.createCart({customerId: "cust-1", currency: "EUR"}, ctx)
    const cartB = await kernel.cart.createCart({customerId: "cust-1", currency: "EUR"}, ctx)
    await kernel.cart.addLine(cartA.id, {variantId: variant.id, quantity: 2}, ctx)
    await kernel.cart.addLine(cartB.id, {variantId: variant.id, quantity: 1}, ctx)
    const merged = await kernel.cart.mergeCarts(cartA.id, cartB.id, ctx)
    expect(merged.lines).toHaveLength(1)
    expect(merged.lines[0].quantity).toBe(3)
    expect(merged.totals.subtotal).toBe(6000)
    await expect(kernel.cart.getCart(cartB.id, ctx)).resolves.toMatchObject({status: "abandoned"})

    const line = merged.lines[0]
    const updated = await kernel.cart.updateLine(cartA.id, line.id, {quantity: 1}, ctx)
    expect(updated.lines[0].quantity).toBe(1)
    await expect(kernel.cart.addLine(cartA.id, {variantId: variant.id, quantity: 1000}, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.VALIDATION_FAILED.code,
    })
    await expect(kernel.cart.addLine(cartA.id, {variantId: variant.id, quantity: 20}, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.INSUFFICIENT_STOCK.code,
    })

    await kernel.catalog.updateProduct(product.id, {status: "archived"}, ctx)
    await expect(kernel.cart.getCart(cartA.id, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.VARIANT_UNAVAILABLE.code,
    })
    void clock
  })

  it("completes checkout idempotently and reserves/decrements stock", async () => {
    const {kernel} = makeKernel()
    const ctx = adminContext()
    const {order, checkout, variant} = await placeOrder(kernel, {price: 2000, stock: 5}, ctx)
    expect(order.status).toBe("confirmed")
    expect(order.paymentStatus).toBe("paid")
    expect(order.total).toBe(2000 + 400 + 500)
    expect(order.lines).toHaveLength(1)
    expect(checkout.replayed).toBe(false)
    const item = await kernel.inventory.getItem(variant.id, undefined, ctx)
    expect(item?.onHand).toBe(4)
    expect(item?.reserved).toBe(0)

    const replay = await kernel.checkout.confirm(checkout.checkout.id, {}, ctx)
    expect(replay.replayed).toBe(true)
    expect(replay.order?.id).toBe(order.id)
    expect(await kernel.adapter.orders.count()).toBe(1)
    expect(await kernel.adapter.reservations.findMany({status: "confirmed"})).toHaveLength(1)
  })

  it("rejects checkout when price changed and releases reservations", async () => {
    const {kernel} = makeKernel()
    const ctx = adminContext()
    const {variant} = await seedCommercialSetup(kernel, {price: 2000, stock: 5}, ctx)
    const cart = await seedCartWithItem(kernel, variant.id, 1, ctx)
    await kernel.cart.setShippingOption(cart.id, "STANDARD", ctx)
    const checkout = await kernel.checkout.start({
      cartId: cart.id,
      email: "ada@example.test",
      shippingAddress: address,
      idempotencyKey: "idem-1",
    }, ctx)
    await kernel.catalog.updateVariant(variant.id, {price: 2500}, ctx)
    await expect(kernel.checkout.confirm(checkout.id, {}, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.PRICE_CHANGED.code,
    })
    expect((await kernel.checkout.getCheckout(checkout.id, ctx)).status).toBe("failed")
    expect((await kernel.inventory.getItem(variant.id, undefined, ctx))?.available).toBe(5)
  })

  it("refuses failed payments without debiting stock", async () => {
    const {kernel} = makeKernel()
    const ctx = adminContext()
    const {variant} = await seedCommercialSetup(kernel, {price: 1000, stock: 3}, ctx)
    const cart = await seedCartWithItem(kernel, variant.id, 1, ctx)
    await kernel.cart.setShippingOption(cart.id, "STANDARD", ctx)
    const checkout = await kernel.checkout.start({
      cartId: cart.id,
      email: "ada@example.test",
      shippingAddress: address,
    }, ctx)
    await expect(kernel.checkout.confirm(checkout.id, {payment: {outcome: "fail"}}, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.PAYMENT_FAILED.code,
    })
    expect((await kernel.inventory.getItem(variant.id, undefined, ctx))?.available).toBe(3)
    expect(await kernel.adapter.orders.count()).toBe(0)
  })

  it("requires shipping, handles cancellation and expires stale checkouts", async () => {
    const clock = new TestClock()
    const {kernel} = makeKernel({checkout: {ttlSeconds: 60}}, {clock})
    const ctx = adminContext()
    const {variant} = await seedCommercialSetup(kernel, {stock: 2}, ctx)
    const cart = await seedCartWithItem(kernel, variant.id, 1, ctx)
    await expect(kernel.checkout.start({
      cartId: cart.id, email: "ada@example.test", shippingAddress: address,
    }, ctx)).rejects.toMatchObject({code: COMMERCE_ERRORS.CHECKOUT_SHIPPING_REQUIRED.code})
    await kernel.cart.setShippingOption(cart.id, "STANDARD", ctx)
    const checkout = await kernel.checkout.start({
      cartId: cart.id, email: "ada@example.test", shippingAddress: address,
      idempotencyKey: "key-1",
    }, ctx)
    const replay = await kernel.checkout.start({
      cartId: cart.id, email: "ada@example.test", shippingAddress: address,
      idempotencyKey: "key-1",
    }, ctx)
    expect(replay.id).toBe(checkout.id)
    await expect(kernel.checkout.start({
      cartId: cart.id, email: "other@example.test", shippingAddress: address,
      idempotencyKey: "key-1",
    }, ctx)).rejects.toMatchObject({code: COMMERCE_ERRORS.IDEMPOTENCY_CONFLICT.code})
    clock.advance(61_000)
    expect(await kernel.checkout.expireCheckouts(ctx)).toBe(1)
    await expect(kernel.checkout.confirm(checkout.id, {}, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.CHECKOUT_EXPIRED.code,
    })
    expect((await kernel.inventory.getItem(variant.id, undefined, ctx))?.available).toBe(2)
  })
})

describe("orders, shipping and returns", () => {
  it("tracks order status, ships, delivers and cancels with refund", async () => {
    const {kernel} = makeKernel()
    const ctx = adminContext()
    const {order} = await placeOrder(kernel, {price: 1500, stock: 5}, ctx)
    const shipment = await kernel.shipping.createShipment(order.id, {
      carrier: "colissimo",
      parcels: [{weightGrams: 500}],
    }, ctx)
    expect(shipment.status).toBe("label_created")
    expect((await kernel.orders.getOrder(order.id, ctx)).status).toBe("processing")
    await kernel.shipping.updateStatus(shipment.id, {status: "shipped", location: "Paris"}, ctx)
    expect((await kernel.orders.getOrder(order.id, ctx)).status).toBe("shipped")
    await kernel.shipping.updateStatus(shipment.id, {status: "delivered"}, ctx)
    const delivered = await kernel.orders.getOrder(order.id, ctx)
    expect(delivered.status).toBe("delivered")
    expect(delivered.deliveredAt).toBeTruthy()
    const tracked = await kernel.shipping.track({trackingNumber: shipment.trackingNumber}, ctx)
    expect(tracked.events.length).toBeGreaterThanOrEqual(3)
    await expect(kernel.shipping.updateStatus(shipment.id, {status: "shipped"}, ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.SHIPMENT_INVALID_TRANSITION.code,
    })
    await expect(kernel.orders.cancelOrder(order.id, "too late", ctx)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.ORDER_NOT_CANCELLABLE.code,
    })

    const second = await placeOrder(kernel, {price: 1000, stock: 2, slug: "second", sku: "SKU-2"}, ctx)
    const cancelled = await kernel.orders.cancelOrder(second.order.id, "customer request", ctx)
    expect(cancelled.status).toBe("cancelled")
    expect(cancelled.paymentStatus).toBe("refunded")
    expect((await kernel.inventory.getItem(second.variant.id, undefined, ctx))?.onHand).toBe(2)
  })

  it("processes return request, approval, receipt, refund and restock", async () => {
    const {kernel} = makeKernel()
    const ctx = adminContext()
    const {order, variant} = await placeOrder(kernel, {price: 1200, stock: 3}, ctx)
    const shipment = await kernel.shipping.createShipment(order.id, {}, ctx)
    await kernel.shipping.updateStatus(shipment.id, {status: "shipped"}, ctx)
    await kernel.shipping.updateStatus(shipment.id, {status: "delivered"}, ctx)
    const delivered = await kernel.orders.getOrder(order.id, ctx)
    expect(delivered.status).toBe("delivered")
    const line = delivered.lines[0]
    const returnRecord = await kernel.returns.requestReturn(order.id, {
      reason: "wrong size",
      items: [{orderLineId: line.id, quantity: 1, condition: "good"}],
    }, ctx)
    expect(returnRecord.status).toBe("requested")
    await kernel.returns.approve(returnRecord.id, {note: "ok"}, ctx)
    const received = await kernel.returns.receive(returnRecord.id, {}, ctx)
    expect(received.status).toBe("refunded")
    expect(received.refundAmount).toBe(line.total)
    expect(received.creditNoteId).toBeTruthy()
    expect(received.items[0].restocked).toBe(true)
    expect((await kernel.inventory.getItem(variant.id, undefined, ctx))?.onHand).toBe(3)
    const refreshed = await kernel.orders.getOrder(order.id, ctx)
    expect(refreshed.paymentStatus).toBe("partially_refunded")
    expect(refreshed.refundedAmount).toBe(line.total)
  })

  it("escalates or refuses returns outside the window and rejects ineligible orders", async () => {
    const clock = new TestClock()
    const {kernel} = makeKernel({returns: {windowDays: 1, outOfWindowPolicy: "refuse"}}, {clock})
    const ctx = adminContext()
    const {order} = await placeOrder(kernel, {price: 1000, stock: 1}, ctx)
    await expect(kernel.returns.requestReturn(order.id, {
      reason: "early", items: [{orderLineId: (await kernel.orders.getOrder(order.id, ctx)).lines[0].id, quantity: 1}],
    }, ctx)).rejects.toMatchObject({code: COMMERCE_ERRORS.RETURN_NOT_ELIGIBLE.code})

    const shipment = await kernel.shipping.createShipment(order.id, {}, ctx)
    await kernel.shipping.updateStatus(shipment.id, {status: "shipped"}, ctx)
    await kernel.shipping.updateStatus(shipment.id, {status: "delivered"}, ctx)
    clock.advanceDays(2)
    const line = (await kernel.orders.getOrder(order.id, ctx)).lines[0]
    await expect(kernel.returns.requestReturn(order.id, {
      reason: "late", items: [{orderLineId: line.id, quantity: 1}],
    }, ctx)).rejects.toMatchObject({code: COMMERCE_ERRORS.RETURN_WINDOW_EXPIRED.code})

    const escalatedKernel = makeKernel({returns: {windowDays: 1, outOfWindowPolicy: "escalate"}}, {clock})
    const {order: order2} = await placeOrder(escalatedKernel.kernel, {price: 1000, stock: 1, slug: "esc", sku: "ESC"}, ctx)
    const shipment2 = await escalatedKernel.kernel.shipping.createShipment(order2.id, {}, ctx)
    await escalatedKernel.kernel.shipping.updateStatus(shipment2.id, {status: "shipped"}, ctx)
    await escalatedKernel.kernel.shipping.updateStatus(shipment2.id, {status: "delivered"}, ctx)
    clock.advanceDays(2)
    const line2 = (await escalatedKernel.kernel.orders.getOrder(order2.id, ctx)).lines[0]
    const escalated = await escalatedKernel.kernel.returns.requestReturn(order2.id, {
      reason: "late", items: [{orderLineId: line2.id, quantity: 1}],
    }, ctx)
    expect(escalated.escalated).toBe(true)
  })
})
