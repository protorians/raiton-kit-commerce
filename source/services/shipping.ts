import type {KitCommerceKernel} from "../kernel.ts"
import {ShipmentCreated, ShipmentDelivered} from "../events.ts"
import {COMMERCE_ERRORS, CommerceError} from "../errors.ts"
import {
  assertNonEmptyString,
  assertNonNegativeInteger,
  scopedFind,
} from "./helpers.ts"
import type {
  CommerceContext,
  Order,
  Shipment,
  ShipmentInput,
  ShipmentParcel,
  ShipmentStatus,
  ShippingOption,
  ShippingQuote,
  TrackingEvent,
} from "../types.ts"

const TRANSITIONS: Record<ShipmentStatus, ShipmentStatus[]> = {
  pending: ["label_created", "shipped", "failed", "cancelled"],
  label_created: ["shipped", "in_transit", "failed", "cancelled"],
  shipped: ["in_transit", "delivered", "failed"],
  in_transit: ["delivered", "failed"],
  failed: ["cancelled"],
  delivered: [],
  cancelled: [],
}

export interface ShippingOptionInput {
  code: string
  name: string
  carrier?: string
  countries: string[]
  regions?: string[] | null
  minWeightGrams?: number | null
  maxWeightGrams?: number | null
  rate: number
  freeAboveSubtotal?: number | null
  active?: boolean
}

export class ShippingService {
  constructor(private readonly kernel: KitCommerceKernel) {}

  private get adapter() {
    return this.kernel.adapter
  }

  async createOption(input: ShippingOptionInput, ctx: CommerceContext = {}): Promise<ShippingOption> {
    this.kernel.assertCapability("shipping")
    const tenantId = this.kernel.tenantOf(ctx)
    const code = assertNonEmptyString(input.code, "code").toUpperCase()
    const name = assertNonEmptyString(input.name, "name")
    const carrier = input.carrier ? assertNonEmptyString(input.carrier, "carrier") : "fake"
    if (!Array.isArray(input.countries) || input.countries.length === 0) {
      throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "countries", hint: "Au moins un pays ou * est requis."})
    }
    const countries = input.countries.map(country => {
      const normalized = String(country).trim().toUpperCase()
      if (normalized !== "*" && !/^[A-Z]{2}$/.test(normalized)) {
        throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "countries", value: country})
      }
      return normalized
    })
    const regions = input.regions && input.regions.length > 0
      ? input.regions.map(region => String(region).trim().toUpperCase())
      : null
    const minWeightGrams = input.minWeightGrams === undefined || input.minWeightGrams === null
      ? null
      : assertNonNegativeInteger(input.minWeightGrams, "minWeightGrams")
    const maxWeightGrams = input.maxWeightGrams === undefined || input.maxWeightGrams === null
      ? null
      : assertNonNegativeInteger(input.maxWeightGrams, "maxWeightGrams")
    if (minWeightGrams !== null && maxWeightGrams !== null && minWeightGrams > maxWeightGrams) {
      throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "minWeightGrams", hint: "Doit être inférieur ou égal à maxWeightGrams."})
    }
    const rate = assertNonNegativeInteger(input.rate, "rate")
    const freeAboveSubtotal = input.freeAboveSubtotal === undefined || input.freeAboveSubtotal === null
      ? null
      : assertNonNegativeInteger(input.freeAboveSubtotal, "freeAboveSubtotal")
    const duplicate = await this.adapter.shippingOptions.findOne({tenantId, code})
    if (duplicate) throw new CommerceError(COMMERCE_ERRORS.SHIPPING_OPTION_CONFLICT, {code})
    const option = await this.adapter.shippingOptions.create({
      tenantId,
      code,
      name,
      carrier,
      countries,
      regions,
      minWeightGrams,
      maxWeightGrams,
      rate,
      freeAboveSubtotal,
      active: input.active ?? true,
    })
    await this.kernel.audit("shippingOption", option.id, "create", "allow", ctx, {code, rate})
    return option
  }

  async getOption(code: string, ctx: CommerceContext = {}): Promise<ShippingOption> {
    this.kernel.assertCapability("shipping")
    const tenantId = this.kernel.tenantOf(ctx)
    const option = await this.adapter.shippingOptions.findOne({tenantId, code: code.trim().toUpperCase()})
    if (!option) throw new CommerceError(COMMERCE_ERRORS.SHIPPING_OPTION_NOT_FOUND, {code})
    return option
  }

  async listOptions(filters: {active?: boolean} = {}, ctx: CommerceContext = {}): Promise<ShippingOption[]> {
    this.kernel.assertCapability("shipping")
    const tenantId = this.kernel.tenantOf(ctx)
    const where: Partial<ShippingOption> = {tenantId}
    if (filters.active !== undefined) where.active = filters.active
    const options = await this.adapter.shippingOptions.findMany(where)
    return options.sort((left, right) => left.rate - right.rate || left.code.localeCompare(right.code))
  }

  private optionApplies(
    option: ShippingOption,
    input: {country: string; region?: string | null; weightGrams: number},
  ): boolean {
    if (!option.active) return false
    if (!option.countries.includes("*") && !option.countries.includes(input.country)) return false
    if (option.regions && option.regions.length > 0) {
      if (!input.region || !option.regions.includes(input.region)) return false
    }
    if (option.minWeightGrams !== null && option.minWeightGrams !== undefined && input.weightGrams < option.minWeightGrams) return false
    if (option.maxWeightGrams !== null && option.maxWeightGrams !== undefined && input.weightGrams > option.maxWeightGrams) return false
    return true
  }

  async quote(
    input: {
      country: string
      region?: string | null
      weightGrams?: number
      subtotal?: number
      code?: string | null
      currency?: string
    },
    ctx: CommerceContext = {},
  ): Promise<ShippingQuote[]> {
    this.kernel.assertCapability("shipping")
    const tenantId = this.kernel.tenantOf(ctx)
    const country = String(input.country ?? "").trim().toUpperCase()
    if (!/^[A-Z]{2}$/.test(country)) {
      throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "country", value: input.country})
    }
    const region = input.region ? String(input.region).trim().toUpperCase() : null
    const weightGrams = input.weightGrams === undefined ? 0 : assertNonNegativeInteger(input.weightGrams, "weightGrams")
    const subtotal = input.subtotal === undefined ? 0 : assertNonNegativeInteger(input.subtotal, "subtotal")
    const currency = (input.currency ?? this.kernel.config.currency).toUpperCase()
    const options = await this.adapter.shippingOptions.findMany({tenantId})
    const toQuote = (option: ShippingOption): ShippingQuote => {
      const free = option.freeAboveSubtotal !== null && option.freeAboveSubtotal !== undefined && subtotal >= option.freeAboveSubtotal
      return {
        code: option.code,
        name: option.name,
        carrier: option.carrier,
        rate: free ? 0 : option.rate,
        currency,
      }
    }
    if (input.code) {
      const normalizedCode = String(input.code).trim().toUpperCase()
      const option = options.find(entry => entry.code === normalizedCode)
      if (!option || !this.optionApplies(option, {country, region, weightGrams})) {
        throw new CommerceError(COMMERCE_ERRORS.SHIPPING_OPTION_NOT_FOUND, {
          code: normalizedCode,
          country,
          weightGrams,
        })
      }
      return [toQuote(option)]
    }
    return options
      .filter(option => this.optionApplies(option, {country, region, weightGrams}))
      .map(toQuote)
      .sort((left, right) => left.rate - right.rate || left.code.localeCompare(right.code))
  }

  private validateParcels(parcels: ShipmentParcel[] | undefined): ShipmentParcel[] {
    if (parcels === undefined) return [{weightGrams: 0, description: "Colis standard"}]
    if (!Array.isArray(parcels) || parcels.length === 0) {
      throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "parcels", hint: "Au moins un colis est requis."})
    }
    return parcels.map((parcel, index) => ({
      reference: parcel.reference ?? null,
      weightGrams: parcel.weightGrams === undefined ? 0 : assertNonNegativeInteger(parcel.weightGrams, `parcels[${index}].weightGrams`),
      lengthCm: parcel.lengthCm === undefined ? undefined : assertNonNegativeInteger(parcel.lengthCm, `parcels[${index}].lengthCm`),
      widthCm: parcel.widthCm === undefined ? undefined : assertNonNegativeInteger(parcel.widthCm, `parcels[${index}].widthCm`),
      heightCm: parcel.heightCm === undefined ? undefined : assertNonNegativeInteger(parcel.heightCm, `parcels[${index}].heightCm`),
      description: parcel.description ?? null,
    }))
  }

  async createShipment(orderId: string, input: ShipmentInput = {}, ctx: CommerceContext = {}): Promise<Shipment> {
    this.kernel.assertCapability("shipping")
    this.kernel.assertCapability("orders")
    const tenantId = this.kernel.tenantOf(ctx)
    const order = await scopedFind(this.adapter.orders, orderId, tenantId)
    if (!order) throw new CommerceError(COMMERCE_ERRORS.ORDER_NOT_FOUND, {orderId})
    if (["cancelled", "refunded", "returned"].includes(order.status)) {
      throw new CommerceError(COMMERCE_ERRORS.ORDER_INVALID_TRANSITION, {
        orderId,
        status: order.status,
        action: "createShipment",
      })
    }
    const parcels = this.validateParcels(input.parcels)
    const carrier = input.carrier ? assertNonEmptyString(input.carrier, "carrier") : "fake"
    const existing = await this.adapter.shipments.findMany({tenantId, orderId})
    const seq = existing.length + 1
    const idempotencyKey = `shipment:${order.id}:${seq}`
    let trackingNumber = `FAKE-${order.orderNumber}-${seq}`
    let labelReference = `label://fake/${order.orderNumber}/${seq}`
    let resolvedCarrier = carrier
    const hook = this.kernel.hooks.shipping?.createShipment
    if (hook) {
      try {
        const result = await hook({order, parcels, carrier, idempotencyKey})
        if (result?.carrier) resolvedCarrier = result.carrier
        if (result?.trackingNumber) trackingNumber = result.trackingNumber
        if (result?.labelReference) labelReference = result.labelReference
      } catch (error: any) {
        if (error instanceof CommerceError) throw error
        throw new CommerceError(COMMERCE_ERRORS.HOOK_FAILED, {
          hook: "shipping.createShipment",
          message: error?.message ? String(error.message).slice(0, 200) : undefined,
        })
      }
    }
    const now = this.kernel.iso()
    const events: TrackingEvent[] = [{
      at: now,
      status: "label_created",
      description: "Étiquette créée",
    }]
    const shipment = await this.adapter.shipments.create({
      tenantId,
      orderId: order.id,
      carrier: resolvedCarrier,
      service: input.service ?? null,
      status: "label_created",
      parcels,
      trackingNumber,
      labelReference,
      events,
      shippedAt: null,
      deliveredAt: null,
      cancelledAt: null,
    })
    await this.kernel.audit("shipment", shipment.id, "create", "allow", ctx, {
      orderId: order.id,
      carrier: resolvedCarrier,
      trackingNumber,
    })
    await this.kernel.emit(ShipmentCreated, {
      shipmentId: shipment.id,
      orderId: order.id,
      carrier: resolvedCarrier,
      trackingNumber,
    }, ctx)
    if (order.status === "confirmed") {
      await this.kernel.orders.updateStatus(order.id, "processing", ctx, "shipment_created")
    }
    return shipment
  }

  async getShipment(id: string, ctx: CommerceContext = {}): Promise<Shipment> {
    this.kernel.assertCapability("shipping")
    const tenantId = this.kernel.tenantOf(ctx)
    const shipment = await scopedFind(this.adapter.shipments, id, tenantId)
    if (!shipment) throw new CommerceError(COMMERCE_ERRORS.SHIPMENT_NOT_FOUND, {shipmentId: id})
    return shipment
  }

  async listShipments(
    filters: {orderId?: string; status?: ShipmentStatus} = {},
    ctx: CommerceContext = {},
  ): Promise<Shipment[]> {
    this.kernel.assertCapability("shipping")
    const tenantId = this.kernel.tenantOf(ctx)
    const where: Partial<Shipment> = {tenantId}
    if (filters.orderId) where.orderId = filters.orderId
    if (filters.status) where.status = filters.status
    const shipments = await this.adapter.shipments.findMany(where)
    return shipments.sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))
  }

  async updateStatus(
    shipmentId: string,
    input: {status: ShipmentStatus; location?: string | null; description?: string | null},
    ctx: CommerceContext = {},
  ): Promise<Shipment> {
    this.kernel.assertCapability("shipping")
    const tenantId = this.kernel.tenantOf(ctx)
    const shipment = await scopedFind(this.adapter.shipments, shipmentId, tenantId)
    if (!shipment) throw new CommerceError(COMMERCE_ERRORS.SHIPMENT_NOT_FOUND, {shipmentId})
    const target = input.status
    if (!(target in TRANSITIONS)) {
      throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "status", value: target})
    }
    if (shipment.status === target) return shipment
    const allowed = TRANSITIONS[shipment.status]
    if (!allowed.includes(target)) {
      throw new CommerceError(COMMERCE_ERRORS.SHIPMENT_INVALID_TRANSITION, {
        shipmentId,
        from: shipment.status,
        to: target,
        allowed,
      })
    }
    const now = this.kernel.iso()
    const event: TrackingEvent = {
      at: now,
      status: target,
      location: input.location ?? null,
      description: input.description ?? null,
    }
    const patch: Partial<Shipment> = {status: target, events: [...shipment.events, event]}
    if (target === "shipped") patch.shippedAt = now
    if (target === "delivered") patch.deliveredAt = now
    if (target === "cancelled") patch.cancelledAt = now
    const updated = (await this.adapter.shipments.update(shipment.id, patch))!
    await this.kernel.audit("shipment", shipment.id, "status", "allow", ctx, {from: shipment.status, to: target})

    const order = await scopedFind(this.adapter.orders, shipment.orderId, tenantId)
    if (order && this.kernel.config.capabilities.includes("orders")) {
      if (target === "shipped" || target === "in_transit") {
        if (["confirmed", "processing"].includes(order.status)) {
          await this.kernel.orders.updateStatus(order.id, "shipped", ctx, `shipment_${target}`)
        }
      } else if (target === "delivered") {
        if (["confirmed", "processing"].includes(order.status)) {
          await this.kernel.orders.updateStatus(order.id, "shipped", ctx, "shipment_delivered")
          await this.kernel.orders.updateStatus(order.id, "delivered", ctx, "shipment_delivered")
        } else if (order.status === "shipped") {
          await this.kernel.orders.updateStatus(order.id, "delivered", ctx, "shipment_delivered")
        }
      }
    }
    if (target === "delivered") {
      await this.kernel.emit(ShipmentDelivered, {
        shipmentId: updated.id,
        orderId: updated.orderId,
        trackingNumber: updated.trackingNumber,
      }, ctx)
      if (order) {
        await this.kernel.notify("shipment.delivered", order.email, {
          orderId: order.id,
          trackingNumber: updated.trackingNumber,
        })
      }
    }
    return updated
  }

  async track(input: {trackingNumber?: string; shipmentId?: string}, ctx: CommerceContext = {}): Promise<{shipment: Shipment; events: TrackingEvent[]}> {
    this.kernel.assertCapability("shipping")
    const tenantId = this.kernel.tenantOf(ctx)
    let shipment: Shipment | null = null
    if (input.shipmentId) {
      shipment = await scopedFind(this.adapter.shipments, input.shipmentId, tenantId)
    } else if (input.trackingNumber) {
      shipment = await this.adapter.shipments.findOne({tenantId, trackingNumber: input.trackingNumber})
    } else {
      throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field: "trackingNumber", hint: "trackingNumber ou shipmentId requis."})
    }
    if (!shipment) {
      throw new CommerceError(COMMERCE_ERRORS.SHIPMENT_NOT_FOUND, {
        ...(input.shipmentId ? {shipmentId: input.shipmentId} : {trackingNumber: input.trackingNumber}),
      })
    }
    return {shipment, events: shipment.events}
  }

  async syncTracking(shipmentId: string, ctx: CommerceContext = {}): Promise<Shipment> {
    this.kernel.assertCapability("shipping")
    const tenantId = this.kernel.tenantOf(ctx)
    const shipment = await scopedFind(this.adapter.shipments, shipmentId, tenantId)
    if (!shipment) throw new CommerceError(COMMERCE_ERRORS.SHIPMENT_NOT_FOUND, {shipmentId})
    const hook = this.kernel.hooks.shipping?.sync
    if (!hook) return shipment
    let incoming: TrackingEvent[] = []
    try {
      incoming = (await hook(shipment)) ?? []
    } catch (error: any) {
      throw new CommerceError(COMMERCE_ERRORS.HOOK_FAILED, {
        hook: "shipping.sync",
        message: error?.message ? String(error.message).slice(0, 200) : undefined,
      })
    }
    let current = shipment
    for (const event of incoming) {
      const status = event.status as ShipmentStatus
      if (!(status in TRANSITIONS)) continue
      if (current.status === status) continue
      if (!TRANSITIONS[current.status].includes(status)) continue
      current = await this.updateStatus(current.id, {
        status,
        location: event.location ?? null,
        description: event.description ?? null,
      }, ctx)
    }
    return current
  }
}

export type ShippingOrderSnapshot = Order
