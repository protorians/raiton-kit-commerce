# Changelog

All notable changes to @raiton/kit-commerce are documented here.

## 0.1.0-beta.2 — 2026-12-23

### Added

- Decorated mountable artifacts (controllers, CQRS handlers, GraphQL resolvers, MCP servers, schedulers and queue processors) with `@Hookable()` so host applications can observe them with `@HookFor` hooks, plus `tests/hookable.test.ts`.

### Changed

- Raised the Raiton target framework range to `6.23.2-beta.51` across the manifest, configuration and documentation.
- Aligned bilingual documentation with English as the default version.

## 0.1.0-beta.1

### Added

- Complete commerce kit foundation: fail-closed capabilities (foundation, catalog, cart, checkout, orders, inventory, shipping, returns, promotions, taxes), configuration validation, secrets, adapter contract, deterministic memory adapter, plugin, Artifact Bridge and health checks.
- Stable `COMMERCE_*` error catalogue with bilingual documentation.
- Domain services: Catalog products are created as drafts and published explicitly; variants carry SKU, price, currency and availability rules.; Inventory reservations are atomic and decrement available quantity; checkout confirmation commits reservations or releases them.; Cart totals recompute pricing, promotions and destination taxes; incompatible or exhausted promotions are rejected with stable codes.; Checkout validates address, shipping option, price changes and stock before delegating payment to the injected payments hook.; Orders follow explicit transitions; returns enforce eligibility, return window and state machine with refunds through the payments hook.
- Schema-first CQRS contracts/handlers, HTTP contracts, guarded controller, MCP server, agent tools, GraphQL resolver, Studio resources and capability-filtered jobs.
- Persistence model/generator (Postgres, MySQL, SQLite) and CLI (`init|seed|doctor|capabilities|generate`).
- Bilingual README/docs, `AGENTS.md`, `llms.txt` and deterministic test suite (42 tests).

## 0.0.1

### Added

- Initialisation of the @raiton/kit-commerce package and repository.
