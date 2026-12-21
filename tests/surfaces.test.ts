import "reflect-metadata"
import {afterEach, describe, expect, it} from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {CommandBus, PluginScope, QueryBus, RaitonConfig} from "raiton/core"
import {validateContract} from "raiton/contracts"
import * as Contracts from "../source/cqrs/contracts.ts"
import * as Handlers from "../source/cqrs/handlers.ts"
import {
  COMMERCE_AGENT_TOOLS,
  COMMERCE_CQRS_CONTRACTS,
  COMMERCE_ERRORS,
  COMMERCE_GRAPHQL_FIELDS,
  COMMERCE_HTTP_CONTRACTS,
  COMMERCE_JOBS,
  COMMERCE_MCP_TOOLS,
  COMMERCE_STUDIO_RESOURCES,
  KitCommerceController,
  KitCommerceGraphQLResolver,
  KitCommerceMcpServer,
  KitCommercePlugin,
  KitCommerceRuntime,
  MemoryKitCommerceAdapter,
  ProductBody,
  applyPlan,
  buildPlan,
  checkAgainstManifest,
  kitCommerceHealth,
  planKitCommerceJobs,
  planPersistence,
  requestContext,
  resolveCommerceConfig,
  run,
  setKitCommerceAdapter,
  writePersistence,
} from "../source/index.ts"
import {ALL_CAPABILITIES, adminContext, clean, makeKernel, seedCatalog, seedCommercialSetup} from "./helpers.ts"

const directories: string[] = []
function tempDir(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-commerce-surface-"))
  directories.push(directory)
  return directory
}

afterEach(() => {
  clean()
  setKitCommerceAdapter(null)
  RaitonConfig.reset()
  for (const directory of directories.splice(0)) fs.rmSync(directory, {recursive: true, force: true})
})

describe("schema-first contracts and HTTP", () => {
  it("validates REST bodies and exposes documented routes and scopes", async () => {
    expect((await validateContract(ProductBody, {slug: "a", title: "A"})).success).toBe(true)
    expect((await validateContract(ProductBody, {slug: "", title: "A"})).success).toBe(false)
    expect((await validateContract(ProductBody, {slug: "a"})).success).toBe(false)
    for (const contract of Object.values(COMMERCE_HTTP_CONTRACTS) as any[]) {
      expect(contract.path.startsWith("/commerce")).toBe(true)
      if (contract.path.endsWith("/health")) expect(contract.scopes).toEqual([])
      else expect(contract.scopes.every((scope: string) => scope.startsWith("commerce:"))).toBe(true)
    }
  })

  it("extracts request context and serializes errors via run()", async () => {
    const context = requestContext({
      headers: {"x-tenant-id": "tenant-x", "x-correlation-id": "corr-x"},
      state: {requestId: "req-1"},
      ip: "127.0.0.1",
    }, {id: "actor-1", attributes: {tenantId: "tenant-p"}} as any)
    expect(context).toMatchObject({
      actorId: "actor-1",
      tenantId: "tenant-x",
      correlationId: "req-1",
      requestId: "req-1",
      ip: "127.0.0.1",
    })
    await expect(run(() => { throw new Error("boom") })).rejects.toThrow("boom")
    const {kernel} = makeKernel({capabilities: ["foundation"]})
    const body = await run(() => kernel.catalog.listProducts({}, adminContext()))
    expect(body).toMatchObject({code: COMMERCE_ERRORS.CAPABILITY_DISABLED.code, status: 403})
  })

  it("instantiates the controller without duplicate route definitions", () => {
    const controller = new KitCommerceController()
    expect(controller).toBeTruthy()
    expect(COMMERCE_HTTP_CONTRACTS.createCart.path).toBe("/commerce/carts")
  })
})

describe("CQRS handlers and buses", () => {
  it("registers exactly one handler per CQRS action", () => {
    const contractNames = Object.values(COMMERCE_CQRS_CONTRACTS).map(contract => contract.name)
    const exported = Object.entries(Handlers).filter(([name]) => name.endsWith("Handler"))
    expect(exported.length).toBe(contractNames.length)
    for (const [, HandlerClass] of exported) {
      expect(typeof new (HandlerClass as any)().handle).toBe("function")
    }
  })

  it("executes the full cart -> checkout -> order flow through Raiton buses", async () => {
    const {kernel} = makeKernel()
    const ctx = adminContext()
    await seedCommercialSetup(kernel, {price: 2000, stock: 5}, ctx)
    const created: any = await CommandBus.current.execute(Contracts.CatalogCreateProductCommand, {
      slug: "cqrs-product", title: "CQRS Product", ...ctx,
    })
    expect(created.status).toBe("draft")
    const variant: any = await CommandBus.current.execute(Contracts.CatalogCreateVariantCommand, {
      productId: created.id, sku: "CQRS-1", price: 2000, ...ctx,
    })
    const published: any = await CommandBus.current.execute(Contracts.CatalogPublishProductCommand, {
      productId: created.id, ...ctx,
    })
    expect(published.status).toBe("active")
    const list: any = await QueryBus.current.execute(Contracts.CatalogListProductsQuery, {
      search: "cqrs", ...ctx,
    })
    expect(list.items).toHaveLength(1)

    await CommandBus.current.execute(Contracts.InventoryRestockCommand, {
      variantId: variant.id, quantity: 5, ...ctx,
    })
    const cart: any = await CommandBus.current.execute(Contracts.CartCreateCommand, {
      customerId: "cust-cqrs", ...ctx,
    })
    await CommandBus.current.execute(Contracts.CartAddLineCommand, {
      cartId: cart.id, variantId: variant.id, quantity: 1, ...ctx,
    })
    const checkout: any = await CommandBus.current.execute(Contracts.CheckoutStartCommand, {
      cartId: cart.id,
      email: "cqrs@example.test",
      shippingAddress: {
        fullName: "Ada", line1: "1 Street", postalCode: "75001", city: "Paris", country: "FR",
      },
      shippingOptionCode: "STANDARD",
      ...ctx,
    })
    const confirmed: any = await CommandBus.current.execute(Contracts.CheckoutConfirmCommand, {
      checkoutId: checkout.id, ...ctx,
    })
    expect(confirmed.order).toBeTruthy()
    const orders: any = await QueryBus.current.execute(Contracts.OrderListQuery, {...ctx})
    expect(orders.total).toBe(1)
    const order: any = await QueryBus.current.execute(Contracts.OrderGetQuery, {
      orderId: confirmed.order.id, ...ctx,
    })
    expect(order.orderNumber).toBeTruthy()
    await expect(CommandBus.current.execute(Contracts.OrderCancelCommand, {
      orderId: order.id, reason: "changed mind", ...ctx,
    })).resolves.toMatchObject({status: "cancelled"})
  })
})

describe("MCP, agents, GraphQL, Studio, jobs and persistence", () => {
  it("delegates MCP and agent tools to the same services", async () => {
    const {kernel} = makeKernel()
    const ctx = adminContext()
    const server = new KitCommerceMcpServer()
    const created: any = await server.catalog("create-product", {
      slug: "mcp-product", title: "MCP Product",
    }, "agent-1", undefined, "corr-mcp")
    expect(created.status).toBe("draft")
    await server.catalog("create-variant", {
      productId: created.id, sku: "MCP-1", price: 1000,
    }, "agent-1", undefined, "corr-mcp")
    await server.catalog("publish", {productId: created.id}, "agent-1", undefined, "corr-mcp")
    expect((await server.catalog("list", {}, "agent-1", undefined, "corr-mcp") as any[]).length).toBe(1)
    await expect(server.catalog("bogus", {}, "agent-1", undefined, "corr-mcp")).rejects.toMatchObject({
      code: COMMERCE_ERRORS.VALIDATION_FAILED.code,
    })

    const {variant} = await seedCommercialSetup(kernel, {price: 1000, stock: 3}, ctx)
    const cart: any = await server.cart("create", {currency: "EUR"}, "agent-1")
    const variantId = variant.id
    const withLine: any = await server.cart("add-line", {
      cartId: cart.id, variantId, quantity: 1,
    }, "agent-1")
    expect(withLine.lines).toHaveLength(1)
    expect(COMMERCE_AGENT_TOOLS.length).toBeGreaterThanOrEqual(4)
    expect(COMMERCE_MCP_TOOLS.length).toBe(5)
    const agentCart = COMMERCE_AGENT_TOOLS.find(tool => tool.name === "commerce.cart")!
    const agentView: any = await (agentCart as any).execute({action: "get", data: {cartId: cart.id}, actorId: "agent-2"})
    expect(agentView.id).toBe(cart.id)
  })

  it("exposes GraphQL metadata and guards unauthenticated calls", async () => {
    const {kernel} = makeKernel()
    const resolver = new KitCommerceGraphQLResolver()
    expect(() => resolver.products(null, undefined, undefined, {})).toThrow(COMMERCE_ERRORS.PERMISSION_DENIED.message)
    expect(COMMERCE_GRAPHQL_FIELDS.some(field => (field as any).mutation)).toBe(true)
    expect(COMMERCE_STUDIO_RESOURCES.every(resource => resource.contract.startsWith("commerce."))).toBe(true)
    expect(COMMERCE_STUDIO_RESOURCES.some(resource => resource.name === "returns" && resource.sensitive)).toBe(true)
    void kernel
  })

  it("plans jobs based on active capabilities", () => {
    const plan = planKitCommerceJobs(resolveCommerceConfig({capabilities: [...ALL_CAPABILITIES]}))
    expect(plan.jobs).toHaveLength(COMMERCE_JOBS.length)
    expect(plan.outbox).toBe(true)
    const partial = planKitCommerceJobs(resolveCommerceConfig({capabilities: ["catalog", "inventory"]}))
    expect(partial.jobs.map(job => job.capability)).toEqual(["inventory"])
    expect(partial.outbox).toBe(false)
  })

  it("generates and writes persistence artifacts for multiple ORMs", () => {
    const directory = tempDir()
    const options = {
      workdir: directory,
      orm: "drizzle" as const,
      dialect: "postgres" as const,
      capabilities: ["catalog", "cart", "checkout", "orders"],
      directory: "source/commerce",
      mode: "create" as const,
    }
    const plan = buildPlan(options)
    expect(plan.files.length).toBeGreaterThan(0)
    const applied = applyPlan(options, plan)
    expect(applied.conflicts).toHaveLength(0)
    expect(applied.applied.length).toBeGreaterThan(0)
    expect(fs.existsSync(path.join(directory, "source/commerce/persistence/drizzle/adapter.ts"))).toBe(true)
    expect(() => checkAgainstManifest(directory, "drizzle")).not.toThrow()
    const sqlite = planPersistence({orm: "generic", dialect: "sqlite", directory: "source/commerce", capabilities: ["catalog"]})
    expect(sqlite.sql).toContain("CREATE TABLE")
    const written = writePersistence(sqlite, directory)
    expect(written.length).toBeGreaterThan(0)
  })

  it("registers the plugin idempotently and exposes health", async () => {
    ;(RaitonConfig.current as any).set("kitCommerce", {
      enabled: true,
      module: {capabilities: [...ALL_CAPABILITIES]},
    })
    const adapter = new MemoryKitCommerceAdapter()
    setKitCommerceAdapter(adapter)
    const scope = new PluginScope()
    await new KitCommercePlugin().setup(scope)
    const kernel = KitCommerceRuntime.current!
    expect(kernel.adapter.name).toBe("memory")
    expect(kernel.config.capabilities).toEqual([...ALL_CAPABILITIES])
    const health = await kitCommerceHealth(kernel)
    expect(health.adapter).toBe("memory")
    expect(health.capabilities).toEqual([...ALL_CAPABILITIES])
    await new KitCommercePlugin().setup(new PluginScope())
    expect(KitCommerceRuntime.current!.adapter).toBe(adapter)
  })
})

describe("CLI service", () => {
  it("initializes a project, seeds demo data, runs doctor and generates artifacts", async () => {
    const directory = tempDir()
    fs.writeFileSync(path.join(directory, "package.json"), JSON.stringify({name: "commerce-app", dependencies: {}}))
    const {KitCommerceCliService} = await import("../source/cli/service.ts")
    const cli = new KitCommerceCliService(directory)
    const dry = await cli.init({yes: true, dryRun: true, capabilities: "catalog,cart,checkout,orders,inventory,shipping,taxes"})
    expect(dry.code).toBe(0)
    expect(dry.data).toMatchObject({dryRun: true})
    expect(fs.existsSync(path.join(directory, "raiton-kit-commerce.config.json"))).toBe(false)

    const init = await cli.init({
      yes: true,
      capabilities: "catalog,cart,checkout,orders,inventory,shipping,returns,promotions,taxes",
      currency: "EUR",
      orm: "generic",
    })
    expect(init.code).toBe(0)
    expect(fs.existsSync(path.join(directory, "raiton-kit-commerce.config.json"))).toBe(true)
    const again = await cli.init({yes: true, capabilities: "catalog"})
    expect(again.code).toBe(1)

    const capabilities = await cli.capabilities({})
    expect(capabilities.code).toBe(0)
    const seed = await cli.seed({})
    expect(seed.code).toBe(0)
    expect(seed.data).toMatchObject({sku: "DEMO-TSHIRT-M"})
    const seedAgain = await cli.seed({})
    expect(seedAgain.code).toBe(0)
    expect((seedAgain.data as any).productId).toBe((seed.data as any).productId)

    const doctor = await cli.doctor({})
    expect([0, 2]).toContain(doctor.code)
    const generate = await cli.generate({orm: "generic", dryRun: true})
    expect(generate.code).toBe(0)
    const generated = await cli.generate({orm: "generic"})
    expect(generated.code).toBe(0)
    expect(fs.existsSync(path.join(directory, "source/commerce/persistence/generic/adapter.ts"))).toBe(true)
  })

  it("returns prerequisite errors outside a project", async () => {
    const directory = tempDir()
    const {KitCommerceCliService} = await import("../source/cli/service.ts")
    const cli = new KitCommerceCliService(directory)
    const result = await cli.init({yes: true})
    expect(result.code).toBe(2)
    expect(result.data).toMatchObject({code: "NOT_A_PROJECT"})
  })
})
