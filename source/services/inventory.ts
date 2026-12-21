import type {KitCommerceKernel} from "../kernel.ts"
import {StockReleased, StockReserved, StockRestocked} from "../events.ts"
import {COMMERCE_ERRORS, CommerceError} from "../errors.ts"
import {
  assertNonNegativeInteger,
  assertPositiveInteger,
  scopedFind,
} from "./helpers.ts"
import type {
  CommerceContext,
  InventoryItem,
  InventoryReservation,
} from "../types.ts"

export interface RestockInput {
  variantId: string
  locationId?: string
  quantity: number
  threshold?: number
}

export interface ReserveInput {
  variantId: string
  locationId?: string
  quantity: number
  ttlSeconds?: number
  reference?: string
  checkoutId?: string
}

export class InventoryService {
  constructor(private readonly kernel: KitCommerceKernel) {}

  private get adapter() {
    return this.kernel.adapter
  }

  async restock(input: RestockInput, ctx: CommerceContext = {}): Promise<InventoryItem> {
    this.kernel.assertCapability("inventory")
    this.kernel.assertCapability("catalog")
    const tenantId = this.kernel.tenantOf(ctx)
    const quantity = assertPositiveInteger(input.quantity, "quantity")
    const threshold = input.threshold === undefined
      ? undefined
      : assertNonNegativeInteger(input.threshold, "threshold")
    const variant = await scopedFind(this.adapter.variants, input.variantId, tenantId)
    if (!variant) throw new CommerceError(COMMERCE_ERRORS.VARIANT_NOT_FOUND, {variantId: input.variantId})
    const locationId = (input.locationId ?? this.kernel.config.inventory.defaultLocation).trim()
    if (!locationId) throw new CommerceError(COMMERCE_ERRORS.INVENTORY_INVALID, {field: "locationId"})
    const item = await this.adapter.transaction(async adapter => {
      const existing = await adapter.inventory.findOne({tenantId, variantId: input.variantId, locationId})
      if (existing) {
        const onHand = existing.onHand + quantity
        return (await adapter.inventory.update(existing.id, {
          onHand,
          available: onHand - existing.reserved,
          threshold: threshold ?? existing.threshold,
          lastSyncAt: this.kernel.iso(),
        }))!
      }
      return adapter.inventory.create({
        tenantId,
        variantId: input.variantId,
        locationId,
        onHand: quantity,
        reserved: 0,
        available: quantity,
        threshold: threshold ?? this.kernel.config.inventory.lowStockThreshold,
        lastSyncAt: this.kernel.iso(),
      })
    })
    await this.kernel.emit(StockRestocked, {
      variantId: item.variantId,
      locationId: item.locationId,
      quantity,
      onHand: item.onHand,
    }, ctx)
    await this.kernel.audit("inventory", item.id, "restock", "allow", ctx, {
      variantId: item.variantId,
      locationId: item.locationId,
      quantity,
      onHand: item.onHand,
    })
    await this.kernel.safeHook("inventory.sync", () => this.kernel.hooks.inventory?.sync?.(item))
    return item
  }

  async getItem(variantId: string, locationId?: string, ctx: CommerceContext = {}): Promise<InventoryItem | null> {
    this.kernel.assertCapability("inventory")
    const tenantId = this.kernel.tenantOf(ctx)
    if (locationId) {
      return this.adapter.inventory.findOne({tenantId, variantId, locationId})
    }
    return this.adapter.inventory.findOne({tenantId, variantId})
  }

  async listItems(
    filters: {variantId?: string; locationId?: string; lowStock?: boolean} = {},
    ctx: CommerceContext = {},
  ): Promise<InventoryItem[]> {
    this.kernel.assertCapability("inventory")
    const tenantId = this.kernel.tenantOf(ctx)
    const where: Partial<InventoryItem> = {tenantId}
    if (filters.variantId) where.variantId = filters.variantId
    if (filters.locationId) where.locationId = filters.locationId
    let items = await this.adapter.inventory.findMany(where)
    if (filters.lowStock) items = items.filter(item => item.available <= item.threshold)
    return items.sort((left, right) => left.variantId.localeCompare(right.variantId) || left.locationId.localeCompare(right.locationId))
  }

  async lowStock(ctx: CommerceContext = {}): Promise<InventoryItem[]> {
    return this.listItems({lowStock: true}, ctx)
  }

  async availableForVariant(variantId: string, tenantId: string | null): Promise<number> {
    const items = await this.adapter.inventory.findMany({tenantId, variantId})
    return items.reduce((sum, item) => sum + item.available, 0)
  }

  async reserve(input: ReserveInput, ctx: CommerceContext = {}): Promise<InventoryReservation> {
    this.kernel.assertCapability("inventory")
    this.kernel.assertCapability("catalog")
    const tenantId = this.kernel.tenantOf(ctx)
    const quantity = assertPositiveInteger(input.quantity, "quantity")
    const variant = await scopedFind(this.adapter.variants, input.variantId, tenantId)
    if (!variant) throw new CommerceError(COMMERCE_ERRORS.VARIANT_NOT_FOUND, {variantId: input.variantId})
    const ttlSeconds = input.ttlSeconds ?? this.kernel.config.inventory.reservationTtlSeconds
    if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
      throw new CommerceError(COMMERCE_ERRORS.INVENTORY_INVALID, {field: "ttlSeconds", value: ttlSeconds})
    }
    const reservation = await this.adapter.transaction(async adapter => {
      const items = await adapter.inventory.findMany({tenantId, variantId: input.variantId})
      items.sort((left, right) => left.locationId.localeCompare(right.locationId))
      const preferredLocation = input.locationId
        ?? this.kernel.config.inventory.defaultLocation
      const candidates = input.locationId
        ? items.filter(item => item.locationId === input.locationId)
        : [...items.filter(item => item.locationId === preferredLocation), ...items.filter(item => item.locationId !== preferredLocation)]
      const totalAvailable = items.reduce((sum, item) => sum + item.available, 0)
      const target = candidates.find(item => item.available >= quantity)
      if (!target) {
        throw new CommerceError(COMMERCE_ERRORS.INSUFFICIENT_STOCK, {
          variantId: input.variantId,
          requested: quantity,
          available: totalAvailable,
          locationId: input.locationId ?? null,
          hint: "Aucune réservation partielle n'est effectuée.",
        })
      }
      const reserved = target.reserved + quantity
      const available = target.onHand - reserved
      await adapter.inventory.update(target.id, {reserved, available})
      return adapter.reservations.create({
        tenantId,
        variantId: input.variantId,
        locationId: target.locationId,
        itemId: target.id,
        quantity,
        status: "active",
        reference: input.reference ?? null,
        checkoutId: input.checkoutId ?? null,
        expiresAt: this.kernel.iso(this.kernel.now() + ttlSeconds * 1000),
      })
    })
    await this.kernel.emit(StockReserved, {
      reservationId: reservation.id,
      variantId: reservation.variantId,
      locationId: reservation.locationId,
      quantity: reservation.quantity,
    }, ctx)
    await this.kernel.audit("inventory", reservation.id, "reserve", "allow", ctx, {
      variantId: reservation.variantId,
      locationId: reservation.locationId,
      quantity: reservation.quantity,
    })
    return reservation
  }

  private async releaseRecord(
    reservation: InventoryReservation,
    reason: string,
    ctx: CommerceContext,
  ): Promise<InventoryReservation> {
    if (reservation.status === "released" || reservation.status === "expired") return reservation
    if (reservation.status !== "active") {
      throw new CommerceError(COMMERCE_ERRORS.RESERVATION_NOT_ACTIVE, {
        reservationId: reservation.id,
        status: reservation.status,
      })
    }
    return this.adapter.transaction(async adapter => {
      const item = await adapter.inventory.findById(reservation.itemId)
      if (item) {
        const reserved = Math.max(0, item.reserved - reservation.quantity)
        await adapter.inventory.update(item.id, {
          reserved,
          available: item.onHand - reserved,
        })
      }
      const status = reason === "expired" ? "expired" : "released"
      const updated = (await adapter.reservations.update(reservation.id, {
        status,
        releasedAt: this.kernel.iso(),
      }))!
      await this.kernel.emit(StockReleased, {
        reservationId: updated.id,
        variantId: updated.variantId,
        locationId: updated.locationId,
        quantity: updated.quantity,
        reason,
      }, {...ctx, tenantId: updated.tenantId ?? ctx.tenantId ?? null})
      return updated
    })
  }

  async release(reservationId: string, ctx: CommerceContext = {}): Promise<InventoryReservation> {
    this.kernel.assertCapability("inventory")
    const tenantId = this.kernel.tenantOf(ctx)
    const reservation = await scopedFind(this.adapter.reservations, reservationId, tenantId)
    if (!reservation) throw new CommerceError(COMMERCE_ERRORS.RESERVATION_NOT_FOUND, {reservationId})
    return this.releaseRecord(reservation, "manual", ctx)
  }

  async releaseForCheckout(checkoutId: string, ctx: CommerceContext = {}, reason = "checkout"): Promise<number> {
    const tenantId = this.kernel.tenantOf(ctx)
    const reservations = await this.adapter.reservations.findMany({checkoutId, tenantId, status: "active"})
    let count = 0
    for (const reservation of reservations) {
      await this.releaseRecord(reservation, reason, ctx)
      count += 1
    }
    return count
  }

  async confirm(reservationId: string, ctx: CommerceContext = {}): Promise<InventoryReservation> {
    this.kernel.assertCapability("inventory")
    const tenantId = this.kernel.tenantOf(ctx)
    const reservation = await scopedFind(this.adapter.reservations, reservationId, tenantId)
    if (!reservation) throw new CommerceError(COMMERCE_ERRORS.RESERVATION_NOT_FOUND, {reservationId})
    return this.confirmRecord(reservation, ctx)
  }

  private async confirmRecord(reservation: InventoryReservation, ctx: CommerceContext): Promise<InventoryReservation> {
    if (reservation.status !== "active") {
      throw new CommerceError(COMMERCE_ERRORS.RESERVATION_NOT_ACTIVE, {
        reservationId: reservation.id,
        status: reservation.status,
      })
    }
    return this.adapter.transaction(async adapter => {
      const item = await adapter.inventory.findById(reservation.itemId)
      if (!item) {
        throw new CommerceError(COMMERCE_ERRORS.INVENTORY_NOT_FOUND, {variantId: reservation.variantId})
      }
      const onHand = Math.max(0, item.onHand - reservation.quantity)
      const reserved = Math.max(0, item.reserved - reservation.quantity)
      await adapter.inventory.update(item.id, {
        onHand,
        reserved,
        available: onHand - reserved,
      })
      const updated = (await adapter.reservations.update(reservation.id, {
        status: "confirmed",
        confirmedAt: this.kernel.iso(),
      }))!
      await this.kernel.audit("inventory", updated.id, "confirm", "allow", ctx, {
        variantId: updated.variantId,
        quantity: updated.quantity,
      })
      return updated
    })
  }

  async confirmForCheckout(checkoutId: string, ctx: CommerceContext = {}): Promise<InventoryReservation[]> {
    this.kernel.assertCapability("inventory")
    const tenantId = this.kernel.tenantOf(ctx)
    const reservations = await this.adapter.reservations.findMany({checkoutId, tenantId, status: "active"})
    if (reservations.length === 0) {
      throw new CommerceError(COMMERCE_ERRORS.RESERVATION_NOT_ACTIVE, {
        checkoutId,
        hint: "Aucune réservation active pour ce checkout.",
      })
    }
    const confirmed: InventoryReservation[] = []
    for (const reservation of reservations) {
      confirmed.push(await this.confirmRecord(reservation, ctx))
    }
    return confirmed
  }

  /**
   * Expire due reservations and release their stock. System callers (jobs)
   * can pass allTenants=true to process every tenant.
   */
  async expireReservations(ctx: CommerceContext = {}, allTenants = false): Promise<number> {
    this.kernel.assertCapability("inventory")
    const tenantId = allTenants ? undefined : this.kernel.tenantOf(ctx)
    const where: Partial<InventoryReservation> = {status: "active"}
    if (tenantId !== undefined) where.tenantId = tenantId
    const reservations = await this.adapter.reservations.findMany(where)
    const now = this.kernel.now()
    let expired = 0
    for (const reservation of reservations) {
      if (Date.parse(reservation.expiresAt) > now) continue
      await this.releaseRecord(reservation, "expired", {
        ...ctx,
        tenantId: reservation.tenantId ?? ctx.tenantId ?? null,
      })
      expired += 1
    }
    return expired
  }
}
