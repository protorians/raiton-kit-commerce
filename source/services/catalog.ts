import type {KitCommerceKernel} from "../kernel.ts"
import {
  ProductPublished,
} from "../events.ts"
import {
  normalizeCurrency,
  assertNoCardData,
  assertNonEmptyString,
  assertNonNegativeInteger,
  scopedFind,
} from "./helpers.ts"
import {
  COMMERCE_ERRORS,
  CommerceError,
} from "../errors.ts"
import type {
  Category,
  CommerceCategoryInput,
  CommerceContext,
  CommerceProductInput,
  CommerceVariantInput,
  EntityStatus,
  MediaReference,
  Product,
  ProductView,
  Variant,
} from "../types.ts"

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const STATUSES: EntityStatus[] = ["draft", "active", "archived"]

function slugify(value: unknown, field: string): string {
  const slug = assertNonEmptyString(value, field).toLowerCase()
  if (!SLUG_PATTERN.test(slug)) {
    throw new CommerceError(COMMERCE_ERRORS.VALIDATION_FAILED, {field, value, hint: "Slug en minuscules, chiffres et tirets attendu."})
  }
  return slug
}

function validateMedia(media: unknown): MediaReference[] {
  if (media === undefined) return []
  if (!Array.isArray(media)) {
    throw new CommerceError(COMMERCE_ERRORS.PRODUCT_INVALID, {field: "media", hint: "Tableau de références média attendu."})
  }
  return media.map((entry: any, index) => {
    if (!entry || typeof entry !== "object") {
      throw new CommerceError(COMMERCE_ERRORS.PRODUCT_INVALID, {field: `media[${index}]`})
    }
    if (entry.data !== undefined || entry.content !== undefined || entry.base64 !== undefined) {
      throw new CommerceError(COMMERCE_ERRORS.PRODUCT_INVALID, {
        field: `media[${index}]`,
        hint: "Les médias sont des références @raiton/storage, jamais des contenus bruts.",
      })
    }
    const reference = assertNonEmptyString(entry.reference, `media[${index}].reference`)
    return {
      reference,
      alt: entry.alt ?? null,
      contentType: entry.contentType ?? null,
      position: entry.position !== undefined ? assertNonNegativeInteger(entry.position, `media[${index}].position`) : index,
    }
  })
}

export class CatalogService {
  constructor(private readonly kernel: KitCommerceKernel) {}

  private get adapter() {
    return this.kernel.adapter
  }

  private async variantsOf(product: Product): Promise<Variant[]> {
    const variants = await this.adapter.variants.findMany({productId: product.id, tenantId: product.tenantId ?? null})
    return variants.sort((left, right) => left.sku.localeCompare(right.sku))
  }

  private async view(product: Product): Promise<ProductView> {
    return {...product, variants: await this.variantsOf(product)}
  }

  async findProductRecord(id: string, ctx: CommerceContext = {}): Promise<Product> {
    this.kernel.assertCapability("catalog")
    const tenantId = this.kernel.tenantOf(ctx)
    const product = await scopedFind(this.adapter.products, id, tenantId)
    if (!product) throw new CommerceError(COMMERCE_ERRORS.PRODUCT_NOT_FOUND, {productId: id})
    return product
  }

  async findVariantRecord(id: string, ctx: CommerceContext = {}): Promise<Variant> {
    this.kernel.assertCapability("catalog")
    const tenantId = this.kernel.tenantOf(ctx)
    const variant = await scopedFind(this.adapter.variants, id, tenantId)
    if (!variant) throw new CommerceError(COMMERCE_ERRORS.VARIANT_NOT_FOUND, {variantId: id})
    return variant
  }

  private async assertCategories(categoryIds: string[], tenantId: string | null): Promise<string[]> {
    const result: string[] = []
    for (const categoryId of categoryIds) {
      const category = await scopedFind(this.adapter.categories, categoryId, tenantId)
      if (!category) throw new CommerceError(COMMERCE_ERRORS.CATEGORY_NOT_FOUND, {categoryId})
      result.push(categoryId)
    }
    return [...new Set(result)]
  }

  private async assertPublishable(product: Product, variants?: Variant[]): Promise<void> {
    const list = variants ?? await this.variantsOf(product)
    const active = list.filter(variant => variant.active && Number.isInteger(variant.price) && variant.price >= 0)
    if (active.length === 0) {
      throw new CommerceError(COMMERCE_ERRORS.PRODUCT_NOT_PUBLISHABLE, {
        productId: product.id,
        hint: "Ajoutez au moins une variante active avec un prix avant publication.",
      })
    }
  }

  private async indexProduct(product: Product): Promise<void> {
    const hook = this.kernel.hooks.search
    if (!hook?.index) return
    try {
      const variants = await this.variantsOf(product)
      await hook.index({
        id: product.id,
        type: "product",
        tenantId: product.tenantId ?? null,
        text: [product.title, product.description ?? "", product.slug, ...variants.map(variant => variant.sku)].join(" "),
        data: {slug: product.slug, status: product.status},
      })
    } catch {
      // Optional search failures never corrupt catalog writes.
    }
  }

  async createProduct(input: CommerceProductInput, ctx: CommerceContext = {}): Promise<ProductView> {
    this.kernel.assertCapability("catalog")
    assertNoCardData(input, "product")
    const tenantId = this.kernel.tenantOf(ctx)
    const slug = slugify(input.slug, "slug")
    const title = assertNonEmptyString(input.title, "title")
    const status = (input.status ?? "draft") as EntityStatus
    if (!STATUSES.includes(status)) {
      throw new CommerceError(COMMERCE_ERRORS.PRODUCT_INVALID, {field: "status", value: status})
    }
    if (status === "active") {
      throw new CommerceError(COMMERCE_ERRORS.PRODUCT_NOT_PUBLISHABLE, {
        hint: "Créez le produit en brouillon, ajoutez une variante active puis publiez-le.",
      })
    }
    const existing = await this.adapter.products.findOne({tenantId, slug})
    if (existing) throw new CommerceError(COMMERCE_ERRORS.PRODUCT_CONFLICT, {slug})
    const productCount = await this.adapter.products.count({tenantId})
    if (productCount >= this.kernel.config.quotas.maxProducts) {
      throw new CommerceError(COMMERCE_ERRORS.QUOTA_EXCEEDED, {
        dimension: "products",
        limit: this.kernel.config.quotas.maxProducts,
        current: productCount,
      })
    }
    const categoryIds = await this.assertCategories(input.categoryIds ?? [], tenantId)
    const media = validateMedia(input.media)
    const created = await this.adapter.products.create({
      tenantId,
      slug,
      title,
      description: input.description ?? null,
      status,
      categoryIds,
      attributes: input.attributes ?? {},
      media,
      metadata: input.metadata,
    })
    await this.kernel.audit("product", created.id, "create", "allow", ctx, {slug, status})
    await this.indexProduct(created)
    return this.view(created)
  }

  async updateProduct(
    id: string,
    patch: Partial<CommerceProductInput>,
    ctx: CommerceContext = {},
  ): Promise<ProductView> {
    const current = await this.findProductRecord(id, ctx)
    assertNoCardData(patch, "product")
    const tenantId = this.kernel.tenantOf(ctx)
    const next: Partial<Product> = {}
    if (patch.slug !== undefined) {
      const slug = slugify(patch.slug, "slug")
      if (slug !== current.slug) {
        const conflict = await this.adapter.products.findOne({tenantId, slug})
        if (conflict && conflict.id !== current.id) throw new CommerceError(COMMERCE_ERRORS.PRODUCT_CONFLICT, {slug})
      }
      next.slug = slug
    }
    if (patch.title !== undefined) next.title = assertNonEmptyString(patch.title, "title")
    if (patch.description !== undefined) next.description = patch.description
    if (patch.categoryIds !== undefined) next.categoryIds = await this.assertCategories(patch.categoryIds, tenantId)
    if (patch.attributes !== undefined) next.attributes = patch.attributes
    if (patch.media !== undefined) next.media = validateMedia(patch.media)
    if (patch.metadata !== undefined) next.metadata = patch.metadata
    if (patch.status !== undefined) {
      if (!STATUSES.includes(patch.status)) {
        throw new CommerceError(COMMERCE_ERRORS.PRODUCT_INVALID, {field: "status", value: patch.status})
      }
      if (patch.status === "active" && current.status !== "active") {
        await this.assertPublishable({...current, ...next})
      }
      next.status = patch.status
    }
    const updated = await this.adapter.products.update(current.id, next)
    if (!updated) throw new CommerceError(COMMERCE_ERRORS.PRODUCT_NOT_FOUND, {productId: id})
    await this.kernel.audit("product", updated.id, "update", "allow", ctx, {fields: Object.keys(next)})
    if (patch.status === "active" && current.status !== "active") {
      const variants = await this.variantsOf(updated)
      await this.kernel.emit(ProductPublished, {productId: updated.id, slug: updated.slug, variantCount: variants.length}, ctx)
    }
    await this.indexProduct(updated)
    return this.view(updated)
  }

  async publishProduct(id: string, ctx: CommerceContext = {}): Promise<ProductView> {
    const product = await this.findProductRecord(id, ctx)
    await this.assertPublishable(product)
    if (product.status === "active") return this.view(product)
    const updated = await this.adapter.products.update(product.id, {status: "active"})
    if (!updated) throw new CommerceError(COMMERCE_ERRORS.PRODUCT_NOT_FOUND, {productId: id})
    const variants = await this.variantsOf(updated)
    await this.kernel.emit(ProductPublished, {productId: updated.id, slug: updated.slug, variantCount: variants.length}, ctx)
    await this.kernel.audit("product", updated.id, "publish", "allow", ctx, {slug: updated.slug})
    await this.indexProduct(updated)
    return this.view(updated)
  }

  async getProduct(id: string, ctx: CommerceContext = {}): Promise<ProductView> {
    return this.view(await this.findProductRecord(id, ctx))
  }

  async getProductBySlug(slug: string, ctx: CommerceContext = {}): Promise<ProductView> {
    this.kernel.assertCapability("catalog")
    const tenantId = this.kernel.tenantOf(ctx)
    const product = await this.adapter.products.findOne({tenantId, slug: slug.trim().toLowerCase()})
    if (!product) throw new CommerceError(COMMERCE_ERRORS.PRODUCT_NOT_FOUND, {slug})
    return this.view(product)
  }

  async listProducts(
    filters: {status?: EntityStatus; categoryId?: string; search?: string; limit?: number; offset?: number} = {},
    ctx: CommerceContext = {},
  ): Promise<ProductView[]> {
    this.kernel.assertCapability("catalog")
    const tenantId = this.kernel.tenantOf(ctx)
    const where: Partial<Product> = {tenantId}
    if (filters.status) where.status = filters.status
    let products = await this.adapter.products.findMany(where)
    if (filters.categoryId) {
      products = products.filter(product => product.categoryIds.includes(filters.categoryId!))
    }
    if (filters.search?.trim()) {
      const text = filters.search.trim().toLowerCase()
      const hook = this.kernel.hooks.search
      if (hook?.query) {
        try {
          const result = await hook.query({text, tenantId, limit: filters.limit ?? 100})
          const ids = new Set((result?.items ?? []).map((item: any) => typeof item === "string" ? item : item?.id))
          if (ids.size > 0) products = products.filter(product => ids.has(product.id))
        } catch {
          // Fall back to local search when the optional hook is unavailable.
        }
      }
      if (!hook?.query) {
        products = products.filter(product =>
          [product.title, product.slug, product.description ?? ""].some(value => value.toLowerCase().includes(text)),
        )
      }
      if (products.length === 0 && hook?.query) {
        // A hook may return no result for a local title that still matches.
        const local = (await this.adapter.products.findMany(where)).filter(product =>
          [product.title, product.slug, product.description ?? ""].some(value => value.toLowerCase().includes(text)),
        )
        products = local
      }
    }
    products = products.sort((left, right) => left.title.localeCompare(right.title) || left.id.localeCompare(right.id))
    const offset = Math.max(0, filters.offset ?? 0)
    const limit = filters.limit === undefined ? products.length : Math.max(0, filters.limit)
    const page = products.slice(offset, offset + limit)
    return Promise.all(page.map(product => this.view(product)))
  }

  private async validateVariantInput(input: CommerceVariantInput, tenantId: string | null, existingId?: string): Promise<{
    sku: string
    price: number
    currency: string
    active: boolean
    weightGrams: number | null
  }> {
    const sku = assertNonEmptyString(input.sku, "sku")
    const duplicate = (await this.adapter.variants.findMany({tenantId}))
      .find(variant => variant.sku.toLowerCase() === sku.toLowerCase() && variant.id !== existingId)
    if (duplicate) {
      throw new CommerceError(COMMERCE_ERRORS.VARIANT_CONFLICT, {sku, variantId: duplicate.id})
    }
    const price = assertNonNegativeInteger(input.price, "price")
    const currency = normalizeCurrency(input.currency ?? this.kernel.config.currency, "currency")
    const active = input.active ?? true
    if (typeof active !== "boolean") {
      throw new CommerceError(COMMERCE_ERRORS.VARIANT_INVALID, {field: "active", value: active})
    }
    const weightGrams = input.weightGrams === undefined
      ? null
      : assertNonNegativeInteger(input.weightGrams, "weightGrams")
    return {sku, price, currency, active, weightGrams}
  }

  async createVariant(
    productId: string,
    input: CommerceVariantInput,
    ctx: CommerceContext = {},
  ): Promise<Variant> {
    const product = await this.findProductRecord(productId, ctx)
    assertNoCardData(input, "variant")
    const tenantId = this.kernel.tenantOf(ctx)
    const validated = await this.validateVariantInput(input, tenantId)
    const variant = await this.adapter.variants.create({
      tenantId,
      productId: product.id,
      sku: validated.sku,
      title: input.title ?? null,
      price: validated.price,
      currency: validated.currency,
      attributes: input.attributes ?? {},
      barcode: input.barcode ?? null,
      active: validated.active,
      weightGrams: validated.weightGrams ?? undefined,
    })
    await this.kernel.audit("variant", variant.id, "create", "allow", ctx, {productId: product.id, sku: variant.sku})
    if (product.status === "active") await this.indexProduct(product)
    return variant
  }

  async updateVariant(
    id: string,
    patch: Partial<CommerceVariantInput>,
    ctx: CommerceContext = {},
  ): Promise<Variant> {
    const current = await this.findVariantRecord(id, ctx)
    assertNoCardData(patch, "variant")
    const tenantId = this.kernel.tenantOf(ctx)
    const next: Partial<Variant> = {}
    if (patch.sku !== undefined) {
      const sku = assertNonEmptyString(patch.sku, "sku")
      const duplicate = (await this.adapter.variants.findMany({tenantId}))
        .find(variant => variant.sku.toLowerCase() === sku.toLowerCase() && variant.id !== current.id)
      if (duplicate) throw new CommerceError(COMMERCE_ERRORS.VARIANT_CONFLICT, {sku, variantId: duplicate.id})
      next.sku = sku
    }
    if (patch.price !== undefined) next.price = assertNonNegativeInteger(patch.price, "price")
    if (patch.currency !== undefined) next.currency = normalizeCurrency(patch.currency, "currency")
    if (patch.title !== undefined) next.title = patch.title
    if (patch.attributes !== undefined) next.attributes = patch.attributes
    if (patch.barcode !== undefined) next.barcode = patch.barcode
    if (patch.active !== undefined) {
      if (typeof patch.active !== "boolean") {
        throw new CommerceError(COMMERCE_ERRORS.VARIANT_INVALID, {field: "active", value: patch.active})
      }
      next.active = patch.active
    }
    if (patch.weightGrams !== undefined) next.weightGrams = assertNonNegativeInteger(patch.weightGrams, "weightGrams")
    const product = await scopedFind(this.adapter.products, current.productId, tenantId)
    if (product && product.status === "active" && next.active === false) {
      const others = (await this.variantsOf(product)).filter(variant => variant.id !== current.id && variant.active)
      if (others.length === 0) {
        throw new CommerceError(COMMERCE_ERRORS.PRODUCT_NOT_PUBLISHABLE, {
          productId: product.id,
          hint: "Un produit publié doit conserver au moins une variante active.",
        })
      }
    }
    const updated = await this.adapter.variants.update(current.id, next)
    if (!updated) throw new CommerceError(COMMERCE_ERRORS.VARIANT_NOT_FOUND, {variantId: id})
    await this.kernel.audit("variant", updated.id, "update", "allow", ctx, {fields: Object.keys(next)})
    if (product?.status === "active") await this.indexProduct(product)
    return updated
  }

  async getVariant(id: string, ctx: CommerceContext = {}): Promise<Variant> {
    return this.findVariantRecord(id, ctx)
  }

  async listVariants(
    filters: {productId?: string; active?: boolean; sku?: string; limit?: number; offset?: number} = {},
    ctx: CommerceContext = {},
  ): Promise<Variant[]> {
    this.kernel.assertCapability("catalog")
    const tenantId = this.kernel.tenantOf(ctx)
    const where: Partial<Variant> = {tenantId}
    if (filters.productId) where.productId = filters.productId
    if (filters.active !== undefined) where.active = filters.active
    let variants = await this.adapter.variants.findMany(where)
    if (filters.sku) variants = variants.filter(variant => variant.sku.toLowerCase() === filters.sku!.toLowerCase())
    variants = variants.sort((left, right) => left.sku.localeCompare(right.sku))
    const offset = Math.max(0, filters.offset ?? 0)
    const limit = filters.limit === undefined ? variants.length : Math.max(0, filters.limit)
    return variants.slice(offset, offset + limit)
  }

  async createCategory(input: CommerceCategoryInput, ctx: CommerceContext = {}): Promise<Category> {
    this.kernel.assertCapability("catalog")
    const tenantId = this.kernel.tenantOf(ctx)
    const name = assertNonEmptyString(input.name, "name")
    const slug = slugify(input.slug, "slug")
    const existing = await this.adapter.categories.findOne({tenantId, slug})
    if (existing) throw new CommerceError(COMMERCE_ERRORS.CATEGORY_CONFLICT, {slug})
    const parentId = input.parentId ?? null
    if (parentId) {
      const parent = await scopedFind(this.adapter.categories, parentId, tenantId)
      if (!parent) throw new CommerceError(COMMERCE_ERRORS.CATEGORY_NOT_FOUND, {categoryId: parentId})
    }
    const position = input.position === undefined ? 0 : assertNonNegativeInteger(input.position, "position")
    const category = await this.adapter.categories.create({
      tenantId,
      name,
      slug,
      description: input.description ?? null,
      parentId,
      position,
      active: input.active ?? true,
    })
    await this.kernel.audit("category", category.id, "create", "allow", ctx, {slug})
    return category
  }

  async updateCategory(
    id: string,
    patch: Partial<CommerceCategoryInput>,
    ctx: CommerceContext = {},
  ): Promise<Category> {
    this.kernel.assertCapability("catalog")
    const tenantId = this.kernel.tenantOf(ctx)
    const current = await scopedFind(this.adapter.categories, id, tenantId)
    if (!current) throw new CommerceError(COMMERCE_ERRORS.CATEGORY_NOT_FOUND, {categoryId: id})
    const next: Partial<Category> = {}
    if (patch.name !== undefined) next.name = assertNonEmptyString(patch.name, "name")
    if (patch.slug !== undefined) {
      const slug = slugify(patch.slug, "slug")
      if (slug !== current.slug) {
        const conflict = await this.adapter.categories.findOne({tenantId, slug})
        if (conflict && conflict.id !== current.id) throw new CommerceError(COMMERCE_ERRORS.CATEGORY_CONFLICT, {slug})
      }
      next.slug = slug
    }
    if (patch.description !== undefined) next.description = patch.description
    if (patch.position !== undefined) next.position = assertNonNegativeInteger(patch.position, "position")
    if (patch.active !== undefined) next.active = patch.active
    if (patch.parentId !== undefined) {
      const parentId = patch.parentId
      if (parentId) {
        if (parentId === id) throw new CommerceError(COMMERCE_ERRORS.CATEGORY_CYCLE, {categoryId: id})
        let cursor: string | null | undefined = parentId
        const seen = new Set<string>()
        while (cursor) {
          if (seen.has(cursor) || cursor === id) {
            throw new CommerceError(COMMERCE_ERRORS.CATEGORY_CYCLE, {categoryId: id, parentId})
          }
          seen.add(cursor)
          const parent: Category | null = await scopedFind<Category>(this.adapter.categories, cursor, tenantId)
          if (!parent) throw new CommerceError(COMMERCE_ERRORS.CATEGORY_NOT_FOUND, {categoryId: cursor})
          cursor = parent.parentId ?? null
        }
      }
      next.parentId = parentId
    }
    const updated = await this.adapter.categories.update(current.id, next)
    if (!updated) throw new CommerceError(COMMERCE_ERRORS.CATEGORY_NOT_FOUND, {categoryId: id})
    await this.kernel.audit("category", updated.id, "update", "allow", ctx, {fields: Object.keys(next)})
    return updated
  }

  async getCategory(id: string, ctx: CommerceContext = {}): Promise<Category> {
    this.kernel.assertCapability("catalog")
    const tenantId = this.kernel.tenantOf(ctx)
    const category = await scopedFind(this.adapter.categories, id, tenantId)
    if (!category) throw new CommerceError(COMMERCE_ERRORS.CATEGORY_NOT_FOUND, {categoryId: id})
    return category
  }

  async listCategories(filters: {parentId?: string | null; active?: boolean} = {}, ctx: CommerceContext = {}): Promise<Category[]> {
    this.kernel.assertCapability("catalog")
    const tenantId = this.kernel.tenantOf(ctx)
    const where: Partial<Category> = {tenantId}
    if (filters.parentId !== undefined) where.parentId = filters.parentId
    if (filters.active !== undefined) where.active = filters.active
    const categories = await this.adapter.categories.findMany(where)
    return categories.sort((left, right) => left.position - right.position || left.name.localeCompare(right.name))
  }

  /**
   * Upload a product media through the optional storage hook. Only the
   * returned storage reference is persisted in commerce collections.
   */
  async uploadMedia(
    productId: string,
    input: {fileName?: string; contentType?: string; data?: unknown},
    ctx: CommerceContext = {},
  ): Promise<MediaReference> {
    const product = await this.findProductRecord(productId, ctx)
    const hook = this.kernel.hooks.storage
    if (!hook?.put) {
      throw new CommerceError(COMMERCE_ERRORS.HOOK_FAILED, {
        hook: "storage.put",
        hint: "Branchez @raiton/storage via hooks.storage.put pour téléverser des médias.",
      })
    }
    const key = `products/${product.id}/${input.fileName ?? crypto.randomUUID()}`
    const result = await hook.put({key, contentType: input.contentType, data: input.data})
    if (!result || typeof result.reference !== "string" || !result.reference) {
      throw new CommerceError(COMMERCE_ERRORS.HOOK_FAILED, {hook: "storage.put", hint: "Référence de stockage manquante."})
    }
    const media: MediaReference = {
      reference: result.reference,
      alt: null,
      contentType: input.contentType ?? null,
      position: product.media.length,
    }
    const updated = await this.adapter.products.update(product.id, {media: [...product.media, media]})
    if (!updated) throw new CommerceError(COMMERCE_ERRORS.PRODUCT_NOT_FOUND, {productId: productId})
    await this.kernel.audit("product", product.id, "media.upload", "allow", ctx, {reference: result.reference})
    return media
  }
}
