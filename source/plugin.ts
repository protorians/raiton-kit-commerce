import "reflect-metadata"
import fs from "node:fs"
import path from "node:path"
import {pathToFileURL} from "node:url"
import {Plugin} from "raiton/framework"
import {Application, EventBus, RaitonConfig, type PluginScope} from "raiton/core"
import {
  loadCommerceConfig,
  resolveCommerceConfig,
  validateCapabilityComposition,
  validateCommerceSecrets,
} from "./config.ts"
import {COMMERCE_ERRORS, CommerceError} from "./errors.ts"
import {
  getKitCommerceAdapter,
  getKitCommerceKernel,
  KitCommerceKernel,
  KitCommerceRuntime,
  pendingMigrations,
  setKitCommerceAdapter,
} from "./kernel.ts"
import {MemoryKitCommerceAdapter} from "./adapters/memory.ts"
import {COMMERCE_EVENTS, InstallationCompleted, Started} from "./events.ts"
import type {
  CommerceHealthReport,
  CommerceHooks,
  CommerceModuleConfigInput,
  KitCommerceAdapter,
} from "./types.ts"

let lastKernel: KitCommerceKernel | null = getKitCommerceKernel()

async function generatedAdapter(
  config: ReturnType<typeof resolveCommerceConfig>,
  project: Record<string, any>,
): Promise<KitCommerceAdapter | undefined> {
  const orm = config.persistence.orm
  if (!orm) return undefined
  const candidates = [
    path.join("source", "commerce", "persistence", orm, "adapter.ts"),
    path.join(config.persistence.directory, "commerce", "persistence", orm, "adapter.ts"),
    path.join(config.persistence.directory, "commerce", "adapter.ts"),
    path.join(config.persistence.directory, "adapter.ts"),
  ]
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue
    try {
      const module = await import(pathToFileURL(path.resolve(candidate)).href)
      const factoryName = Object.keys(module).find(key => /^create.*CommerceAdapter$/.test(key))
      const token = (typeof project.orm === "string" ? project.orm : project.orm?.token) ?? orm
      const provider = Application.container.get(token) as any
      const db = provider?.db ?? provider?.client ?? provider?.connection ?? provider
      if (module.default && typeof module.default.transaction === "function") return module.default as KitCommerceAdapter
      if (factoryName && typeof module[factoryName] === "function") {
        if (!db) throw new Error(`Le provider ORM "${token}" est introuvable dans le conteneur.`)
        const adapter = module[factoryName](db)
        if (adapter && typeof adapter.transaction === "function") return adapter as KitCommerceAdapter
      }
      throw new Error(`Le fichier ${candidate} n'expose pas de fabrique d'adaptateur.`)
    } catch (error: any) {
      if (error instanceof CommerceError) throw error
      throw new CommerceError(COMMERCE_ERRORS.ADAPTER_INCOMPLETE, {
        file: candidate,
        message: error?.message ?? String(error),
        hint: "Générez l'adaptateur ORM et vérifiez le token du provider.",
      })
    }
  }
  return undefined
}

async function moduleConfig(project: Record<string, any>): Promise<{
  input: CommerceModuleConfigInput
  hooks: CommerceHooks
  enabled: boolean
}> {
  const commerce = project.kitCommerce ?? project.commerce ?? {}
  const nested = commerce.module ?? project.kitCommerceModule ?? commerce
  const adapter = commerce.adapter
  if (adapter && typeof adapter === "object" && Array.isArray(adapter.capabilities) && typeof adapter.transaction === "function") {
    setKitCommerceAdapter(adapter as KitCommerceAdapter)
  }
  let fileConfig: CommerceModuleConfigInput | null = null
  try {
    fileConfig = await loadCommerceConfig(process.cwd())
  } catch {
    fileConfig = null
  }
  const hooks: CommerceHooks = {
    ...((fileConfig as any)?.hooks ?? {}),
    ...(nested?.hooks ?? {}),
    ...(commerce.hooks ?? {}),
  }
  const input = {...(fileConfig ?? {}), ...nested} as CommerceModuleConfigInput
  delete (input as any).hooks
  const enabled = Boolean(commerce.enabled ?? project.commerce?.enabled ?? false)
  return {input, hooks, enabled}
}

/**
 * Idempotent module plugin. It configures the commerce kernel, exposes its
 * health report and publishes lifecycle events. It creates no second router,
 * no second scheduler and no second event bus.
 */
@Plugin({name: "raiton-kit-commerce"})
export class KitCommercePlugin {
  async setup(scope: PluginScope): Promise<void> {
    const project = RaitonConfig.toObject() as Record<string, any>
    const {input, hooks, enabled} = await moduleConfig(project)
    const config = resolveCommerceConfig(input)
    validateCapabilityComposition(config)
    if (enabled) validateCommerceSecrets(config)
    const configuredAdapter = await generatedAdapter(config, project)
    if (!configuredAdapter && config.persistence.orm && process.env.NODE_ENV === "production") {
      throw new CommerceError(COMMERCE_ERRORS.ADAPTER_MISSING, {
        orm: config.persistence.orm,
        hint: "Générez l'adaptateur ou fournissez-le via kitCommerce.adapter / setKitCommerceAdapter().",
      })
    }
    const adapter = configuredAdapter ?? getKitCommerceAdapter()
    const kernel = new KitCommerceKernel(config, adapter, undefined, hooks)
    try {
      kernel.events.setHost((definition, payload, metadata) =>
        EventBus.current.publish(definition as any, payload as any, metadata as any) as any)
    } catch {
      // The host event bus may not be configured outside a full Raiton app.
    }
    lastKernel = kernel
    KitCommerceRuntime.use(kernel)

    if (typeof (scope as any).use === "function") {
      ;(scope as any).use(async ({context, next}: any) => {
        context.state.commerceModule = {
          name: "@raiton/kit-commerce",
          capabilities: config.capabilities,
          adapter: kernel.adapter.name,
          currency: config.currency,
        }
        return next()
      })
    }
    await kernel.emit(InstallationCompleted, {
      capabilities: config.capabilities,
      adapter: kernel.adapter.name,
    }, {})
    scope.addHook("onStart", async () => {
      await kernel.emit(Started, {
        capabilities: config.capabilities,
        adapter: kernel.adapter.name,
        currency: config.currency,
      }, {})
    })
  }
}

export async function kitCommerceHealth(
  kernel: KitCommerceKernel | null = KitCommerceRuntime.current ?? lastKernel,
): Promise<CommerceHealthReport> {
  if (!kernel) {
    return {
      status: "unhealthy",
      adapter: "none",
      adapterVersion: "none",
      capabilities: [],
      pendingMigrations: [],
      checks: [{
        name: "kernel",
        status: "fail",
        message: "Kernel non configuré",
        remediation: "Montez KitCommercePlugin ou appelez KitCommerceRuntime.configure().",
      }],
    }
  }
  return kernel.health()
}

export {COMMERCE_EVENTS, MemoryKitCommerceAdapter, pendingMigrations, setKitCommerceAdapter}
