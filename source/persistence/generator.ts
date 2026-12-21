import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import {
  CANONICAL_ENTITIES,
  DEFAULT_ARTIFACTS,
  GENERATOR_VERSION,
  MODEL_VERSION,
  entityForCapabilities,
  type CanonicalEntity,
  type CanonicalField,
  type EntityArtifact,
  type FieldType,
  type GeneratedFilePlan,
  type GenerationOptions,
  type GenerationPlan,
} from "./model.ts"
import {MANIFEST_FILE, resolveCapabilities} from "../config.ts"
import {COMMERCE_ERRORS, CommerceError} from "../errors.ts"

export {MANIFEST_FILE}

const GENERATED_START = "/* @raiton/kit-commerce-generated:start */"
const GENERATED_END = "/* @raiton/kit-commerce-generated:end */"
const EXTENSION_START = "// @raiton/kit-commerce-extension:start"
const EXTENSION_END = "// @raiton/kit-commerce-extension:end"

export type Dialect = GenerationOptions["dialect"]
export type Orm = GenerationOptions["orm"]

const SQL_TYPES: Record<Dialect, Record<FieldType, string>> = {
  postgres: {
    uuid: "uuid",
    string: "varchar(255)",
    text: "text",
    integer: "integer",
    number: "numeric",
    boolean: "boolean",
    timestamp: "timestamptz",
    json: "jsonb",
    enum: "varchar(64)",
  },
  mysql: {
    uuid: "char(36)",
    string: "varchar(255)",
    text: "text",
    integer: "int",
    number: "decimal(18,4)",
    boolean: "boolean",
    timestamp: "datetime(3)",
    json: "json",
    enum: "varchar(64)",
  },
  sqlite: {
    uuid: "text",
    string: "text",
    text: "text",
    integer: "integer",
    number: "real",
    boolean: "integer",
    timestamp: "text",
    json: "text",
    enum: "text",
  },
}

function quote(dialect: Dialect, identifier: string): string {
  return dialect === "mysql" ? `\`${identifier}\`` : `"${identifier}"`
}

function snake(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^a-zA-Z0-9]+/g, "_").toLowerCase()
}

function camel(value: string): string {
  return snake(value).replace(/_([a-z])/g, (_, char: string) => char.toUpperCase())
}

export function tableName(entity: CanonicalEntity, prefix = "commerce_"): string {
  return `${prefix}${entity.table}`
}

/** Multi-dialect DDL for the canonical commerce entities of active capabilities. */
export function generateSql(
  dialect: Dialect,
  capabilities?: string[],
  prefix = "commerce_",
): string {
  if (!SQL_TYPES[dialect]) {
    throw new CommerceError(COMMERCE_ERRORS.CONFIG_INVALID, {field: "dialect", value: dialect})
  }
  const resolved = capabilities ? resolveCapabilities(capabilities) : [...new Set(CANONICAL_ENTITIES.map(entity => entity.capability))]
  const entities = entityForCapabilities(resolved)
  const statements: string[] = []
  for (const entity of entities) {
    const table = tableName(entity, prefix)
    const columns = entity.fields.map(field => {
      const parts = [quote(dialect, field.name), SQL_TYPES[dialect][field.type]]
      if (field.name === "id") parts.push("PRIMARY KEY")
      if (!field.nullable && field.name !== "id") parts.push("NOT NULL")
      if (field.unique && field.name !== "id") parts.push("UNIQUE")
      if (dialect === "postgres" && field.type === "timestamp" && (field.name === "created_at" || field.name === "updated_at")) {
        parts.push("DEFAULT now()")
      }
      return `  ${parts.join(" ")}`
    })
    statements.push(`CREATE TABLE IF NOT EXISTS ${quote(dialect, table)} (\n${columns.join(",\n")}\n);`)
    for (const field of entity.fields.filter(field => field.index && field.name !== "id")) {
      statements.push(`CREATE INDEX IF NOT EXISTS ${quote(dialect, `idx_${table}_${field.name}`)} ON ${quote(dialect, table)} (${quote(dialect, field.name)});`)
      }
  }
  return `${statements.join("\n\n")}\n`
}

export interface PersistenceManifest {
  schemaVersion: number
  generatorVersion: string
  orm: GenerationOptions["orm"]
  dialect: GenerationOptions["dialect"]
  tablePrefix: string
  tenantStrategy: string
  capabilities: string[]
  entities: Array<{
    name: string
    table: string
    artifacts: EntityArtifact[]
    files: Array<{path: string; hash: string}>
  }>
  generatedAt: string
}

export interface ManifestReadResult {
  manifest: PersistenceManifest | null
  error?: string
}

function sha256(value: string): string {
  return `sha256:${crypto.createHash("sha256").update(value).digest("hex")}`
}

function typeScriptType(field: CanonicalField): string {
  switch (field.type) {
    case "integer":
    case "number": return "number"
    case "boolean": return "boolean"
    case "json": return "unknown"
    default: return "string"
  }
}

function header(entity: CanonicalEntity, artifact: EntityArtifact, options: GenerationOptions): string {
  return [
    "/**",
    " * @raiton/kit-commerce-generated",
    ` * artifact: ${artifact}`,
    ` * entity: ${entity.name}`,
    ` * capability: ${entity.capability}`,
    ` * orm: ${options.orm}`,
    ` * dialect: ${options.dialect}`,
    ` * schema-version: ${MODEL_VERSION}`,
    ` * generator-version: ${GENERATOR_VERSION}`,
    " */",
  ].join("\n")
}

function wrap(content: string): string {
  return `${content}\n${GENERATED_START}\n${EXTENSION_START}\n// Zone d'extension conservée lors des régénérations.\n${EXTENSION_END}\n${GENERATED_END}\n`
}

function prismaModel(entity: CanonicalEntity, options: GenerationOptions): string {
  const lines = [`model ${entity.name} {`]
  for (const field of entity.fields) {
    const type = field.type === "json" ? "Json"
      : field.type === "boolean" ? "Boolean"
        : field.type === "timestamp" ? "DateTime"
          : field.type === "number" ? "Decimal"
            : field.type === "integer" ? "Int" : "String"
    const attrs: string[] = []
    if (field.name === "id") attrs.push("@id", "@default(uuid())")
    if (field.unique) attrs.push("@unique")
    if (field.index) attrs.push("@index")
    const attr = attrs.length ? ` ${attrs.join(" ")}` : ""
    lines.push(`  ${camel(field.name)} ${type}${field.nullable ? "?" : ""}${attr}`)
  }
  lines.push(`  @@map("${options.tablePrefix ?? "commerce_"}${entity.table}")`)
  if (entity.constraints.length) lines.push(`  // constraints: ${entity.constraints.join(", ")}`)
  lines.push("}")
  return lines.join("\n")
}

function schemaBody(entity: CanonicalEntity, options: GenerationOptions): string {
  if (options.orm === "prisma") return prismaModel(entity, options)
  const dialect = options.dialect
  const columns = entity.fields.map(field =>
    `  ${field.name}: {type: "${SQL_TYPES[dialect][field.type]}"${field.nullable ? ", nullable: true" : ""}${field.unique ? ", unique: true" : ""}${field.reference ? `, references: "${field.reference}"` : ""}}`,
  ).join(",\n")
  return [
    `// Schema fragment for ${entity.name} (${options.orm}/${dialect}).`,
    `export const table = "${options.tablePrefix ?? "commerce_"}${entity.table}"`,
    "export const columns = {",
    columns,
    "}",
    `export const constraints = ${JSON.stringify(entity.constraints, null, 2)}`,
    `export const indexes = ${JSON.stringify(entity.indexes, null, 2)}`,
  ].join("\n")
}

function modelBody(entity: CanonicalEntity): string {
  const fields = entity.fields.map(field =>
    `  ${camel(field.name)}${field.nullable ? "?" : ""}: ${typeScriptType(field)}`,
  ).join("\n")
  return `export interface ${entity.name}Record {\n${fields}\n}`
}

function repositoryBody(entity: CanonicalEntity): string {
  const type = `${entity.name}Record`
  return [
    `import type {${type}} from "./model.ts"`,
    "",
    `export interface ${entity.name}Repository {`,
    `  findById(id: string): Promise<${type} | null>`,
    `  findOne(where: Partial<${type}>): Promise<${type} | null>`,
    `  findMany(where?: Partial<${type}>): Promise<${type}[]>`,
    `  create(data: Omit<${type}, "id" | "createdAt" | "updatedAt">): Promise<${type}>`,
    `  update(id: string, patch: Partial<${type}>): Promise<${type} | null>`,
    `  delete(id: string): Promise<boolean>`,
    `}`,
  ].join("\n")
}

function migrationBody(entity: CanonicalEntity, options: GenerationOptions): string {
  const table = `${options.tablePrefix ?? "commerce_"}${entity.table}`
  const columns = entity.fields.map(field => {
    const sql = SQL_TYPES[options.dialect][field.type]
    return `  ${field.name} ${sql}${field.name === "id" ? " PRIMARY KEY" : ""}${field.nullable ? "" : " NOT NULL"}${field.unique && field.name !== "id" ? " UNIQUE" : ""}`
  }).join(",\n")
  return `-- Migration for ${entity.name} (${options.orm}/${options.dialect})\nCREATE TABLE IF NOT EXISTS ${table} (\n${columns}\n);`
}

function adapterBody(entities: CanonicalEntity[], options: GenerationOptions): string {
  const names = entities.map(entity => entity.name).join(", ")
  const orm = options.orm
  const comment = orm === "prisma"
    ? "Bind each repository to your Prisma client."
    : orm === "drizzle"
      ? "Bind each repository to your Drizzle db instance."
      : orm === "typeorm"
        ? "Bind each repository to your TypeORM DataSource."
        : orm === "kysely"
          ? "Bind each repository to your Kysely instance."
          : orm === "sequelize"
            ? "Bind each repository to your Sequelize instance."
            : "Bind each repository to your ORM client."
  return [
    `/** Generated KitCommerceAdapter skeleton for ${orm}. ${comment} */`,
    `// Entities: ${names}`,
    "export function createCommerceAdapter(db: any) {",
    "  if (!db || typeof db.transaction !== \"function\") {",
    "    throw new Error(\"Un client transactionnel est requis pour l'adaptateur @raiton/kit-commerce.\")",
    "  }",
    "  const repository = (name: string) => ({",
    "    findById: () => Promise.reject(new Error(`${name}.findById non implémenté`)),",
    "    findOne: () => Promise.reject(new Error(`${name}.findOne non implémenté`)),",
    "    findMany: () => Promise.reject(new Error(`${name}.findMany non implémenté`)),",
    "    count: () => Promise.reject(new Error(`${name}.count non implémenté`)),",
    "    create: () => Promise.reject(new Error(`${name}.create non implémenté`)),",
    "    update: () => Promise.reject(new Error(`${name}.update non implémenté`)),",
    "    delete: () => Promise.reject(new Error(`${name}.delete non implémenté`)),",
    "    clear: () => Promise.reject(new Error(`${name}.clear non implémenté`)),",
    "  })",
    "  return {",
    `    name: "${orm}",`,
    "    version: \"0.1.0\",",
    "    capabilities: [\"foundation\", \"catalog\", \"cart\", \"checkout\", \"orders\", \"inventory\", \"shipping\", \"returns\", \"promotions\", \"taxes\"],",
    "    products: repository(\"products\"),",
    "    variants: repository(\"variants\"),",
    "    categories: repository(\"categories\"),",
    "    carts: repository(\"carts\"),",
    "    cartLines: repository(\"cartLines\"),",
    "    orders: repository(\"orders\"),",
    "    orderLines: repository(\"orderLines\"),",
    "    inventory: repository(\"inventory\"),",
    "    reservations: repository(\"reservations\"),",
    "    shipments: repository(\"shipments\"),",
    "    shippingOptions: repository(\"shippingOptions\"),",
    "    returns: repository(\"returns\"),",
    "    creditNotes: repository(\"creditNotes\"),",
    "    promotions: repository(\"promotions\"),",
    "    taxRules: repository(\"taxRules\"),",
    "    checkouts: repository(\"checkouts\"),",
    "    audits: repository(\"audits\"),",
    "    transaction: (fn: any) => db.transaction(fn),",
    "  } as any",
    "}",
  ].join("\n")
}

function baseDirectory(options: GenerationOptions): string {
  const directory = (options as any).directory ?? "source/commerce"
  return path.join(directory, "persistence", options.orm)
}

function filePath(entity: CanonicalEntity, artifact: EntityArtifact, options: GenerationOptions): string {
  const base = baseDirectory(options)
  const file = snake(entity.name)
  switch (artifact) {
    case "schema": return path.join(base, "schema", `${file}.ts`)
    case "model": return path.join(base, "model", `${file}.ts`)
    case "repository": return path.join(base, "repositories", `${file}.repository.ts`)
    case "migration": return path.join(base, "migrations", `${file}.ts`)
    case "adapter": return path.join(base, "adapter.ts")
  }
}

function contentFor(
  entity: CanonicalEntity,
  artifact: EntityArtifact,
  options: GenerationOptions,
  entities: CanonicalEntity[],
): string {
  const head = header(entity, artifact, options)
  switch (artifact) {
    case "schema": return wrap(`${head}\n${schemaBody(entity, options)}`)
    case "model": return wrap(`${head}\n${modelBody(entity)}`)
    case "repository": return wrap(`${head}\n${repositoryBody(entity)}`)
    case "migration": return wrap(`${head}\n${migrationBody(entity, options)}`)
    case "adapter": return wrap(`${head}\n${adapterBody(entities, options)}`)
  }
}

export function generationCatalog(capabilities?: string[], entityName?: string): Array<{
  capability: string
  entities: Array<{name: string; table: string; artifacts: EntityArtifact[]; dependencies: string[]}>
}> {
  const resolved = resolveCapabilities(capabilities ?? ["foundation", "catalog", "cart", "checkout", "orders", "inventory", "shipping", "returns", "promotions", "taxes"])
  let entities = entityForCapabilities(resolved)
  if (entityName) entities = entities.filter(entity => entity.name === entityName)
  const groups = new Map<string, Array<{name: string; table: string; artifacts: EntityArtifact[]; dependencies: string[]}>>()
  for (const entity of entities) {
    const list = groups.get(entity.capability) ?? []
    list.push({name: entity.name, table: entity.table, artifacts: [...DEFAULT_ARTIFACTS], dependencies: [...entity.dependencies]})
    groups.set(entity.capability, list)
  }
  return [...groups.entries()].map(([capability, list]) => ({capability, entities: list}))
}

export function buildPlan(options: GenerationOptions): GenerationPlan {
  const capabilities = resolveCapabilities(options.capabilities ?? ["foundation"])
  let entities = entityForCapabilities(capabilities)
  if (options.entities?.length) {
    const wanted = new Set(options.entities)
    entities = entities.filter(entity => wanted.has(entity.name))
  }
  const artifacts = options.artifacts?.length ? options.artifacts : DEFAULT_ARTIFACTS
  const tablePrefix = options.tablePrefix ?? "commerce_"
  const files: GeneratedFilePlan[] = []
  const seenAdapter = new Set<string>()
  for (const entity of entities) {
    for (const artifact of artifacts) {
      if (artifact === "adapter") {
        const relative = filePath(entity, artifact, options)
        if (seenAdapter.has(relative)) continue
        seenAdapter.add(relative)
      }
      const content = contentFor(entity, artifact, {...options, tablePrefix}, entities)
      files.push({
        path: filePath(entity, artifact, {...options, tablePrefix}),
        artifact,
        capability: entity.capability,
        entity: entity.name,
        content,
        hash: sha256(content),
        status: "create",
      })
    }
  }
  return {
    orm: options.orm,
    dialect: options.dialect,
    tablePrefix,
    capabilities,
    entities: entities.map(entity => entity.name),
    files,
  }
}

function mergeExtension(existing: string, next: string): string {
  const start = existing.indexOf(EXTENSION_START)
  const end = existing.indexOf(EXTENSION_END)
  if (start < 0 || end < 0 || end < start) return next
  const zone = existing.slice(start, end + EXTENSION_END.length)
  const nextStart = next.indexOf(EXTENSION_START)
  const nextEnd = next.indexOf(EXTENSION_END)
  if (nextStart < 0 || nextEnd < 0) return next
  return `${next.slice(0, nextStart)}${zone}${next.slice(nextEnd + EXTENSION_END.length)}`
}

export function applyPlan(
  options: GenerationOptions,
  plan: GenerationPlan,
  dryRun = false,
): {applied: Array<{path: string; artifact: EntityArtifact}>; conflicts: Array<{path: string; reason: string}>} {
  const applied: Array<{path: string; artifact: EntityArtifact}> = []
  const conflicts: Array<{path: string; reason: string}> = []
  const manifestEntities = new Map<string, PersistenceManifest["entities"][number]>()
  for (const file of plan.files) {
    const absolute = path.join(options.workdir, file.path)
    const existing = fs.existsSync(absolute) ? fs.readFileSync(absolute, "utf-8") : null
    let content = file.content
    if (existing !== null) {
      if (!existing.includes("@raiton/kit-commerce-generated")) {
        conflicts.push({path: file.path, reason: "Fichier non marqué comme généré."})
        file.status = "conflict"
        continue
      }
      if (options.mode === "create") {
        file.status = "conflict"
        conflicts.push({path: file.path, reason: "Le fichier existe déjà."})
        continue
      }
      content = mergeExtension(existing, content)
      file.status = "update"
    } else {
      file.status = "create"
    }
    if (!dryRun) {
      fs.mkdirSync(path.dirname(absolute), {recursive: true})
      fs.writeFileSync(absolute, content, "utf-8")
    }
    applied.push({path: file.path, artifact: file.artifact})
    const entry = manifestEntities.get(file.entity) ?? {
      name: file.entity,
      table: `${plan.tablePrefix}${snake(file.entity)}`,
      artifacts: [],
      files: [],
    }
    if (!entry.artifacts.includes(file.artifact)) entry.artifacts.push(file.artifact)
    entry.files.push({path: file.path, hash: file.hash})
    manifestEntities.set(file.entity, entry)
  }
  if (!dryRun) {
    const manifest: PersistenceManifest = {
      schemaVersion: MODEL_VERSION,
      generatorVersion: GENERATOR_VERSION,
      orm: plan.orm,
      dialect: plan.dialect,
      tablePrefix: plan.tablePrefix,
      tenantStrategy: options.tenantStrategy ?? "row",
      capabilities: plan.capabilities,
      entities: [...manifestEntities.values()],
      generatedAt: new Date().toISOString(),
    }
    fs.mkdirSync(path.dirname(path.join(options.workdir, MANIFEST_FILE)), {recursive: true})
    fs.writeFileSync(path.join(options.workdir, MANIFEST_FILE), JSON.stringify(manifest, null, 2) + "\n", "utf-8")
  }
  return {applied, conflicts}
}

export function readManifest(workdir: string): ManifestReadResult {
  const file = path.join(workdir, MANIFEST_FILE)
  if (!fs.existsSync(file)) return {manifest: null}
  try {
    return {manifest: JSON.parse(fs.readFileSync(file, "utf-8")) as PersistenceManifest}
  } catch (error: any) {
    return {manifest: null, error: error?.message ?? String(error)}
  }
}

export function checkAgainstManifest(workdir: string, orm: string): void {
  const {manifest, error} = readManifest(workdir)
  if (error) {
    throw new CommerceError(COMMERCE_ERRORS.CONFIG_INVALID, {manifest: MANIFEST_FILE, message: error})
  }
  if (manifest && manifest.orm !== orm) {
    throw new CommerceError(COMMERCE_ERRORS.CONFIG_INVALID, {
      field: "persistence.orm",
      configured: orm,
      manifest: manifest.orm,
      hint: "Alignez la configuration et le manifeste de persistance.",
    })
  }
}

export interface SimplePersistencePlan {
  orm: Orm
  dialect: Dialect
  directory: string
  tablePrefix: string
  capabilities: string[]
  entities: string[]
  sql: string
  files: Record<string, string>
}

/** Plan SQL and adapter skeleton files for a simple persistence bootstrap. */
export function planPersistence(options: {
  orm?: Orm
  dialect?: Dialect
  directory?: string
  tablePrefix?: string
  capabilities?: string[]
} = {}): SimplePersistencePlan {
  const orm = options.orm ?? "generic"
  const dialect = options.dialect ?? "postgres"
  const directory = options.directory ?? "source/commerce"
  const tablePrefix = options.tablePrefix ?? "commerce_"
  const capabilities = resolveCapabilities(options.capabilities ?? ["foundation"])
  const entities = entityForCapabilities(capabilities)
  const sql = generateSql(dialect, capabilities, tablePrefix)
  const adapter = applyPlanSkeleton(entities, orm, dialect, tablePrefix)
  return {
    orm,
    dialect,
    directory,
    tablePrefix,
    capabilities,
    entities: entities.map(entity => entity.name),
    sql,
    files: {
      [path.join(directory, "schema.sql")]: sql,
      [path.join(directory, `${orm}.adapter.ts`)]: adapter,
    },
  }
}

function applyPlanSkeleton(entities: CanonicalEntity[], orm: Orm, dialect: Dialect, prefix: string): string {
  const options: GenerationOptions = {
    workdir: ".",
    orm,
    dialect,
    tablePrefix: prefix,
  }
  return wrap(`${header(entities[0] ?? {name: "Commerce", capability: "foundation", table: "commerce"} as CanonicalEntity, "adapter", options)}\n${adapterBody(entities, options)}`)
}

export function writePersistence(plan: SimplePersistencePlan, workdir: string, dryRun = false): string[] {
  const written: string[] = []
  for (const [relative, content] of Object.entries(plan.files)) {
    if (!dryRun) {
      const absolute = path.join(workdir, relative)
      fs.mkdirSync(path.dirname(absolute), {recursive: true})
      fs.writeFileSync(absolute, content, "utf-8")
    }
    written.push(relative)
  }
  if (!dryRun) {
    const manifest = {
      schemaVersion: MODEL_VERSION,
      generatorVersion: GENERATOR_VERSION,
      orm: plan.orm,
      dialect: plan.dialect,
      tablePrefix: plan.tablePrefix,
      tenantStrategy: "row",
      capabilities: plan.capabilities,
      entities: plan.entities.map(name => ({name, table: `${plan.tablePrefix}${snake(name)}`, artifacts: ["schema", "adapter"], files: []})),
      generatedAt: new Date().toISOString(),
    }
    fs.writeFileSync(path.join(workdir, MANIFEST_FILE), JSON.stringify(manifest, null, 2) + "\n", "utf-8")
    written.push(MANIFEST_FILE)
  }
  return written
}
