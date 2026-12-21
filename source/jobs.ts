import type {CapabilityId, CommerceModuleConfig} from "./types.ts"

export interface CommerceJobDefinition {
  name: string
  queue: string
  capability: CapabilityId
  description: string
  deduplicationKey: string
  retry: {attempts: number; backoffMs: number}
  dlq: boolean
  timeoutMs: number
  schedule: string | null
}

/**
 * Job descriptors consumed by the host Raiton queue. The kit never implements
 * a queue: it declares names, deduplication keys, retry, DLQ and timeout
 * semantics, and the host applies its own outbox and retry policy.
 */
export const COMMERCE_JOBS: readonly CommerceJobDefinition[] = [
  {
    name: "commerce.cart.abandon",
    queue: "commerce-carts",
    capability: "cart",
    description: "Marque les paniers actifs inactifs depuis trop longtemps comme abandonnés.",
    deduplicationKey: "commerce:cart:abandon:{tenantId}:{bucket}",
    retry: {attempts: 3, backoffMs: 30_000},
    dlq: true,
    timeoutMs: 60_000,
    schedule: "*/15 * * * *",
  },
  {
    name: "commerce.inventory.reservation.expire",
    queue: "commerce-inventory",
    capability: "inventory",
    description: "Libère les réservations de stock expirées.",
    deduplicationKey: "commerce:inventory:reservation-expire:{tenantId}:{bucket}",
    retry: {attempts: 3, backoffMs: 15_000},
    dlq: true,
    timeoutMs: 60_000,
    schedule: "*/5 * * * *",
  },
  {
    name: "commerce.checkout.expire",
    queue: "commerce-checkout",
    capability: "checkout",
    description: "Expire les checkouts en attente au-delà de leur TTL et libère leurs réservations.",
    deduplicationKey: "commerce:checkout:expire:{tenantId}:{bucket}",
    retry: {attempts: 3, backoffMs: 15_000},
    dlq: true,
    timeoutMs: 60_000,
    schedule: "*/5 * * * *",
  },
  {
    name: "commerce.shipment.tracking",
    queue: "commerce-shipping",
    capability: "shipping",
    description: "Synchronise le suivi des expéditions via le hook transporteur.",
    deduplicationKey: "commerce:shipment:tracking:{tenantId}:{shipmentId}",
    retry: {attempts: 5, backoffMs: 60_000},
    dlq: true,
    timeoutMs: 120_000,
    schedule: "0 * * * *",
  },
  {
    name: "commerce.return.window-reminder",
    queue: "commerce-returns",
    capability: "returns",
    description: "Rappelle la fenêtre de retour aux clients des commandes livrées.",
    deduplicationKey: "commerce:return:window-reminder:{tenantId}:{orderId}:{date}",
    retry: {attempts: 3, backoffMs: 60_000},
    dlq: false,
    timeoutMs: 60_000,
    schedule: "0 9 * * *",
  },
  {
    name: "commerce.promotion.cleanup",
    queue: "commerce-promotions",
    capability: "promotions",
    description: "Archive les promotions expirées sans supprimer les preuves.",
    deduplicationKey: "commerce:promotion:cleanup:{tenantId}:{date}",
    retry: {attempts: 3, backoffMs: 60_000},
    dlq: true,
    timeoutMs: 60_000,
    schedule: "0 3 * * *",
  },
]

export interface CommerceJobPlan {
  jobs: CommerceJobDefinition[]
  queues: string[]
  outbox: boolean
}

export function planKitCommerceJobs(config: Pick<CommerceModuleConfig, "capabilities">): CommerceJobPlan {
  const enabled = new Set(config.capabilities)
  const jobs = COMMERCE_JOBS.filter(job => enabled.has(job.capability))
  return {
    jobs: jobs.map(job => ({...job, retry: {...job.retry}})),
    queues: [...new Set(jobs.map(job => job.queue))],
    outbox: enabled.has("checkout") && enabled.has("orders"),
  }
}
