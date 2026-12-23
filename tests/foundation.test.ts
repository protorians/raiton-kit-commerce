import "reflect-metadata"
import {afterEach, describe, expect, it} from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  CAPABILITIES,
  COMMERCE_EVENTS,
  COMMERCE_ERRORS,
  CONFIG_FILE,
  CONFIG_VERSION,
  CommerceError,
  DEFAULT_COMMERCE_CONFIG,
  KitCommerceRuntime,
  MemoryKitCommerceAdapter,
  commerceErrorFor,
  createKitCommerceKernel,
  isCommerceError,
  kitCommerceHealth,
  loadCommerceConfig,
  normalizeCapability,
  resolveCapabilities,
  resolveCommerceConfig,
  validateCommerceSecrets,
  validateKitCommerceAdapter,
  writeCommerceConfig,
} from "../source/index.ts"
import {clean, makeKernel, seedCatalog, TestClock} from "./helpers.ts"

const directories: string[] = []
function tempDir(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-commerce-"))
  directories.push(directory)
  return directory
}

function expectCommerceError(fn: () => unknown, code: string): CommerceError {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(CommerceError)
    expect((error as CommerceError).code).toBe(code)
    return error as CommerceError
  }
  throw new Error(`Expected ${code}`)
}

afterEach(() => {
  clean()
  for (const directory of directories.splice(0)) fs.rmSync(directory, {recursive: true, force: true})
})

describe("configuration and capabilities", () => {
  it("resolves safe defaults", () => {
    const resolved = resolveCommerceConfig({})
    expect(resolved.capabilities).toEqual([...CAPABILITIES])
    expect(resolved.multiTenant).toBe(false)
    expect(resolved.currency).toBe("EUR")
    expect(resolved.defaultRegion).toBe("FR")
    expect(resolved.cart.maxLines).toBe(100)
    expect(resolved.inventory.reservationTtlSeconds).toBe(900)
    expect(resolved.returns.windowDays).toBe(30)
    expect(resolved.taxes.allowFallback).toBe(false)
    expect(resolved.payments.provider).toBe("fake")
    expect(resolved.persistence.tablePrefix).toBe("commerce_")
    expect(resolved.secrets.signingKeyEnv).toBe("COMMERCE_SIGNING_KEY")
    expect(resolved.observability.metrics).toBe(false)
    expect(DEFAULT_COMMERCE_CONFIG.quotas.maxProducts).toBe(10000)
  })

  it("normalizes canonical names, codes and aliases", () => {
    expect(normalizeCapability("002")).toBe("catalog")
    expect(normalizeCapability("2")).toBe("catalog")
    expect(normalizeCapability("panier")).toBe("cart")
    expect(normalizeCapability("promo")).toBe("promotions")
    expect(resolveCapabilities(["catalog"])).toEqual(["foundation", "catalog"])
    expect(resolveCapabilities("foundation,catalog,cart")).toEqual(["foundation", "catalog", "cart"])
    expect(resolveCapabilities(["001", "002", "006", "inventaire"])).toEqual(["foundation", "catalog", "inventory"])
  })

  it("refuses unknown capabilities and missing dependencies fail-closed", () => {
    expectCommerceError(() => resolveCapabilities(["unknown"]), COMMERCE_ERRORS.CAPABILITY_UNKNOWN.code)
    expectCommerceError(() => resolveCapabilities(["cart"]), COMMERCE_ERRORS.CAPABILITY_DEPENDENCY.code)
    expectCommerceError(() => resolveCapabilities(["checkout"]), COMMERCE_ERRORS.CAPABILITY_DEPENDENCY.code)
    expectCommerceError(() => resolveCapabilities(["orders"]), COMMERCE_ERRORS.CAPABILITY_DEPENDENCY.code)
    expectCommerceError(() => resolveCapabilities(["returns"]), COMMERCE_ERRORS.CAPABILITY_DEPENDENCY.code)
    expectCommerceError(() => resolveCapabilities(["taxes"]), COMMERCE_ERRORS.CAPABILITY_DEPENDENCY.code)
    expect(resolveCapabilities(["catalog", "inventory"])).toEqual(["foundation", "catalog", "inventory"])
  })

  it("validates invalid configuration values with actionable fields", () => {
    const error = expectCommerceError(() => resolveCommerceConfig({
      currency: "eur",
      defaultRegion: "France",
      cart: {maxLines: 0, maxQuantityPerLine: -1},
      inventory: {reservationTtlSeconds: 0},
      checkout: {ttlSeconds: 0},
      returns: {windowDays: 0, outOfWindowPolicy: "nope" as any},
      taxes: {allowFallback: true, fallbackRate: null},
      persistence: {dialect: "oracle" as any, strategy: "nope" as any},
      quotas: {maxProducts: 0},
      observability: {logLevel: "verbose" as any},
    }), COMMERCE_ERRORS.CONFIG_INVALID.code)
    expect(error.status).toBe(500)
    expect(error.details).toBeTruthy()
  })

  it("validates secrets independently and fails closed when missing", () => {
    const resolved = resolveCommerceConfig({})
    const error = expectCommerceError(() => validateCommerceSecrets(resolved, {}), COMMERCE_ERRORS.SECRET_MISSING.code)
    expect(error.details?.missing).toEqual(["COMMERCE_SIGNING_KEY", "COMMERCE_ENCRYPTION_KEY"])
    expect(() => validateCommerceSecrets(resolved, {
      COMMERCE_SIGNING_KEY: "a",
      COMMERCE_ENCRYPTION_KEY: "b",
    })).not.toThrow()
    expectCommerceError(
      () => createKitCommerceKernel({capabilities: ["foundation"]}, {
        adapter: new MemoryKitCommerceAdapter(),
        env: {},
      }),
      COMMERCE_ERRORS.SECRET_MISSING.code,
    )
  })

  it("loads and writes the versioned configuration file", async () => {
    const directory = tempDir()
    expect(await loadCommerceConfig(directory)).toBeNull()
    const config = resolveCommerceConfig({capabilities: ["catalog", "inventory"], multiTenant: true})
    const file = writeCommerceConfig(directory, config as any)
    expect(file).toBe(path.join(directory, CONFIG_FILE))
    const raw = JSON.parse(fs.readFileSync(file, "utf-8"))
    expect(raw.configVersion).toBe(CONFIG_VERSION)
    expect(raw.capabilities).toEqual(["foundation", "catalog", "inventory"])
    const loaded = await loadCommerceConfig(directory)
    expect(loaded?.multiTenant).toBe(true)
    expectCommerceError(() => writeCommerceConfig(directory, config as any), COMMERCE_ERRORS.IDEMPOTENCY_CONFLICT.code)
    expect(() => writeCommerceConfig(directory, config as any, true)).not.toThrow()

    fs.writeFileSync(file, JSON.stringify({configVersion: 99, capabilities: ["catalog"]}))
    await expect(loadCommerceConfig(directory)).rejects.toMatchObject({code: COMMERCE_ERRORS.CONTRACT_INCOMPATIBLE.code})
    fs.writeFileSync(file, "{ invalid json")
    await expect(loadCommerceConfig(directory)).rejects.toMatchObject({code: COMMERCE_ERRORS.CONFIG_INVALID.code})
  })

  it("rejects incomplete adapters before the first request", () => {
    const adapter = new MemoryKitCommerceAdapter()
    const incomplete = {
      ...adapter,
      capabilities: ["foundation", "catalog"] as any,
    }
    const partial = new Proxy(adapter as any, {
      get(target, key) {
        if (key === "products") return undefined
        return target[key]
      },
    })
    expect(() => validateKitCommerceAdapter(partial)).toThrow(CommerceError)
    expect(() => validateKitCommerceAdapter(adapter)).not.toThrow()
    expectCommerceError(
      () => createKitCommerceKernel({capabilities: ["foundation", "catalog", "cart"]}, {
        adapter: incomplete as any,
        validateSecrets: false,
      }),
      COMMERCE_ERRORS.ADAPTER_INCOMPLETE.code,
    )
  })

  it("disables capabilities without mounting behavior", async () => {
    const {kernel} = makeKernel({capabilities: ["catalog"]})
    expect(kernel.config.capabilities).toEqual(["foundation", "catalog"])
    await expect(kernel.cart.createCart({}, {})).rejects.toMatchObject({
      code: COMMERCE_ERRORS.CAPABILITY_DISABLED.code,
    })
    const catalog = await seedCatalog(kernel)
    expect(catalog.product.status).toBe("active")
  })

  it("exposes error catalogue metadata and events", () => {
    expect(COMMERCE_EVENTS.CheckoutCompleted.name).toBe("commerce.checkout.completed")
    expect(COMMERCE_EVENTS.ReturnRefunded.name).toBe("commerce.return.refunded")
    expect(commerceErrorFor("COMMERCE_NOT_FOUND").code).toBe("COMMERCE_NOT_IMPLEMENTED")
    const error = new CommerceError(COMMERCE_ERRORS.PRODUCT_NOT_FOUND, {productId: "x"})
    expect(error.status).toBe(404)
    expect(error.docsUrl).toContain("docs/errors.md#commerce_product_not_found")
    expect(isCommerceError(error)).toBe(true)
    expect(error.toJSON()).toMatchObject({error: true, code: COMMERCE_ERRORS.PRODUCT_NOT_FOUND.code, status: 404})
  })

  it("enforces tenant isolation in multi-tenant mode", async () => {
    const {kernel} = makeKernel({capabilities: ["catalog", "inventory", "cart"], multiTenant: true})
    const tenantA = {tenantId: "tenant-a", actorId: "a"}
    const tenantB = {tenantId: "tenant-b", actorId: "b"}
    await expect(kernel.catalog.listProducts({}, {})).rejects.toMatchObject({
      code: COMMERCE_ERRORS.TENANT_REQUIRED.code,
    })
    const {product} = await seedCatalog(kernel, {slug: "isolated"}, tenantA)
    expect(await kernel.catalog.listProducts({}, tenantB)).toHaveLength(0)
    await expect(kernel.catalog.getProduct(product.id, tenantB)).rejects.toMatchObject({
      code: COMMERCE_ERRORS.PRODUCT_NOT_FOUND.code,
    })
  })

  it("rejects card data anywhere in payloads", async () => {
    const {kernel} = makeKernel({capabilities: ["catalog"]})
    await expect(kernel.catalog.createProduct({
      slug: "pci",
      title: "PCI",
      metadata: {card: {number: "4111111111111111", cvv: "123"}},
    } as any, {})).rejects.toMatchObject({code: COMMERCE_ERRORS.PCI_VIOLATION.code})
  })
})

describe("kernel lifecycle and health", () => {
  it("emits events, writes audits and runs optional hooks", async () => {
    const notifications: any[] = []
    const evidence: any[] = []
    const signed: any[] = []
    const {kernel} = makeKernel({}, {
      hooks: {
        notify: {send: message => { notifications.push(message) }},
        compliance: {evidence: entry => { evidence.push(entry) }},
        vault: {sign: value => { signed.push(value); return "sig-1" }},
        search: {index: () => { throw new Error("search down") }},
      },
    })
    const events: any[] = []
    kernel.events.on("*", (name, payload) => { events.push({name, payload}) })
    const {product} = await seedCatalog(kernel)
    expect(events.some(event => event.name === "commerce.product.published")).toBe(true)
    expect(events.some(event => event.name === "commerce.audit.recorded")).toBe(true)
    const audits = await kernel.adapter.audits.findMany()
    expect(audits.length).toBeGreaterThan(0)
    expect(audits.some(audit => audit.signature === "sig-1")).toBe(true)
    expect(evidence.length).toBeGreaterThan(0)
    expect(signed.length).toBeGreaterThan(0)
    expect(product.id).toBeTruthy()
  })

  it("reports healthy status and metrics only when enabled", async () => {
    const {kernel} = makeKernel({observability: {metrics: true}})
    await seedCatalog(kernel)
    await kernel.track("catalog.test", async () => "ok")
    await expect(kernel.track("catalog.fail", async () => { throw new Error("boom") })).rejects.toThrow("boom")
    const metrics = kernel.metrics()
    expect(metrics.enabled).toBe(true)
    expect(metrics.counters["catalog.test"]).toEqual({success: 1, error: 0})
    expect(metrics.counters["catalog.fail"]).toEqual({success: 0, error: 1})
    const health = await kernel.health()
    expect(health.adapter).toBe("memory")
    expect(health.capabilities).toEqual([...CAPABILITIES])
    expect(health.checks.find(check => check.name === "catalog")?.status).toBe("pass")
    expect((await kitCommerceHealth(kernel)).adapterVersion).toBe("0.1.0-beta.2")
  })

  it("provides a deterministic clock and runtime require", () => {
    const clock = new TestClock()
    const {kernel} = makeKernel({}, {clock})
    expect(kernel.now()).toBe(clock.current)
    const iso = kernel.iso()
    expect(iso).toBe("2026-01-01T00:00:00.000Z")
    KitCommerceRuntime.reset()
    expect(() => KitCommerceRuntime.require()).toThrow(CommerceError)
  })
})
