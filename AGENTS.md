# AGENTS.md — @raiton/kit-commerce

## Purpose

Raiton domain kit for commerce: Catalogue, cart, checkout, orders, inventory, shipping, returns, promotions and taxes. It orchestrates the host Raiton runtime and never reimplements auth, queues, events, scheduler, schema-first contracts or storage.

## Commands

```bash
bun install
bun run typecheck
bun test tests
```

## Invariants

- Each capability is independently enableable; disabled capabilities mount no route, table, command, MCP tool or Studio resource and reject calls with `COMMERCE_CAPABILITY_DISABLED`.
- Capability dependencies are fail-closed; `foundation` is implicit.
- Configuration, secrets and adapter completeness are validated at startup with no permissive default secret.
- Every read and write is tenant-scoped in multi-tenant mode; foreign and absent records return the same not-found error.
- Sensitive actions write audit evidence with actor, tenant, resource, decision and correlation id; secrets and PII are sanitized.
- One CQRS handler per action is reused by REST, GraphQL, MCP, Studio and CLI.
- The core never imports an ORM and never statically imports an optional `@raiton/*` peer; hooks are injected.
- No secret or unnecessary personal data in logs, events, audit metadata, errors, fixtures or snapshots.
- Metrics are opt-in (`observability.metrics`) and cost nothing when disabled.

## Layout

- `source/types.ts`, `source/domain-types.ts` — capabilities, entities, config, hooks and adapter contract.
- `source/errors.ts` — stable `COMMERCE_*` catalogue and error class.
- `source/config.ts` — defaults, validation, capability resolution, secrets and config file.
- `source/services/domain.ts` — domain services and demo seed.
- `source/adapters/memory.ts` — memory adapter, snapshot transactions and fail-closed validation.
- `source/kernel.ts`, `source/plugin.ts`, `source/artifacts.ts` — runtime, plugin, health and bridge.
- `source/cqrs/`, `source/http/`, `source/controllers/`, `source/mcp/`, `source/agents/`, `source/graphql/`, `source/studio/` — public surfaces.
- `source/jobs.ts`, `source/persistence/`, `source/cli/`, `source/commands/`, `source/bin/`, `main.console.ts` — jobs, persistence and CLI.
- `tests/` — deterministic suite with memory adapter and injected clock.

## Documentation

Every public document exists in English (`*.md`) and French (`*.fr.md`). `README.md` is the English reference and `README.fr.md` its faithful translation. `README.en.md` is forbidden. Never commit `specs/` or `.specify/`.
