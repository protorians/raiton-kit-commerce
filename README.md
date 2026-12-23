**English** | [Français](./README.fr.md)

# @raiton/kit-commerce — Commerce kit

> Catalogue, cart, checkout, orders, inventory, shipping, returns, promotions and taxes.

**Family**: Domain Kits  
**Target framework**: Raiton `6.23.2-beta.51`  
**Package version**: `0.1.0-beta.2`

## Quick start

```bash
bun add @raiton/kit-commerce
bunx raiton kit-commerce init --capabilities catalog,cart,checkout,orders,inventory,shipping,returns,promotions,taxes --orm drizzle
export COMMERCE_SIGNING_KEY="change-me"
export COMMERCE_ENCRYPTION_KEY="change-me"
bunx raiton kit-commerce doctor --json
```

```ts
import {
  KitCommerceRuntime,
  MemoryKitCommerceAdapter,
  createKitCommerceKernel,
} from "@raiton/kit-commerce"

const kernel = createKitCommerceKernel(
  {capabilities: ["catalog", "cart", "inventory"]},
  {adapter: new MemoryKitCommerceAdapter()},
)
KitCommerceRuntime.use(kernel)

const admin = {actorId: "admin-1"}
const product = await kernel.catalog.createProduct({
  slug: "mug", title: "Mug", description: "Ceramic mug", categoryIds: [], attributes: {},
}, admin)
const variant = await kernel.catalog.createVariant(product.id, {
  sku: "MUG-1", title: "Default", price: 2000, currency: "EUR", active: true, weightGrams: 300,
}, admin)
await kernel.catalog.publishProduct(product.id, admin)
await kernel.inventory.restock({variantId: variant.id, quantity: 10, threshold: 2}, admin)
const cart = await kernel.cart.createCart({currency: "EUR", destination: {country: "FR"}}, admin)
const withItem = await kernel.cart.addLine(cart.id, {variantId: variant.id, quantity: 1}, admin)
// withItem.totals reflect pricing, promotions and tax rules when those capabilities are active.
```

## Artifact Bridge

The Kit is consumed through the Raiton **Artifact Bridge**, the default integration path. Its `package.json` declares:

```json
"raiton": { "artifacts": "./source/artifacts.ts" }
```

The bridge discovers and mounts `KitCommercePlugin`, the controller, CQRS handlers, MCP server, GraphQL resolver, jobs, HTTP contracts, agent tools, Studio resources and lifecycle events. Application code does not call `app.register(new KitCommercePlugin())` or wire surfaces manually. The programmatic plugin remains available through `@raiton/kit-commerce/plugin`.

## Objective

`@raiton/kit-commerce` assembles a commerce vertical on top of Raiton primitives: catalogue products and variants, cart, checkout, inventory reservations, shipping, orders, returns, promotions and tax calculation. It composes optional ecosystem modules (`@raiton/payments`, `@raiton/storage`, `@raiton/search`, `@raiton/notify`, `@raiton/workflow`, `@raiton/compliance`) through injected hooks and never statically imports an optional peer.

It is **not** a complete vertical replacement for the downstream ecosystem modules; it orchestrates them. It does not reimplement auth, queues, events, scheduler, schema-first contracts, storage, search, notifications, payments or compliance.

## Capabilities

| Capability | What it provides | Requires | Surfaces |
|---|---|---|---|
| `foundation` | Kernel, configuration, adapter, plugin, diagnostic, CLI, audit and events. | — (foundation implicit) | REST, MCP, Studio |
| `catalog` | Products, variants, categories, attributes, media and publication. | — (foundation implicit) | REST, MCP, Studio |
| `cart` | Carts, lines, quantities, pricing, promotions and persistence. | catalog | REST, MCP, Studio |
| `checkout` | Checkout flow, addresses, shipping, payment and confirmation. | cart | REST, MCP, Studio |
| `orders` | Orders, lines, statuses, cancellations and history. | checkout | REST, MCP, Studio |
| `inventory` | Stock, reservations, thresholds, restock and synchronization. | catalog | REST, MCP, Studio |
| `shipping` | Options, carriers, parcels, tracking and delivery. | orders | REST, MCP, Studio |
| `returns` | Returns, refunds, exchanges and reasons. | orders | REST, MCP, Studio |
| `promotions` | Codes, rules, discounts, limits and incompatibilities. | cart | REST, MCP, Studio |
| `taxes` | VAT, local taxes, exemptions and destination-based calculation. | checkout | REST, MCP, Studio |

Dependencies are fail-closed: enabling a capability without its prerequisites raises `COMMERCE_CAPABILITY_DEPENDENCY`. Codes (`001`, `002`, …) and aliases normalize to canonical ids. `foundation` is always enabled implicitly. A disabled capability mounts no route, table, command, MCP tool or Studio resource and rejects service calls with `COMMERCE_CAPABILITY_DISABLED`.

## Configuration

The module reads `raiton-kit-commerce.config.json` (or the `kitCommerce` / `commerce` key of `raiton.config.*`). Defaults are validated at startup:

```json
{
  "configVersion": 1,
  "capabilities": [
    "foundation",
    "catalog",
    "cart",
    "checkout",
    "orders",
    "inventory",
    "shipping",
    "returns",
    "promotions",
    "taxes"
  ],
  "multiTenant": false,
  "currency": "EUR",
  "taxes": {
    "pricesIncludeTax": false
  },
  "cart": {
    "maxLines": 100
  },
  "inventory": {
    "reservationTtlMinutes": 15
  },
  "persistence": {
    "dialect": "postgres",
    "directory": "source/commerce",
    "tablePrefix": "commerce_",
    "strategy": "row",
    "manifest": "raiton-kit-commerce.persistence.json"
  },
  "secrets": {
    "signingKeyEnv": "COMMERCE_SIGNING_KEY",
    "encryptionKeyEnv": "COMMERCE_ENCRYPTION_KEY"
  },
  "observability": {
    "logLevel": "info",
    "metrics": false,
    "traces": false
  }
}
```

- Secrets come from `COMMERCE_SIGNING_KEY` and `COMMERCE_ENCRYPTION_KEY`; kernel creation validates them unless `validateSecrets: false` is passed explicitly, and the plugin validates them when enabled.
- Invalid values fail with `COMMERCE_CONFIG_INVALID`.

## Key behaviors

- Catalog products are created as drafts and published explicitly; variants carry SKU, price, currency and availability rules.
- Inventory reservations are atomic and decrement available quantity; checkout confirmation commits reservations or releases them.
- Cart totals recompute pricing, promotions and destination taxes; incompatible or exhausted promotions are rejected with stable codes.
- Checkout validates address, shipping option, price changes and stock before delegating payment to the injected payments hook.
- Orders follow explicit transitions; returns enforce eligibility, return window and state machine with refunds through the payments hook.

## Contracts and surfaces

- **CQRS** — one command/query and one handler per action in `source/cqrs/contracts.ts` and `source/cqrs/handlers.ts`; REST, GraphQL, MCP, agents, Studio and CLI delegate to the same service methods.
- **REST** — schema-first TypeBox contracts in `source/http/contracts.ts`, `*_HTTP_CONTRACTS` and a guarded controller with public `GET /commerce/health` and scoped JWT routes.
- **GraphQL** — optional guarded resolver delegating to the same services and context resolver.
- **MCP & agents** — one MCP tool and one agent tool per capability with explicit scopes; the server is also exposed through the Artifact Bridge.
- **Studio** — resources generated from the public contracts.
- **Jobs** — capability-filtered descriptors with deduplication keys, retry policy, DLQ and timeout.
- **Persistence** — ORM-agnostic adapter contract, deterministic memory adapter with snapshot transactions, and multi-dialect SQL/ORM skeleton generator.
- **CLI** — `raiton kit-commerce init|seed|doctor|capabilities|generate` with readable and JSON output, stable exit codes, `--dry-run` and `--force`.

## Security and compliance

- Configuration, capabilities, dependencies, secrets and adapter completeness fail closed at startup.
- Every record is tenant-scoped in multi-tenant mode; foreign and absent records return the same not-found error.
- Every sensitive action writes an audit record with actor, tenant, resource, decision and correlation id; secrets and PII are redacted from events and audit metadata.
- Vault signing, compliance evidence, notifications, storage and provider hooks are optional and injected; metrics are opt-in and cost nothing when disabled.
- Deterministic tests inject a clock, fake secrets and in-memory adapters; no real secret is committed.

## Dependencies

Optional peers composed through injected hooks: `@raiton/payments`, `@raiton/storage`, `@raiton/search`, `@raiton/notify`, `@raiton/workflow`, `@raiton/compliance`. Static imports of optional peers are forbidden.

## Testing

```bash
bun install
bun run typecheck
bun test tests
```

The deterministic suite covers foundation, capabilities, multi-tenant isolation, domain flows, error codes, contracts, plugin, CLI and persistence (42 tests, memory adapter, injected clock and fake secrets).

## Deployment

- Mount the package through the Raiton Artifact Bridge; enable only required capabilities.
- Generate and apply persistence migrations with `raiton kit-commerce generate`; use the memory adapter for tests and local demos.
- Set signing and encryption secrets from your secret manager; never commit them.

## Documentation

- [Error catalogue](./docs/errors.md) / [Catalogue d'erreurs](./docs/errors.fr.md)
- [AGENTS.md](./AGENTS.md) and [llms.txt](./llms.txt) for agents
- [Changelog](./CHANGELOG.md)

## License

MIT
