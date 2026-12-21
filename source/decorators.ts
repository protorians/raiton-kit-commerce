import "reflect-metadata"

const PRICED = Symbol.for("@raiton/kit-commerce:priced-fields")
const STOCKED = Symbol.for("@raiton/kit-commerce:stocked-fields")
const TAXABLE = Symbol.for("@raiton/kit-commerce:taxable-fields")

export interface PricedOptions {
  currency?: string
  minorUnits?: boolean
  description?: string
}

export interface PricedMetadata extends PricedOptions {
  property: string
}

/** Declare a property as a monetary amount in minor units. Metadata only. */
export function Priced(options: PricedOptions = {}): PropertyDecorator {
  return (target: object, propertyKey: string | symbol) => {
    if (typeof propertyKey !== "string") return
    const fields = pricedFields(target.constructor)
    fields[propertyKey] = {minorUnits: true, ...options, property: propertyKey}
    Reflect.defineMetadata(PRICED, fields, target.constructor)
  }
}

export function pricedFields(target: Function): Record<string, PricedMetadata> {
  return {...(Reflect.getMetadata(PRICED, target) ?? {})}
}

export interface StockedOptions {
  locationId?: string
  threshold?: number
  description?: string
}

export interface StockedMetadata extends StockedOptions {
  property: string
}

/** Declare a property as a stock quantity tracked by inventory. */
export function Stocked(options: StockedOptions = {}): PropertyDecorator {
  return (target: object, propertyKey: string | symbol) => {
    if (typeof propertyKey !== "string") return
    const fields = stockedFields(target.constructor)
    fields[propertyKey] = {...options, property: propertyKey}
    Reflect.defineMetadata(STOCKED, fields, target.constructor)
  }
}

export function stockedFields(target: Function): Record<string, StockedMetadata> {
  return {...(Reflect.getMetadata(STOCKED, target) ?? {})}
}

export interface TaxableOptions {
  category?: string
  exempt?: boolean
  description?: string
}

export interface TaxableMetadata extends TaxableOptions {
  property: string
}

/** Declare a property as subject to destination tax calculation. */
export function Taxable(options: TaxableOptions = {}): PropertyDecorator {
  return (target: object, propertyKey: string | symbol) => {
    if (typeof propertyKey !== "string") return
    const fields = taxableFields(target.constructor)
    fields[propertyKey] = {...options, property: propertyKey}
    Reflect.defineMetadata(TAXABLE, fields, target.constructor)
  }
}

export function taxableFields(target: Function): Record<string, TaxableMetadata> {
  return {...(Reflect.getMetadata(TAXABLE, target) ?? {})}
}
