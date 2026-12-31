/**
 * OpenAPI 3.x -> Lathe IR.
 *
 * The job here is LOSS MANAGEMENT. A spec can express far more than any target
 * can represent, and the point of doing that reduction once, at this boundary,
 * is that every loss gets a `code` and a location instead of being rediscovered
 * (differently) by each emitter. `notes` is the product of this module as much
 * as `models` and `operations` are.
 */

import type {
  BodyEncoding,
  HttpMethod,
  IrBody,
  IrDocument,
  IrErrorResponse,
  IrField,
  IrFieldEncoding,
  IrLiteral,
  IrBigIntType,
  IrModel,
  IrNote,
  IrNumberType,
  IrStringType,
  IrOperation,
  IrPagination,
  IrParam,
  IrSecurityScheme,
  IrStream,
  IrType,
  IrWebhook,
  StringFormat,
} from '../core/ir'
import { streamFormatOf } from '../core/media'
import { documentTypes, usesBigInt, visitTypes } from '../core/walk'
import { assignNames, ident, modelIdent, operationIdent, operationIdFrom, tagFile, typeStem } from '../core/naming'
import { applyPatches, type LatheSpecPatch } from '../core/patch'
import { bundle, collectDocuments, isRemote, referencedDocuments, type ReadOutcome } from './bundle'
import { splitByDirection } from './direction'
import { nameCopiedShapes, type CopiedShapes } from './copied-shapes'
import { isSwagger2, upgradeSwagger2 } from './swagger2'
import { parseSpecText } from './yaml'
import { duplicateJsonKeys } from './json-keys'

type Json = Record<string, unknown>

const METHODS: readonly HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']
const FORMATS: readonly StringFormat[] = ['email', 'uri', 'uuid', 'date', 'date-time', 'binary']

export interface LoadResult {
  doc: IrDocument
  /**
   * Every document the spec was read from, root first -- more than one when
   * it `$ref`s other files. A watcher regenerates when any of them changes.
   */
  documents: string[]
}

export interface LoadOptions {
  /**
   * The URL the spec was fetched from. A RELATIVE `servers[].url` (petstore's
   * `/api/v3`) is resolved against it, as OpenAPI specifies; without it a
   * relative server stays relative and is reported.
   */
  sourceUrl?: string | undefined
  /**
   * Corrections applied to the parsed document before it is read — see
   * `LatheSection.patches`. Applied before the version check, so a patch can
   * repair the document's own `openapi` key.
   */
  patches?: readonly LatheSpecPatch[] | undefined
  /**
   * Where the spec document lives -- a file path or an http(s) URL. With
   * {@link LoadOptions.readDocument}, a `$ref` into ANOTHER document is
   * resolved against it and the documents are bundled into one (see
   * `bundle.ts`). Without it, a cross-document `$ref` is reported and typed
   * `unknown`, as a single-document reader must.
   */
  location?: string | undefined
  /**
   * Read a referenced document's TEXT by id (a normalized file path). Called
   * only for documents on disk: a remote `$ref` is fetched by `lathe pull`,
   * which bundles it, so generation stays offline and deterministic.
   */
  readDocument?: ((id: string) => string) | undefined
  /**
   * The directory every local referenced document must lie in -- see
   * `LatheSection.refRoot`. Defaults to the directory of `location`; a
   * `$ref` that resolves outside it (`../`, an absolute path, a `file://`
   * URL) throws instead of being read.
   */
  refRoot?: string | undefined
  /**
   * Resolve a path's symlinks (`fs.realpathSync`), so the `refRoot` check
   * compares real locations. Without it the check is lexical.
   */
  realpath?: ((path: string) => string) | undefined
  /**
   * REMOTE documents already fetched (`remoteRefs: 'fetch'`), by URL. Without
   * it a remote `$ref` is reported, never fetched: this reader is synchronous
   * and offline.
   */
  remoteDocuments?: ReadonlyMap<string, ReadOutcome> | undefined
  /**
   * How `format: int64` is generated — see `LatheSection.int64`. `number` (the
   * default) reads it as a plain number and reports the precision loss;
   * `bigint` reads it as {@link IrBigIntType} and marks every other number as
   * accepting the `bigint` the lossless decoder can hand it.
   */
  int64?: 'number' | 'bigint' | undefined
}

/** Parse a spec document (JSON or YAML text) into the IR. */
export function loadOpenApi(source: string, options: LoadOptions = {}): LoadResult {
  const raw = parseSpecText(source)
  // Collected across every document read, and handed to the conversion with
  // the bundler's own notes.
  const keyNotes: IrNote[] = duplicateKeyNotes(source, '')
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('[Pyreon] lathe: spec did not parse to an object')
  }
  applyPatches(raw as Record<string, unknown>, options.patches)
  const { location: specAt, readDocument } = options
  // Refused BEFORE reading any other file: a document that is not a spec at
  // all should not make lathe go looking for the files it names.
  const refusal = openApiVersionProblem(raw)
  if (refusal) throw new Error(refusal)
  if (specAt !== undefined && readDocument !== undefined && referencedDocuments(raw, specAt).length > 0) {
    const docs = collectDocuments(raw, specAt, (id) => {
      const fetched = options.remoteDocuments?.get(id)
      if (fetched) return fetched
      if (isRemote(id)) {
        return {
          error:
            "a remote document is not fetched at generate time. Set `remoteRefs: 'fetch'` in the config, or run `lathe pull <spec-url>`, which fetches every referenced document (with the same `--header` / `--token`) and writes one bundled spec.",
        }
      }
      try {
        const text = readDocument(id)
        const doc = parseSpecText(text)
        keyNotes.push(...duplicateKeyNotes(text, id))

        return { doc }
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) }
      }
    }, { refRoot: options.refRoot, realpath: options.realpath })
    const bundled = bundle(specAt, docs)
    return { doc: loadParsed(bundled.doc, options, [...keyNotes, ...bundled.notes]), documents: bundled.documents }
  }

  return { doc: loadParsed(raw as Json, options, keyNotes), documents: specAt !== undefined ? [specAt] : [] }
}

/**
 * A `duplicate-key` note per key a JSON document writes twice in one object.
 * YAML refuses duplicates at parse time; JSON's `JSON.parse` keeps the last
 * silently, so they are reported here instead. `doc` prefixes the pointer for
 * a document other than the root.
 */
function duplicateKeyNotes(text: string, doc: string): IrNote[] {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  if (!body.trimStart().startsWith('{')) return []
  return duplicateJsonKeys(body).map(({ at, key }) => ({
    code: 'duplicate-key' as const,
    at: `${doc}${at}`,
    message: `key \`${key}\` is written more than once in the same object — JSON keeps only the LAST, so everything the earlier one declared is gone. Remove or rename the duplicate.`,
  }))
}

/**
 * Convert an already-parsed spec document to the IR. A Swagger 2.0 document is
 * up-converted to OpenAPI 3.0 first (see `swagger2.ts`); anything else that is
 * not OpenAPI 3.x is refused.
 */
export function loadParsed(raw: Json, options: LoadOptions = {}, preNotes: readonly IrNote[] = []): IrDocument {
  const refusal = openApiVersionProblem(raw)
  if (refusal) throw new Error(refusal)
  if (isSwagger2(raw)) {
    const upgraded = upgradeSwagger2(raw, options.sourceUrl)
    return convert(upgraded.doc, options, [...preNotes, ...upgraded.notes])
  }

  return convert(raw, options, preNotes)
}

/**
 * Why a parsed document is not an OpenAPI 3.x spec Lathe can read, or
 * `undefined` when it is.
 *
 * Checked BEFORE conversion, because conversion is lenient by design and a
 * lenient reader turns the wrong document into an EMPTY client rather than an
 * error: a Swagger 2 spec (whose models live under `definitions` and whose
 * bodies live in `in: body` parameters) produced 0 models and exit 0, and a
 * YAML file that was not a spec at all overwrote a working generated tree --
 * `api-surface.json` included, which silently reset the contract baseline.
 *
 * Shared with `lathe pull`, so a download is refused by the same rule that
 * would refuse it at generate time.
 */
export function openApiVersionProblem(doc: unknown): string | undefined {
  const d = obj(doc)
  if (!d) return '[Pyreon] lathe: the spec did not parse to an object.'
  // Swagger 2.0 is up-converted in process (`swagger2.ts`). Any OTHER
  // `swagger` version (1.x) has an unrelated layout and is refused.
  if (d.swagger !== undefined) {
    if (isSwagger2(d)) return undefined
    return (
      `[Pyreon] lathe: this is a Swagger ${String(d.swagger)} document. Lathe reads OpenAPI 3.x and Swagger 2.0.\n` +
      '  Nothing was generated and the output directory was not touched.\n' +
      '  Convert it to Swagger 2.0 or OpenAPI 3 first (e.g. with the swagger-converter tools), then generate.'
    )
  }
  // A YAML `openapi: 3.0` (unquoted) reads as the NUMBER 3, which is still a
  // 3.x document; stringifying first accepts it rather than refusing a spec on
  // a quoting technicality.
  const version = typeof d.openapi === 'number' ? String(d.openapi) : d.openapi
  if (typeof version !== 'string') {
    return (
      '[Pyreon] lathe: this document has no `openapi` version key, so it is not an OpenAPI spec.\n' +
      '  Nothing was generated and the output directory was not touched.\n' +
      '  Check that `input` points at the API description (it starts with `openapi: 3.x`).'
    )
  }
  if (!/^3(\.|$)/.test(version)) {
    return (
      `[Pyreon] lathe: \`openapi: ${version}\` is not a version Lathe reads — it supports OpenAPI 3.0 and 3.1.\n` +
      '  Nothing was generated and the output directory was not touched.'
    )
  }

  return undefined
}

/**
 * The URL a `servers[]` entry means.
 *
 * Server VARIABLES (`https://{region}.api.test/{version}`) are substituted with
 * their `default` -- the value OpenAPI says to use when none is chosen; they
 * were baked in with literal braces. A RELATIVE url is resolved against the
 * spec's own URL when that is known (OpenAPI §Server Object).
 */
function serverUrl(server: Json | undefined, at: string, ctx: Ctx, sourceUrl: string | undefined): string {
  let url = str(server?.url)
  if (!url) return ''
  const vars = obj(server?.variables)
  // `[^{}]`, not `[^}]`: a name holding `{` let the engine backtrack from
  // every brace, quadratic on a long run of `{{`. A variable name has no braces.
  url = url.replace(/\{([^{}]+)\}/g, (match, name: string) => {
    const def = obj(vars?.[name])?.default
    if (typeof def === 'string' || typeof def === 'number') return String(def)
    ctx.notes.push({
      code: 'no-servers',
      at,
      message: `server variable \`{${name}}\` has no default — it stays in the URL literally. Pass \`baseUrl\` in the config.`,
    })

    return match
  })
  if (!/^[a-z][a-z\d+.-]*:/i.test(url)) {
    if (sourceUrl) {
      try {
        return stripTrailingSlash(new URL(url, sourceUrl).href)
      } catch {
        // An unparseable source URL leaves the server relative; reported below.
      }
    }
    ctx.notes.push({
      code: 'no-servers',
      at,
      message: `server url \`${url}\` is RELATIVE — the web client resolves it against the page's origin, but native needs an absolute URL (PMTC bakes it at compile time). Pass \`baseUrl\` in the config, or generate from the spec's URL so it can be resolved.`,
    })
  }

  return stripTrailingSlash(url)
}

function convert(spec: Json, options: LoadOptions = {}, preNotes: readonly IrNote[] = []): IrDocument {
  const notes: IrNote[] = [...preNotes]
  const ctx: Ctx = {
    spec,
    notes,
    modelNames: new Map(),
    modelKeys: new Map(),
    modelTypes: new Map(),
    converting: new Set(),
    copied: new Map(),
    pointers: new Map(),
    waiting: new Map(),
    settling: new Set(),
    mergedFrom: new Map(),
    sameMerge: new Map(),
    limits: new Map(),
    narrows: new Map(),
    refStack: [],
    hoisted: new Map(),
    stems: new Map(),
    reentered: new Set(),
    extraModels: [],
    taken: new Set(),
    baseUrl: '',
    sourceUrl: undefined,
    opAt: new Map(),
    int64At: new Set(),
    int64: options.int64 ?? 'number',
    callbacks: [],
  }

  const info = obj(spec.info) ?? {}
  const servers = arr(spec.servers)
  const firstServer = servers.length > 0 ? obj(servers[0]) : undefined
  const baseUrl = serverUrl(firstServer, ptr('servers', 0), ctx, options.sourceUrl)
  ctx.baseUrl = baseUrl
  ctx.sourceUrl = options.sourceUrl
  if (baseUrl === '') {
    notes.push({
      code: 'no-servers',
      at: '#/servers',
      message:
        'spec declares no servers[0].url — generated client uses a relative baseUrl, which cannot lower to native (PMTC needs a literal absolute URL). Pass `baseUrl` in the config to override.',
    })
  }

  // Models first: operations reference them by name, and naming must be
  // assigned in a stable order so regeneration is byte-identical.
  const schemas = obj(obj(spec.components)?.schemas) ?? {}
  const keys = Object.keys(schemas).sort()
  const assigned = assignNames(keys, modelIdent)
  for (const [i, key] of keys.entries()) {
    const name = assigned[i] as string
    ctx.modelNames.set(key, name)
    ctx.modelKeys.set(name, key)
    ctx.taken.add(name)
  }
  const models: IrModel[] = []
  for (const key of Object.keys(schemas).sort()) {
    const schema = obj(schemas[key])
    if (!schema) continue
    models.push({
      name: ctx.modelNames.get(key) as string,
      type: modelType(key, ctx) ?? { kind: 'unknown', reason: 'cyclic model' },
      doc: str(schema.description) ?? str(schema.title),
      deprecated: schema.deprecated === true ? true : undefined,
      source: { name: key, at: ptr('components', 'schemas', key) },
      stem: typeStem(key),
    })
  }

  // Every model has its fields now, which is what the merges below their roots were waiting for.
  settleAll(ctx)

  const securitySchemes = collectSecuritySchemes(spec, ctx)
  ctx.appliedSecurity = new Set(securitySchemes.map((sc) => sc.name))
  noteSecurity(spec, securitySchemes, ctx)
  const operations = collectOperations(spec, ctx)
  dropClashingStreams(operations, ctx)
  const webhooks = [...collectWebhooks(spec, ctx), ...ctx.callbacks]
  settleAll(ctx)
  // Schemas reached through a non-component pointer that turned out to be
  // RECURSIVE were hoisted into named models while converting; they join the
  // document here, after every conversion that could add one.
  models.push(...ctx.extraModels)
  models.push(...nameCopiedShapes({ models, operations, webhooks }, ctx.copied, (base) => claimName(base, ctx), ctx.stems))
  dropAliasCycles(models, ctx)

  // readOnly / writeOnly: request and response shapes of one model. Before the
  // union pass, so a discriminator is validated against the final shapes.
  splitByDirection(models, operations, (base) => claimName(base, ctx), webhooks)

  // Post-pass: two union shapes a real spec produces that the emitted schema
  // DSL cannot express. Runs here, after models exist, because deciding either
  // one needs to resolve `$ref`s.
  normalizeUnions(models, operations, ctx, webhooks)
  noteInt64(ctx)
  if (webhooks.length > 0) {
    notes.push({
      code: 'webhooks',
      at: spec.webhooks !== undefined ? '#/webhooks' : '#/paths',
      message: `${webhooks.length} webhook/callback request(s) the API SENDS — typed as payload schemas and handler types in \`webhooks.ts\` (with the \`schemas\` plugin). The client never makes these calls; the server that receives them uses the types.`,
    })
  }

  const doc: IrDocument = {
    title: str(info.title) ?? 'API',
    version: specVersion(info.version, notes),
    baseUrl,
    ...(securitySchemes.length > 0 ? { securitySchemes } : {}),
    models,
    operations,
    ...(webhooks.length > 0 ? { webhooks } : {}),
    notes,
  }
  if (ctx.int64 === 'bigint') markAcceptsBigInt(doc)

  return doc
}

/**
 * Under `int64: 'bigint'`, mark every NON-int64 number as accepting a bigint.
 *
 * The lossless decoder cannot tell an int64 field from any other: it reads
 * EVERY integer past 2^53 - 1 as a bigint, because that is the only moment the
 * digits exist. So a plain `number` field (a `double` a server wrote as
 * `100000000000000000000`) has to take the bigint back as the double
 * `JSON.parse` would have produced. Done once, after conversion, and only when
 * the document actually holds an int64 -- otherwise no decoder is installed and
 * the output stays exactly the default mode's.
 *
 * Mutates in place: the types were created by this conversion and nothing has
 * seen them yet.
 */
function markAcceptsBigInt(doc: IrDocument): void {
  if (!usesBigInt(doc)) return
  for (const root of documentTypes(doc)) {
    visitTypes(root, (t) => {
      if (t.kind === 'number') t.acceptsBigInt = true
    })
  }
}

/**
 * 3.1 `webhooks`: requests the API sends to a URL the user registered. Each
 * path item method becomes one {@link IrWebhook} carrying its payload -- the
 * same `requestBody` reading an operation gets, so a form or text payload is
 * typed the same way.
 */
function collectWebhooks(spec: Json, ctx: Ctx): IrWebhook[] {
  const out: IrWebhook[] = []
  const hooks = obj(spec.webhooks) ?? {}
  for (const name of Object.keys(hooks).sort()) {
    const at = ptr('webhooks', name)
    const item = pathItemOf(hooks[name], at, ctx)
    if (item) out.push(...webhookEntries('webhook', name, item, at, undefined, ctx))
  }

  return out
}

/** The requests one webhook / callback path item declares. */
function webhookEntries(
  kind: IrWebhook['kind'],
  name: string,
  item: Json,
  at: string,
  expression: string | undefined,
  ctx: Ctx,
): IrWebhook[] {
  const methods = METHODS.filter((m) => obj(item[m.toLowerCase()]) !== undefined)
  return methods.map((method) => {
    const op = obj(item[method.toLowerCase()]) as Json
    const mAt = sub(at, method.toLowerCase())
    const body = bodyOf(method, op, mAt, ctx)

    return {
      kind,
      name: methods.length > 1 ? `${name}.${method.toLowerCase()}` : name,
      method,
      ...(expression !== undefined ? { expression } : {}),
      summary: str(op.summary) ?? str(op.description),
      ...(body ? { payload: body.type, mediaType: body.mediaType } : {}),
    }
  })
}

/**
 * A union's declared discriminator with each member's tag values, per OpenAPI:
 * the `mapping` keys whose target is that member, else the member's component
 * name. `undefined` when there is no discriminator, or a member is not a
 * `$ref` (an inline member has no name to be its implicit tag).
 */
function declaredDiscriminator(
  schema: Json,
  members: readonly unknown[],
): { property: string; tags: string[][] } | undefined {
  const d = obj(schema.discriminator)
  const property = str(d?.propertyName)
  if (!property) return undefined
  const mapping = Object.entries(obj(d?.mapping) ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string')
  const tags: string[][] = []
  for (const m of members) {
    const ref = str(obj(m)?.$ref)
    const prefix = '#/components/schemas/'
    if (!ref?.startsWith(prefix)) return undefined
    const name = ref.slice(prefix.length).replace(/~1/g, '/').replace(/~0/g, '~')
    // A mapping value is a full reference or a bare schema name.
    const mapped = mapping.filter(([, target]) => target === ref || target === name).map(([tag]) => tag)
    tags.push(mapped.length > 0 ? mapped : [name])
  }

  return { property, tags }
}

/**
 * Fix up union shapes the schema DSL cannot express.
 *
 * Every rule here exists because a real spec produced output that did not
 * typecheck or -- worse -- threw when the generated module was IMPORTED:
 *
 *  - a `oneOf`/`anyOf` with ONE member. `s.union` requires at least two, and a
 *    one-member union is just that member anyway.
 *  - a `discriminator` the schema library cannot build. `discriminatedUnion`
 *    registers each member's tag values at CONSTRUCTION, so it throws unless
 *    every member is an object whose tag field is REQUIRED and a closed set of
 *    values, and no two members claim the same value. OpenAI's specs use
 *    IMPLICIT discriminators -- the member's tag is a plain `string` and the
 *    values live in `mapping` or in the member's component name -- and GitHub
 *    discriminates over a set that includes an ARRAY. Each of those degrades to
 *    a plain union (which still validates every member correctly) with a note
 *    naming the reason, instead of shipping a module that throws on import.
 */
function normalizeUnions(models: IrModel[], operations: IrOperation[], ctx: Ctx, webhooks: IrWebhook[] = []): void {
  const byName = new Map(models.map((m) => [m.name, m]))
  /** The object a union member resolves to, following refs; cycle-safe. */
  const objectOf = (t: IrType): Extract<IrType, { kind: 'object' }> | undefined => {
    const seen = new Set<string>()
    let cur: IrType | undefined = t
    while (cur?.kind === 'ref') {
      if (seen.has(cur.name)) return undefined
      seen.add(cur.name)
      cur = byName.get(cur.name)?.type
    }

    return cur?.kind === 'object' ? cur : undefined
  }

  /** Why `options` cannot be a discriminated union on `key`, or undefined. */
  const whyNotDiscriminated = (options: readonly IrType[], key: string): string | undefined => {
    const claimed = new Set<IrLiteral>()
    for (const o of options) {
      const target = objectOf(o)
      if (!target) return 'a member is not an object'
      const field = target.fields.find((f) => f.name === key)
      if (!field) return `a member has no \`${key}\` field`
      if (!field.required) return `a member's \`${key}\` is optional`
      if (field.type.kind !== 'enum') {
        return `a member's \`${key}\` is not a fixed value — an implicit discriminator`
      }
      for (const v of field.type.values) {
        if (claimed.has(v)) return `two members claim the tag value \`${String(v)}\``
        claimed.add(v)
      }
    }

    return undefined
  }

  const walk = (type: IrType | undefined, at: string): IrType | undefined => {
    if (!type) return type
    switch (type.kind) {
      case 'array':
        return { ...type, items: walk(type.items, at) as IrType }
      case 'nullable':
        // `nullable()`: a merge done after its `nullable` was written may admit null itself.
        return nullable(walk(type.inner, at) as IrType)
      case 'object':
        return {
          ...type,
          fields: type.fields.map((f) => ({ ...f, type: walk(f.type, at) as IrType })),
          additional: walk(type.additional, at),
        }
      case 'union': {
        let options = type.options.map((o) => walk(o, at) as IrType)
        // `anyOf: [X, {type: 'null'}]` is 3.1's canonical nullable -- and
        // `nullable: true` members are the same thing. Lifting null OUT of the
        // union makes it `X | null` rather than a union the discriminator
        // check would then reject for having a non-object member.
        const hasNull = options.some((o) => o.kind === 'null' || o.kind === 'nullable')
        if (hasNull && options.length > 1) {
          const kept = options.map((o, i) => [o, i] as const).filter(([o]) => o.kind !== 'null')
          options = kept.map(([o]) => (o.kind === 'nullable' ? o.inner : o))
          if (options.length === 0) return { kind: 'null' }
          // The declared tags stay aligned with the members that remain.
          const declared = type.declared && {
            property: type.declared.property,
            tags: kept.map(([, i]) => type.declared?.tags[i] ?? []),
          }
          const rest = walk({ ...type, options, declared }, at) as IrType

          return rest.kind === 'null' || rest.kind === 'nullable' ? rest : { kind: 'nullable', inner: rest }
        }
        if (options.length === 1) return options[0] as IrType
        if (options.length === 0) {
          ctx.notes.push({ code: 'unsupported-schema', at, message: 'empty oneOf/anyOf - typed as unknown.' })
          return { kind: 'unknown', reason: 'empty union' }
        }
        if (type.discriminator) {
          const why = whyNotDiscriminated(options, type.discriminator)
          if (why) {
            ctx.notes.push({
              code: 'unsupported-schema',
              at,
              message: `discriminator \`${type.discriminator}\` cannot be proven from the members (${why}) - emitted as a plain union instead, which validates the same data without the tag dispatch.`,
            })

            return { kind: 'union', options, discriminator: undefined, declared: type.declared }
          }
        }

        return { ...type, options }
      }
      default:
        return type
    }
  }

  // A discriminator decision reads OTHER models' fields, so every model is
  // walked first with its own result visible to the next -- the member types a
  // union names are final by the time the union is checked. The IR is a
  // finite tree (refs close cycles), so the walk needs no depth cap.
  // Pointers into the SOURCE document. The generated model name and the
  // Pyreon-shaped path are not spec keys (`Pet_1`, `/pets/:id`), so a note built
  // from them pointed at nothing.
  for (const m of models) {
    const key = ctx.modelKeys.get(m.name)
    m.type = walk(m.type, key !== undefined ? ptr('components', 'schemas', key) : ptr('components', 'schemas', m.name)) as IrType
  }
  for (const op of operations) {
    const at = ctx.opAt.get(op) ?? ptr('paths', op.path, op.method.toLowerCase())
    if (op.response) op.response = walk(op.response, at)
    if (op.errors) op.errors = op.errors.map((e) => ({ ...e, type: walk(e.type, at) as IrType }))
    if (op.body) op.body = { ...op.body, type: walk(op.body.type, at) as IrType }
    op.headerParams = op.headerParams.map((p) => ({ ...p, type: walk(p.type, at) as IrType }))
    op.cookieParams = op.cookieParams.map((p) => ({ ...p, type: walk(p.type, at) as IrType }))
    op.pathParams = op.pathParams.map((p) => ({ ...p, type: walk(p.type, at) as IrType }))
    op.queryParams = op.queryParams.map((p) => ({ ...p, type: walk(p.type, at) as IrType }))
  }
  for (const w of webhooks) if (w.payload) w.payload = walk(w.payload, '#/webhooks') as IrType
}

interface Ctx {
  spec: Json
  /** Security scheme names the generated client has a helper for. */
  appliedSecurity?: ReadonlySet<string>
  notes: IrNote[]
  /** Spec schema key -> generated model name. */
  modelNames: Map<string, string>
  /** Generated model name -> spec schema key (the reverse of `modelNames`). */
  modelKeys: Map<string, string>
  /** Component models converted so far, memoized by spec key. */
  modelTypes: Map<string, IrType>
  /** Component models being converted right now -- an `allOf` cycle guard. */
  converting: Set<string>
  /** Shapes with no name of their own that several places may hold: merges below a model's root, and pointer targets. */
  copied: CopiedShapes
  /** What a `$ref` to something other than a component schema (`#/…/$defs/X`) was read as: once, however often it is used. */
  pointers: Map<string, IrType>
  /** Placeholders of merges not done yet, in the order they were met (see `mergeParts`). */
  waiting: Map<IrType, () => IrType>
  /** Placeholders whose merge is being done right now: they still read as `unknown`. */
  settling: Set<IrType>
  /** What each placeholder merges. */
  mergedFrom: Map<IrType, readonly MergePart[]>
  /** The placeholder of a merge by what it merges: the same merge in two places is one shape. */
  sameMerge: Map<string, IrType>
  /** The limits an `unknown` was written with (`{ maximum: 5 }`): a merge applies them to what they can limit. */
  limits: Map<IrType, readonly IrType[]>
  /** The types a merged one was made of: each of its values is a value of all of them. */
  narrows: Map<IrType, readonly IrType[]>
  /**
   * `$ref` pointers being resolved right now, innermost last. `pure` marks a
   * frame whose target is itself only a `$ref`: a cycle made ENTIRELY of those
   * (`X -> Y -> X`) describes no structure at all.
   */
  refStack: { ref: string; pure: boolean }[]
  /** Non-component pointers hoisted into a named model (recursive ones). */
  hoisted: Map<string, string>
  /** Each synthesized model's `IrModel.stem`, by name (`claimName`). */
  stems: Map<string, string>
  /** Pointers re-entered during their own resolution (i.e. recursive). */
  reentered: Set<string>
  /** Models synthesized for recursive non-component pointers. */
  extraModels: IrModel[]
  /** Every model name in use, so a synthesized one never collides. */
  taken: Set<string>
  /** The document's resolved base URL (`servers[0]`). */
  baseUrl: string
  /** Where the spec came from, for resolving relative server URLs. */
  sourceUrl: string | undefined
  /** Each operation's pointer in the source document, for post-pass notes. */
  opAt: Map<IrOperation, string>
  /** Pointers of every `format: int64` number, for one aggregated note. */
  int64At: Set<string>
  /** `LoadOptions.int64`, defaulted. */
  int64: 'number' | 'bigint'
  /** Callbacks met while collecting operations, in document order. */
  callbacks: IrWebhook[]
}

/**
 * The IR type of a component model, converted ONCE and memoized.
 *
 * `allOf: [{ $ref: Base }]` needs Base's FIELDS, not a reference to it, so the
 * merge used to re-convert Base on every use -- duplicating every note Base
 * produced, and recursing forever on an `allOf` cycle (`A: allOf [A]`, or
 * `A -> B -> A`), which a real spec can reach by accident. Returns
 * `undefined` for a model that is still being converted: the caller is inside
 * a cycle and decides what that means for it.
 */
function modelType(key: string, ctx: Ctx): IrType | undefined {
  const done = ctx.modelTypes.get(key)
  if (done) return done
  if (ctx.converting.has(key)) return undefined
  const schema = obj(obj(obj(ctx.spec.components)?.schemas)?.[key])
  if (!schema) return undefined
  ctx.converting.add(key)
  const t = toType(schema, ptr('components', 'schemas', key), ctx)
  ctx.converting.delete(key)
  ctx.modelTypes.set(key, t)

  return t
}

function markCopied(type: IrType, at: string, ctx: Ctx): void {
  ctx.copied.set(type, { at, id: ctx.copied.get(type)?.id ?? ctx.copied.size })
}

/** Do a merge that was put off, if `t` stands for one: its placeholder becomes the result. */
function settle(t: IrType, ctx: Ctx): IrType {
  const merge = ctx.waiting.get(t)
  if (merge) {
    // Removed first: a merge that needs its own result reads the placeholder's `unknown`, and ends.
    ctx.waiting.delete(t)
    ctx.settling.add(t)
    const { kind: _kind, ...rest } = t
    for (const key of Object.keys(rest)) Reflect.deleteProperty(t, key)
    const merged = merge()
    Object.assign(t, merged)
    ctx.settling.delete(t)
    for (const known of [ctx.limits, ctx.narrows]) {
      const types = known.get(merged)
      if (types) known.set(t, types)
    }
  }

  return t
}

/** Do every merge that was put off, and those that these put off in turn. */
function settleAll(ctx: Ctx): void {
  for (const placeholder of ctx.waiting.keys()) settle(placeholder, ctx)
}

/** Whether `t` stands for a merge that has no result yet. */
function isOpen(t: IrType, ctx: Ctx): boolean {
  return ctx.waiting.has(t) || ctx.settling.has(t)
}

/**
 * A model that is only another name for itself (`A: $ref A`, or `A -> B -> A`, written as a `$ref` or as an `allOf` of
 * one) describes no value.
 */
function dropAliasCycles(models: IrModel[], ctx: Ctx): void {
  const byName = new Map(models.map((m) => [m.name, m]))
  const next = (m: IrModel | undefined): IrModel | undefined => {
    const t = m?.type.kind === 'nullable' ? m.type.inner : m?.type
    return t?.kind === 'ref' ? byName.get(t.name) : undefined
  }
  const cyclic = models.filter((m) => {
    const seen = new Set<IrModel>()
    let cur = next(m)
    while (cur && cur !== m && !seen.has(cur)) {
      seen.add(cur)
      cur = next(cur)
    }
    return cur === m
  })
  for (const m of cyclic) {
    ctx.notes.push({
      code: 'cyclic-ref',
      at: m.source?.at ?? ptr('components', 'schemas', m.name),
      message: `\`${m.name}\` is only a reference back to itself, so it describes no value — typed as unknown.`,
    })
    m.type = { kind: 'unknown', reason: `cyclic $ref ${m.name}` }
  }
}

/** A model name derived from `base` that is not yet in use. */
function claimName(base: string, ctx: Ctx): string {
  const root = modelIdent(base)
  let name = root
  for (let n = 2; ctx.taken.has(name); n++) name = `${root}${n}`
  ctx.taken.add(name)
  ctx.stems.set(name, typeStem(base))

  return name
}

function collectOperations(spec: Json, ctx: Ctx): IrOperation[] {
  const paths = obj(spec.paths) ?? {}
  const ops: IrOperation[] = []
  // Raw operation ids, collected FIRST so identifiers are assigned over the
  // whole document at once -- see `assignNames` for why a running counter
  // produced duplicate ids.
  const rawIds: string[] = []
  const tags = new Set<string>()
  for (const rawPath of Object.keys(paths).sort()) {
    const item = pathItemOf(paths[rawPath], ptr('paths', rawPath), ctx)
    if (!item) continue
    if (obj(item.trace)) {
      ctx.notes.push({
        code: 'unsupported-method',
        at: ptr('paths', rawPath, 'trace'),
        message:
          '`trace` is a FORBIDDEN method in the Fetch standard — `fetch` (and every client built on it, in the browser and in Node) throws before sending it, so no call is generated. Call it from a raw socket or an HTTP/1.1 client if it is needed.',
      })
    }
    for (const method of METHODS) {
      const op = obj(item[method.toLowerCase()])
      if (!op) continue
      rawIds.push(str(op.operationId) ?? operationIdFrom(method, rawPath))
      tags.add(str(arr(op.tags)[0]) ?? 'default')
    }
  }
  const ids = assignNames(rawIds, operationIdent)
  const tagNames = tagFileNames([...tags])
  const globalSecurity = spec.security !== undefined
  let next = 0

  for (const rawPath of Object.keys(paths).sort()) {
    // Resolved WITHOUT notes: the first pass above already reported any
    // unresolvable reference once.
    const item = pathItemOf(paths[rawPath], ptr('paths', rawPath), { ...ctx, notes: [] })
    if (!item) continue
    // Path-level parameters apply to every operation under the path. Each is
    // paired with its OWN pointer: an operation parameter and a path-level one
    // live at different places in the document.
    const shared = arr(item.parameters).map((p, i) => ({ p, at: ptr('paths', rawPath, 'parameters', i) }))
    // One identifier per `{placeholder}`, unique WITHIN the path: `{a-b}` and
    // `{a_b}` both normalize to `aB`, and two `:aB` segments bind one value
    // to both.
    const placeholders = [...rawPath.matchAll(/\{([^}]+)\}/g)].map((m) => m[1] as string)
    const placeholderIds = new Map<string, string>()
    assignNames(placeholders, ident).forEach((id, i) => placeholderIds.set(placeholders[i] as string, id))
    for (const method of METHODS) {
      const op = obj(item[method.toLowerCase()])
      if (!op) continue
      const at = ptr('paths', rawPath, method.toLowerCase())
      const id = ids[next++] as string
      if (!str(op.operationId)) {
        ctx.notes.push({
          code: 'missing-operation-id',
          at,
          message: `operation has no operationId — derived \`${id}\` from method + path. Add one to the spec to make the generated name stable against path edits.`,
        })
      }
      const params = [...shared, ...arr(op.parameters).map((p, i) => ({ p, at: sub(at, 'parameters', i) }))]
      const pathParams: IrParam[] = []
      const queryParams: IrParam[] = []
      const headerParams: IrParam[] = []
      const cookieParams: IrParam[] = []
      // An operation-level parameter OVERRIDES a path-level one with the same
      // (name, in) -- OpenAPI 3 §Operation Object. Concatenating them gave two
      // `q` parameters with different types and required-ness.
      const byKey = new Map<string, { po: Json; pAt: string }>()
      for (const { p, at: pAt } of params) {
        const po = obj(deref(p, pAt, ctx))
        const name = po ? str(po.name) : undefined
        if (!po || !name) continue
        byKey.set(`${String(po.in)}:${name}`, { po, pAt })
      }
      for (const { po, pAt } of byKey.values()) {
        const name = str(po.name) as string
        const where = str(po.in)
        const target =
          po.in === 'path'
            ? pathParams
            : po.in === 'query'
              ? queryParams
              : po.in === 'header' && !IGNORED_HEADERS.has(name.toLowerCase())
                ? headerParams
                : po.in === 'cookie'
                  ? cookieParams
                  : null
        if (!target) {
          // An `Accept` / `Content-Type` / `Authorization` header parameter is
          // ignored by rule (OpenAPI says so) and is not a loss. Anything else
          // without a place in the call -- an unknown location -- is.
          if (where !== 'header') {
            ctx.notes.push({
              code: 'unsupported-parameter',
              at: pAt,
              message: `${po.required === true ? 'REQUIRED ' : ''}${where ?? 'unknown-location'} parameter \`${name}\` is not part of the generated call — \`in\` must be path, query, header or cookie.`,
            })
          }
          continue
        }
        if (where === 'path' || where === 'query') noteSerialization(po, name, where, pAt, ctx)
        target.push({
          // A PATH parameter's name must match the `:placeholder` the path was
          // rewritten to, so it takes the same per-path identifier -- they
          // disagreed for any name that was not already an identifier, and the
          // raw form reached a TYPE position where a `}` breaks out of the
          // generated signature. A QUERY parameter's name is a WIRE name
          // (`?page=2`), so it stays verbatim and is quoted at emit instead.
          name: po.in === 'path' ? (placeholderIds.get(name) ?? ident(name)) : name,
          type: toType(paramSchema(po), sub(pAt, 'schema'), ctx),
          // A path parameter is always required, whatever the spec claims.
          required: po.in === 'path' ? true : po.required === true,
          doc: str(po.description),
          deprecated: po.deprecated === true ? true : undefined,
          example: exampleOf(po, paramSchema(po), pAt, ctx),
          ...(po.in === 'query' ? queryStyle(po) : {}),
        })
      }
      // Operation- and path-level `servers` override the document's (Box's
      // uploads go to upload.box.com, not api.box.com). They were ignored.
      const ownServers = arr(op.servers).length > 0 ? arr(op.servers) : arr(item.servers)
      const ownBase = ownServers.length > 0 ? serverUrl(obj(ownServers[0]), sub(at, 'servers', 0), ctx, ctx.sourceUrl) : ''
      noteOperation(op, at, spec, globalSecurity, ctx)
      const irOp: IrOperation = {
        id,
        method,
        baseUrl: ownBase !== '' && ownBase !== ctx.baseUrl ? ownBase : undefined,
        path: toPyreonPath(rawPath, placeholderIds),
        tag: tagNames.get(str(arr(op.tags)[0]) ?? 'default') as string,
        summary: str(op.summary) ?? str(op.description),
        description: str(op.summary) && str(op.description) !== str(op.summary) ? str(op.description) : undefined,
        deprecated: op.deprecated === true ? true : undefined,
        externalDocs: externalDocsOf(op.externalDocs),
        pathParams: withUndeclaredPathParams(pathParams, placeholders, placeholderIds),
        queryParams,
        headerParams,
        cookieParams,
        body: bodyOf(method, op, at, ctx),
        ...responseOf(op, at, ctx),
        ...paginationOf(op['x-pyreon-pagination'], at, ctx),
        source: {
          ...(str(op.operationId) ? { operationId: str(op.operationId) } : {}),
          path: rawPath,
          tags: arr(op.tags).flatMap((t) => (typeof t === 'string' ? [t] : [])),
          at,
        },
      }
      ctx.opAt.set(irOp, at)
      ops.push(irOp)
      // `callbacks`: requests the API sends back while (or after) handling
      // this one, to a URL the call supplied.
      const callbacks = obj(op.callbacks) ?? {}
      for (const cbName of Object.keys(callbacks).sort()) {
        const cAt = sub(at, 'callbacks', cbName)
        const cb = obj(deref(callbacks[cbName], cAt, ctx)) ?? {}
        for (const expression of Object.keys(cb)) {
          const cbItem = pathItemOf(cb[expression], sub(cAt, expression), ctx)
          if (cbItem) ctx.callbacks.push(...webhookEntries('callback', `${id}.${cbName}`, cbItem, sub(cAt, expression), expression, ctx))
        }
      }
    }
  }

  return ops
}

/**
 * Notes for what an operation declares and the generated call does not carry:
 * extra tags and a security requirement.
 */
function noteOperation(op: Json, at: string, spec: Json, globalSecurity: boolean, ctx: Ctx): void {
  const tags = arr(op.tags).filter((t): t is string => typeof t === 'string' && t.length > 0)
  if (tags.length > 1) {
    ctx.notes.push({
      code: 'extra-tags',
      at: sub(at, 'tags'),
      message: `grouped under its first tag \`${tags[0]}\` only; also tagged ${tags.slice(1).map((t) => `\`${t}\``).join(', ')}.`,
    })
  }
  // An EXPLICIT operation-level requirement, or the document's global one.
  // `security: []` on an operation opts out of the global requirement.
  const opSecurity = Array.isArray(op.security) ? op.security : undefined
  const required = opSecurity ?? (globalSecurity ? arr(spec.security) : [])
  const schemes = [...new Set(required.flatMap((r) => Object.keys(obj(r) ?? {})))]
    .filter((n) => !ctx.appliedSecurity?.has(n))
    .sort()
  if (schemes.length > 0 && opSecurity) {
    ctx.notes.push({
      code: 'unsupported-security',
      at: sub(at, 'security'),
      message: `requires ${schemes.map((n) => `\`${n}\``).join(' or ')}, which the generated client has no helper for — add the credential with your own \`configureApi({ use })\` middleware.`,
    })
  }
}

/**
 * Note a parameter whose SERIALIZATION the generated client does not follow.
 *
 * The client serializes the OpenAPI defaults: a path segment as `simple`, a
 * query value as `form` with `explode: true` (an array repeats its key). A
 * spec asking for anything else -- `deepObject`, `spaceDelimited`,
 * `explode: false` -- gets a request the server was not written to parse, and
 * nothing at compile time says so.
 */
function noteSerialization(po: Json, name: string, where: 'path' | 'query', at: string, ctx: Ctx): void {
  const style = str(po.style)
  const explode = typeof po.explode === 'boolean' ? po.explode : undefined
  const defaultStyle = where === 'path' ? 'simple' : 'form'
  const defaultExplode = where === 'query'
  const odd: string[] = []
  // A QUERY parameter's style/explode is HONOURED (the endpoint's
  // `queryStyle`, audit B2), so only a style the client has no serializer for
  // is a loss there. A path segment is always `simple`.
  const honoured = where === 'query' && QUERY_STYLES.some((q) => q === (style ?? 'form'))
  if (!honoured && style && style !== defaultStyle) odd.push(`style: ${style}`)
  if (!honoured && explode !== undefined && explode !== defaultExplode) odd.push(`explode: ${explode}`)
  if (po.allowReserved === true) odd.push('allowReserved: true')
  if (odd.length === 0) return
  ctx.notes.push({
    code: 'parameter-serialization',
    at,
    message: `${where} parameter \`${name}\` declares ${odd.join(', ')}; the generated client does not serialize that, which the server may not parse.`,
  })
}

/**
 * Note every security scheme, and the global requirement.
 *
 * Lathe applies none of them, so the generated client sends no credentials.
 * That is a loss worth leading with: every protected operation fails with a
 * 401 against a client that compiled cleanly.
 */
function noteSecurity(spec: Json, supported: readonly IrSecurityScheme[], ctx: Ctx): void {
  const applied = new Set(supported.map((sc) => sc.name))
  const global = arr(spec.security)
  const names = [...new Set(global.flatMap((r) => Object.keys(obj(r) ?? {})))].sort()
  const unapplied = names.filter((n) => !applied.has(n))
  if (unapplied.length > 0) {
    ctx.notes.push({
      code: 'unsupported-security',
      at: '#/security',
      message: `every operation requires ${unapplied.map((n) => `\`${n}\``).join(' or ')} unless it opts out; the generated client has no helper for ${unapplied.length > 1 ? 'those schemes' : 'that scheme'}, so add the credential with your own \`configureApi({ use })\` middleware.`,
    })
  }
}

function collectSecuritySchemes(spec: Json, ctx: Ctx): IrSecurityScheme[] {
  const schemes = obj(obj(spec.components)?.securitySchemes) ?? {}
  const out: IrSecurityScheme[] = []
  for (const key of Object.keys(schemes).sort()) {
    const at = `#/components/securitySchemes/${key}`
    const sc = obj(deref(schemes[key], at, ctx))
    if (!sc) continue
    const doc = str(sc.description)
    const type = str(sc.type)
    const scheme = str(sc.scheme)?.toLowerCase()
    if (type === 'http' && scheme === 'basic') {
      out.push({ name: key, kind: 'basic', doc })
    } else if ((type === 'http' && scheme === 'bearer') || type === 'oauth2' || type === 'openIdConnect') {
      out.push({ name: key, kind: 'bearer', doc })
    } else if (type === 'apiKey' && (sc.in === 'header' || sc.in === 'query' || sc.in === 'cookie') && str(sc.name)) {
      out.push({ name: key, kind: 'apiKey', in: sc.in, param: str(sc.name) as string, doc })
    } else {
      ctx.notes.push({
        code: 'unsupported-security',
        at,
        message: `security scheme \`${key}\` (${type ?? 'no type'}${scheme ? ` ${scheme}` : ''}) has no generated helper — apply it with your own middleware via \`configureApi({ use })\`.`,
      })
    }
  }

  return out
}

/**
 * The `x-pyreon-pagination` operation extension (audit E3) — the same shape
 * as the `pagination` config entry. Malformed input is NOTED and ignored:
 * a wrong pagination declaration produces a hook that loops or stops early,
 * which is worse than no hook.
 */
function paginationOf(raw: unknown, at: string, ctx: Ctx): Pick<IrOperation, 'pagination'> {
  if (raw === undefined) return {}
  const parsed = parsePagination(raw)
  if (typeof parsed === 'string') {
    ctx.notes.push({ code: 'invalid-pagination', at: `${at}/x-pyreon-pagination`, message: parsed })
    return {}
  }

  return { pagination: parsed }
}

/** Parse a pagination declaration, or return why it is invalid. */
export function parsePagination(raw: unknown): IrPagination | string {
  const o = obj(raw)
  if (!o) return 'x-pyreon-pagination must be an object.'
  const param = str(o.param)
  if (!param) return 'pagination needs `param` — the query parameter that advances the page.'
  const hasMore = str(o.hasMore)
  const path = (v: unknown): string => (typeof v === 'string' ? v : '')
  switch (o.kind) {
    case 'cursor':
      if (typeof o.next !== 'string') return 'cursor pagination needs `next` — the response path holding the next cursor.'
      return { kind: 'cursor', param, next: o.next, hasMore }
    case 'lastItem':
      if (!str(o.field)) return 'lastItem pagination needs `field` — the item property that is the next cursor.'
      return { kind: 'lastItem', param, items: path(o.items), field: str(o.field) as string, hasMore }
    case 'offset':
    case 'page':
      return {
        kind: o.kind,
        param,
        items: path(o.items),
        hasMore,
        initial: num(o.initial),
      }
    default:
      return `pagination \`kind\` must be one of cursor, lastItem, offset, page (got ${JSON.stringify(o.kind)}).`
  }
}

// `tabDelimited` is not an OpenAPI 3 style: it is what a Swagger 2
// `collectionFormat: tsv` converts to (see `input/swagger2.ts`).
const QUERY_STYLES = ['form', 'spaceDelimited', 'pipeDelimited', 'tabDelimited', 'deepObject'] as const

/** A query parameter's `style` / `explode`, when the spec states them (audit B2). */
function queryStyle(po: Json): Pick<IrParam, 'style' | 'explode'> {
  const out: Pick<IrParam, 'style' | 'explode'> = {}
  const style = QUERY_STYLES.find((s) => s === po.style)
  if (style) out.style = style
  if (typeof po.explode === 'boolean') out.explode = po.explode

  return out
}

/**
 * Tags whose FILE names are unique.
 *
 * Every per-tag output is a file named by `tagFile(tag)`, which lowercases --
 * so `Users` and `users` wrote `endpoints/users.ts` twice and one silently
 * replaced the other (on a case-insensitive filesystem even two DIFFERENT
 * spellings do). A tag keeps its spelling when its file name is free, and is
 * suffixed deterministically when it is not.
 */
function tagFileNames(raw: readonly string[]): Map<string, string> {
  const taken = new Set<string>()
  const out = new Map<string, string>()
  for (const tag of [...raw].sort()) {
    let t = tag
    for (let n = 2; taken.has(tagFile(t)); n++) t = `${tag} ${n}`
    taken.add(tagFile(t))
    out.set(tag, t)
  }

  return out
}

/**
 * `/users/{id}` -> `/users/:id`, the shape `@pyreon/http` declares.
 *
 * A LITERAL colon in the spec path is escaped to `\\:` first (audit A11).
 * `@pyreon/http` reads `:name` as a parameter anywhere in a segment, so a
 * Google-style custom verb — `/v1/{name}:cancel` — otherwise declared a second
 * parameter `cancel` the caller could never supply, and the request threw.
 */
function toPyreonPath(path: string, ids: ReadonlyMap<string, string>): string {
  // ONE pass over both tokens: a literal colon becomes the `\\:` escape and a
  // `{name}` becomes `:name`. `@pyreon/http` has no other escape (a backslash
  // is an ordinary path character there), so no other character needs one.
  return path.replace(/\{([^{}]+)\}|:/g, (_m, name: string | undefined) =>
    name === undefined ? '\\:' : `:${ids.get(name) ?? ident(name)}`,
  )
}

/**
 * OpenAPI §Parameter Object: a header parameter named `Accept`,
 * `Content-Type` or `Authorization` SHALL be ignored -- the media type and the
 * security scheme own those.
 */
const IGNORED_HEADERS = new Set(['accept', 'content-type', 'authorization'])

/**
 * A parameter's schema. A parameter may declare `content` (one media type
 * carrying the schema) instead of `schema`; that used to type silently as
 * `string`.
 */
function paramSchema(po: Json): Json {
  const direct = obj(po.schema)
  if (direct) return direct
  const content = obj(po.content)
  const first = content ? obj(content[Object.keys(content)[0] ?? '']) : undefined

  return obj(first?.schema) ?? { type: 'string' }
}

/**
 * A `{placeholder}` the path uses but no parameter declares still has to be
 * supplied -- the runtime throws on a missing one. It is typed `string`, the
 * only honest reading of a path segment.
 */
function withUndeclaredPathParams(
  declared: IrParam[],
  placeholders: readonly string[],
  ids: ReadonlyMap<string, string>,
): IrParam[] {
  const have = new Set(declared.map((p) => p.name))
  const out = [...declared]
  for (const ph of placeholders) {
    const id = ids.get(ph) ?? ident(ph)
    if (have.has(id)) continue
    have.add(id)
    out.push({ name: id, type: { kind: 'string' }, required: true, doc: undefined })
  }

  return out
}

/** The base media type, lowercased, without parameters: `application/json`. */
function baseMediaType(mediaType: string): string {
  return (mediaType.split(';')[0] ?? '').trim().toLowerCase()
}

/**
 * Classify a media type. JSON is any `…/json` or `…+json`, WITH parameters
 * (`application/json; charset=utf-8` was classed non-JSON, so k8s's 70
 * responses typed as `unknown`), and `*\/*` -- a schema under "anything"
 * is still described as JSON.
 */
function encodingOf(mediaType: string): BodyEncoding {
  const base = baseMediaType(mediaType)
  if (base === '*/*' || base.endsWith('/json') || base.endsWith('+json')) return 'json'
  if (base === 'application/x-www-form-urlencoded') return 'form'
  if (base.startsWith('multipart/')) return 'multipart'
  if (base.startsWith('text/')) return 'text'

  return 'binary'
}

/** Preference order when a body offers several media types. */
const ENCODING_RANK: Readonly<Record<BodyEncoding, number>> = { json: 0, form: 1, multipart: 2, text: 3, binary: 4 }

/**
 * The request body (audit A11b honours `required`). A body on GET / HEAD is
 * DROPPED with a note: `fetch` rejects it outright (`Request with GET/HEAD
 * method cannot have body`), so a call that satisfied the old type could not
 * run — and Stripe alone declares 273 of them, each with an empty form body.
 */
function bodyOf(method: string, op: Json, at: string, ctx: Ctx): IrBody | undefined {
  const where = sub(at, 'requestBody')
  const rb = obj(deref(op.requestBody, where, ctx))
  if (!rb) return undefined
  if (method === 'GET' || method === 'HEAD') {
    ctx.notes.push({
      code: 'body-on-get',
      at: where,
      message: `${method} declares a requestBody, which fetch refuses to send — the body is dropped from the generated call. Move the data to query parameters in the spec.`,
    })

    return undefined
  }
  const required = rb.required === true
  const content = obj(rb.content)
  if (!content) return undefined
  const keys = Object.keys(content)
  if (keys.length === 0) return undefined
  const mediaType = [...keys].sort((a, b) => ENCODING_RANK[encodingOf(a)] - ENCODING_RANK[encodingOf(b)])[0] as string
  const encoding = encodingOf(mediaType)
  if (keys.length > 1) {
    ctx.notes.push({
      code: 'multiple-content-types',
      at: sub(where, 'content'),
      message: `${keys.length} media types (${keys.join(', ')}) — generated code sends ${mediaType}.`,
    })
  }
  const media = obj(content[mediaType]) ?? {}
  const schema = obj(media.schema)
  if (encoding === 'text') return { mediaType, encoding, required, type: { kind: 'string' } }
  if (encoding === 'binary') return { mediaType, encoding, required, type: { kind: 'string', format: 'binary' } }
  const example = exampleOf(media, schema, sub(where, 'content', mediaType), ctx)
  const type = schema ? toType(schema, sub(where, 'content', mediaType, 'schema'), ctx) : { kind: 'unknown' as const, reason: 'no schema' }

  return {
    mediaType,
    encoding,
    required,
    type,
    fieldEncoding: encoding === 'form' ? fieldEncodingOf(obj(media.encoding)) : undefined,
    ...(example !== undefined ? { example } : {}),
  }
}

/**
 * The example a parameter or media type carries, in OpenAPI's precedence:
 * its own `example`, then the first `examples` entry's inline `value`, then
 * the schema's `example`.
 *
 * An `examples` entry may be a Reference Object (`$ref:
 * '#/components/examples/x'`) -- a shared example is the normal reason to
 * reach for the map at all -- so each entry is resolved, through a chain of
 * references if need be, before its `value` is read. An `externalValue` is
 * still skipped: it names a URL, and generation reads the spec, not the web.
 * (A reference into ANOTHER file is inlined by the bundler before this runs.)
 *
 * Only JSON values survive: the result is emitted into source (`@example`,
 * preview args), and a YAML date or a function-typed value has no literal.
 */
function exampleOf(holder: Json, schema: Json | undefined, at: string, ctx: Ctx): unknown {
  if (holder.example !== undefined) return jsonValue(holder.example)
  const examples = obj(holder.examples)
  if (examples) {
    for (const key of Object.keys(examples)) {
      const entry = resolveChain(examples[key], sub(at, 'examples', key), ctx)
      if (entry && entry.value !== undefined) return jsonValue(entry.value)
    }
  }

  return schema?.example !== undefined ? jsonValue(schema.example) : undefined
}

/**
 * Follow `$ref` until a non-reference object. A cycle (`a -> b -> a`) is
 * reported and yields nothing rather than looping.
 */
function resolveChain(node: unknown, at: string, ctx: Ctx): Json | undefined {
  const seen = new Set<string>()
  let cur = obj(node)
  while (cur && typeof cur.$ref === 'string') {
    const ref = cur.$ref
    if (seen.has(ref)) {
      ctx.notes.push({ code: 'unsupported-ref', at, message: `\`$ref\` \`${ref}\` is part of a reference cycle — ignored.` })
      return undefined
    }
    seen.add(ref)
    cur = obj(deref(cur, at, ctx))
  }

  return cur
}

/**
 * A Path Item Object, following a `$ref` (3.1 `components.pathItems`, or a
 * path item shared between two paths). Fields written beside the `$ref` win
 * over the target's, as for any other 3.1 reference with siblings.
 */
function pathItemOf(raw: unknown, at: string, ctx: Ctx): Json | undefined {
  const o = obj(raw)
  if (!o || typeof o.$ref !== 'string') return o
  const target = resolveChain(o, at, ctx)
  if (!target) return undefined
  const siblings: Json = {}
  for (const [k, v] of Object.entries(o)) if (k !== '$ref') siblings[k] = v

  return { ...target, ...siblings }
}

/** `value` when it round-trips through JSON unchanged in kind, else `undefined`. */
function jsonValue(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (Array.isArray(value)) {
    const items = value.map(jsonValue)
    return items.some((v) => v === undefined) ? undefined : items
  }
  if (typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const j = jsonValue(v)
      if (j === undefined) return undefined
      out[k] = j
    }

    return out
  }

  return undefined
}

/** `externalDocs` with an http(s) URL; anything else is not a link worth emitting. */
function externalDocsOf(value: unknown): { url: string; description?: string | undefined } | undefined {
  const ed = obj(value)
  const url = ed ? str(ed.url) : undefined
  if (!ed || !url || !/^https?:\/\//.test(url)) return undefined

  return { url, description: str(ed.description) }
}

/** A form body's `encoding` map, reduced to style/explode per property. */
function fieldEncodingOf(encoding: Json | undefined): Record<string, IrFieldEncoding> | undefined {
  if (!encoding) return undefined
  const out: Record<string, IrFieldEncoding> = {}
  const styles = new Set(['form', 'deepObject', 'spaceDelimited', 'pipeDelimited', 'tabDelimited'])
  for (const key of Object.keys(encoding).sort()) {
    const e = obj(encoding[key])
    if (!e) continue
    const style = typeof e.style === 'string' && styles.has(e.style) ? (e.style as IrFieldEncoding['style']) : undefined
    const explode = typeof e.explode === 'boolean' ? e.explode : undefined
    if (style !== undefined || explode !== undefined) out[key] = { style, explode }
  }

  return Object.keys(out).length > 0 ? out : undefined
}

function responseOf(op: Json, at: string, ctx: Ctx): Pick<IrOperation, 'response' | 'responseMedia' | 'stream' | 'errors'> {
  const responses = obj(op.responses)
  if (!responses) return {}
  const rAt = sub(at, 'responses')
  // First 2xx wins, numerically, so `200` beats `201` deterministically. A
  // `2XX` RANGE counts too, after the explicit codes (OpenAPI: an explicit
  // code takes precedence over the range); ignoring it typed the response
  // `void` and the generated call discarded the body.
  const keys = Object.keys(responses)
  const successes = [...keys.filter((k) => /^2\d\d$/.test(k)).sort(), ...keys.filter((k) => /^2XX$/i.test(k))]
  const ok = successes[0]
  const chosen = ok ?? (responses.default !== undefined ? 'default' : undefined)

  // What the typed result does NOT carry: a different success shape.
  const withBody = (k: string): boolean => Object.keys(obj(obj(deref(responses[k], sub(rAt, k), ctx))?.content) ?? {}).length > 0
  const others = successes.slice(1).filter(withBody)
  if (others.length > 0) {
    ctx.notes.push({
      code: 'other-success-responses',
      at: rAt,
      message: `only \`${ok}\` is typed; the ${others.map((k) => `\`${k}\``).join(', ')} response${others.length > 1 ? 's are' : ' is'} decoded as if ${others.length > 1 ? 'they were' : 'it were'} \`${ok}\`.`,
    })
  }
  const errors = errorResponsesOf(responses, chosen, rAt, ctx)

  const typedErrors = errors.length > 0 ? { errors } : {}
  if (!chosen) return typedErrors
  const cAt = sub(rAt, chosen)
  const res = obj(deref(responses[chosen], cAt, ctx))
  const headers = Object.keys(obj(res?.headers) ?? {}).sort()
  if (headers.length > 0) {
    ctx.notes.push({
      code: 'response-headers',
      at: sub(cAt, 'headers'),
      message: `response header${headers.length > 1 ? 's' : ''} ${headers.map((h) => `\`${h}\``).join(', ')} ${headers.length > 1 ? 'are' : 'is'} not exposed — the generated call resolves to the body only.`,
    })
  }
  const content = obj(res?.content)
  if (!content) return typedErrors

  return { ...pickResponseContent(content, cAt, ctx), ...typedErrors }
}

/**
 * The TYPED error responses of an operation: every `4xx`/`5xx` code, `4XX`/
 * `5XX` range and `default` with a JSON body, in the order a client matches
 * them (exact codes, ranges, `default`). One whose body is not JSON, or has no
 * schema, cannot be validated or typed -- that is the loss the
 * `error-responses` note reports. A `default` read as the success response
 * (no 2xx declared) is typed as the error body as well: it is the only
 * description the spec gives of a failure.
 */
function errorResponsesOf(responses: Json, chosen: string | undefined, rAt: string, ctx: Ctx): IrErrorResponse[] {
  const rank = (k: string): number => (/^\d{3}$/.test(k) ? 0 : k === 'default' ? 2 : 1)
  const keys = Object.keys(responses)
    // A `default` that is ALSO the success response (the operation declares no
    // 2xx) is carried through as the typed ERROR body too: it describes every
    // status the spec did not list, failures included, and dropping it here
    // left every rejection's `body` untyped.
    .filter((k) => (k !== chosen || k === 'default') && (/^[45](\d\d|XX)$/i.test(k) || k === 'default'))
    .sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))
  const out: IrErrorResponse[] = []
  const untyped: string[] = []
  for (const key of keys) {
    const eAt = sub(rAt, key)
    const content = obj(obj(deref(responses[key], eAt, ctx))?.content)
    if (!content || Object.keys(content).length === 0) continue
    const json = Object.keys(content).find((k) => encodingOf(k) === 'json')
    const schema = json ? obj(obj(content[json])?.schema) : undefined
    if (!json || !schema) {
      untyped.push(key)
      continue
    }
    out.push({ status: key === 'default' ? key : key.toUpperCase(), type: toType(schema, sub(eAt, 'content', json, 'schema'), ctx) })
  }
  if (untyped.length > 0) {
    ctx.notes.push({
      code: 'error-responses',
      at: rAt,
      message: `error response${untyped.length > 1 ? 's' : ''} ${untyped.map((k) => `\`${k}\``).join(', ')} ${untyped.length > 1 ? 'have' : 'has'} no JSON schema, so ${untyped.length > 1 ? 'their bodies are' : 'its body is'} not typed — the rejection's \`body\` is \`unknown\` for ${untyped.length > 1 ? 'those statuses' : 'that status'}.`,
    })
  }

  return out
}

/**
 * Choose a response media type.
 *
 * JSON wins when present. When it is not, the choice is REPORTED — a generated
 * client that silently decodes `text/csv` as JSON fails at runtime, far from
 * the spec line that caused it.
 */
function pickResponseContent(
  content: Json,
  at: string,
  ctx: Ctx,
): Pick<IrOperation, 'response' | 'responseMedia' | 'stream'> {
  const keys = Object.keys(content)
  // A streaming media type is read ALONGSIDE the primary choice, not instead
  // of it: an API offering `application/json` AND `text/event-stream` (the
  // OpenAI shape) gets both a plain endpoint and a stream.
  const streaming = keys.find((k) => streamFormatOf(k) !== undefined)
  const stream = streaming ? streamOf(streaming, content[streaming], sub(at, 'content', streaming), ctx) : undefined
  const withStream = <T extends object>(r: T): T & Pick<IrOperation, 'stream'> => (stream ? { ...r, stream } : r)
  // A stream media type is never the JSON pick, even `application/stream+json`.
  const json = keys.find((k) => encodingOf(k) === 'json' && streamFormatOf(k) === undefined)
  if (!json) {
    // A non-JSON response is not a LOSS (audit B4): the client decodes it as
    // text, a Blob or a stream by media type. Noted only when a choice was made.
    const first = streaming ?? keys[0]
    if (!first) return {}
    if (keys.length > 1) {
      ctx.notes.push({
        code: 'multiple-content-types',
        at: sub(at, 'content'),
        message: `no JSON media type (found ${keys.join(', ')}) — the client decodes \`${first}\`.`,
      })
    }

    return withStream({ response: { kind: 'unknown', reason: `media type ${first}` }, responseMedia: first })
  }
  const others = keys.filter((k) => k !== streaming)
  if (others.length > 1) {
    ctx.notes.push({
      code: 'multiple-content-types',
      at: sub(at, 'content'),
      message: `${others.length} media types (${others.join(', ')}) — generated code uses ${json}.`,
    })
  }
  const schema = obj(obj(content[json])?.schema)

  return withStream({
    response: schema ? toType(schema, sub(at, 'content', json, 'schema'), ctx) : { kind: 'unknown', reason: 'no schema' },
  })
}

/**
 * A stream's generated names (`<op>Stream`, `use<Op>Stream`) must not collide
 * with another operation's (`getLogsStream`, `useGetLogsStream`). A clash
 * would emit two declarations of one name — a module that does not load — so
 * the stream is dropped and the loss NOTED; the plain endpoint still works.
 */
function dropClashingStreams(ops: IrOperation[], ctx: Ctx): void {
  const ids = new Set(ops.map((o) => o.id))
  for (const op of ops) {
    if (!op.stream || !ids.has(`${op.id}Stream`)) continue
    ctx.notes.push({
      code: 'invalid-stream',
      at: ctx.opAt.get(op) ?? '#/paths',
      message: `the stream for \`${op.id}\` would be named \`${op.id}Stream\`, which is already an operation. The stream is not generated; rename one operationId.`,
    })
    op.stream = undefined
  }
}

/**
 * What ONE event of a streaming response carries (see {@link IrStream}).
 *
 * OpenAPI 3.2 `itemSchema` is the authoritative source. For SSE it describes
 * the whole event (`{ event, data, id, retry }`), so the payload type is its
 * `data` property — through `contentSchema` when `data` is JSON-in-a-string.
 * Before 3.2 the media type's `schema` is the event type by convention, and a
 * bare `type: string` means the data is plain text. Every reading that had to
 * be guessed is NOTED, so the report says why events are `unknown`.
 */
function streamOf(media: string, node: unknown, at: string, ctx: Ctx): IrStream {
  const format = streamFormatOf(media) as 'sse' | 'ndjson'
  const mo = obj(deref(node, at, ctx)) ?? {}
  // RAW nodes are what `toType` converts — a `$ref` must reach it intact, or
  // the event loses its model NAME and becomes an anonymous inline copy. The
  // DEREFERENCED form is only for looking inside (`type`, `properties`).
  const rawItem = obj(mo.itemSchema)
  const rawSchema = obj(mo.schema)
  const item = rawItem ? obj(deref(rawItem, sub(at, 'itemSchema'), ctx)) : undefined
  const schema = rawSchema ? obj(deref(rawSchema, sub(at, 'schema'), ctx)) : undefined
  const noteEvent = (message: string): void => {
    ctx.notes.push({ code: 'stream-event', at, message })
  }
  if (format === 'sse') {
    if (rawItem && item) {
      const dataAt = sub(at, 'itemSchema', 'properties', 'data')
      const rawData = obj(obj(item.properties)?.data)
      const data = rawData ? obj(deref(rawData, dataAt, ctx)) : undefined
      if (rawData && data) {
        const inner = obj(data.contentSchema)
        if (inner) return { format, media, data: 'json', event: toType(inner, sub(dataAt, 'contentSchema'), ctx) }
        return data.type === 'string' || data.type === undefined
          ? { format, media, data: 'text', event: { kind: 'string' } }
          : { format, media, data: 'json', event: toType(rawData, dataAt, ctx) }
      }
      noteEvent('`itemSchema` has no `data` property — it is read as the type of each event\'s JSON `data`.')

      return { format, media, data: 'json', event: toType(rawItem, sub(at, 'itemSchema'), ctx) }
    }
    if (!rawSchema || !schema) {
      noteEvent('no event schema — each event\'s `data` arrives as the raw string. Declare `itemSchema`, or name a model in the `streams` config.')
      return { format, media, data: 'text', event: { kind: 'string' } }
    }
    if (schema.type === 'string') return { format, media, data: 'text', event: { kind: 'string' } }

    return { format, media, data: 'json', event: toType(rawSchema, sub(at, 'schema'), ctx) }
  }
  if (rawItem) return { format, media, data: 'json', event: toType(rawItem, sub(at, 'itemSchema'), ctx) }
  if (!rawSchema || !schema) {
    noteEvent('no line schema — each NDJSON value arrives as `unknown`. Declare `itemSchema`, or name a model in the `streams` config.')
    return { format, media, data: 'json', event: { kind: 'unknown', reason: 'no schema' } }
  }
  const items = obj(schema.items)
  if (schema.type === 'array' && items) {
    // A common pre-3.2 spelling: "the body is a list of these". Each LINE is
    // one item, so the item type is the event type.
    noteEvent('an `array` schema on an NDJSON response is read as its `items` — one item per line.')
    return { format, media, data: 'json', event: toType(items, sub(at, 'schema', 'items'), ctx) }
  }

  return { format, media, data: 'json', event: toType(rawSchema, sub(at, 'schema'), ctx) }
}

/** Resolve a local `$ref`. Remote refs are refused rather than fetched. */
function deref(node: unknown, at: string, ctx: Ctx): unknown {
  const o = obj(node)
  if (!o) return node
  const ref = str(o.$ref)
  if (!ref) return node
  if (!ref.startsWith('#/')) {
    ctx.notes.push({
      code: 'unsupported-ref',
      at,
      message: `\`$ref\` \`${ref}\` points into another document, which was not read — generate from the spec FILE (so relative refs resolve), or \`lathe pull\` a remote spec, which bundles every document it references.`,
    })

    return { }
  }
  let cur: unknown = ctx.spec
  for (const seg of ref.slice(2).split('/')) {
    const key = decodePointerSegment(seg)
    cur = obj(cur)?.[key]
    if (cur === undefined) {
      ctx.notes.push({ code: 'unsupported-ref', at, message: `$ref \`${ref}\` does not resolve.` })
      return {}
    }
  }

  return cur
}

/**
 * Convert a JSON-Schema-ish node to an IR type.
 *
 * Nullability is resolved HERE, for every node, rather than by the caller that
 * happens to hold a property: 3.0 `nullable: true` and 3.1 `type: [X, 'null']`
 * mean the same thing wherever they appear -- a component model, an array
 * item, a response root, a parameter. Resolving it only for direct object
 * properties (what this used to do) dropped it on GitHub's 63 `nullable-*`
 * component models, and every one of their 414 uses then rejected `null`.
 */
function toType(schema: Json, at: string, ctx: Ctx): IrType {
  const inner = toTypeNonNull(schema, at, ctx)
  if (!declaresNull(schema)) return inner

  return isOpen(inner, ctx) ? { kind: 'nullable', inner } : nullable(inner)
}

/** 3.0 `nullable: true`, or `null` among 3.1's `type` list. */
function declaresNull(schema: Json): boolean {
  if (schema.nullable === true) return true
  return Array.isArray(schema.type) && schema.type.some((t) => t === 'null')
}

/** Wrap in `nullable`, collapsing the cases where that adds nothing. */
function nullable(inner: IrType): IrType {
  if (inner.kind === 'null' || inner.kind === 'nullable' || inner.kind === 'unknown') return inner
  return { kind: 'nullable', inner }
}

function toTypeNonNull(schema: Json, at: string, ctx: Ctx): IrType {
  const ref = str(schema.$ref)
  if (ref) {
    // 3.1 gives `$ref` siblings meaning (JSON Schema 2020-12: a `$ref` is one
    // more assertion, not a replacement), and 3.0 authors write them anyway:
    // `{ $ref: Name, maxLength: 20 }`, `{ $ref: Base, required: [id] }`.
    // Ignoring them (what happened before) dropped the constraint. A `$ref`
    // with CONSTRAINING siblings is the allOf of the two; annotation-only
    // siblings (description, readOnly, nullable, …) are read where they
    // always were and leave the plain reference -- and its model name -- alone.
    const siblings = constrainingSiblings(schema)
    if (!siblings) return refType(ref, schema, at, ctx)
    return mergeParts(
      [
        { type: refType(ref, schema, at, ctx), required: [] },
        { type: toTypeNonNull(siblings, at, ctx), required: stringList(siblings.required) },
      ],
      at,
      ctx,
    )
  }

  // allOf: merge object members. This is how specs express inheritance, and
  // flattening is the only representation the targets have.
  const allOf = arr(schema.allOf)
  if (allOf.length > 0) return mergeAllOf(allOf, schema, at, ctx)

  // An EMPTY `oneOf`/`anyOf` falls through to the type switch and lands on
  // `unknown` anyway, which is safe -- but silently. A spec that declares a
  // union of nothing is worth saying out loud.
  const oneOf = arr(schema.oneOf)
  const anyOf = arr(schema.anyOf)
  const declaredUnion = Array.isArray(schema.oneOf) || Array.isArray(schema.anyOf)
  if (declaredUnion && oneOf.length === 0 && anyOf.length === 0) {
    ctx.notes.push({ code: 'unsupported-schema', at, message: 'empty oneOf/anyOf - typed as unknown.' })
    return { kind: 'unknown', reason: 'empty union' }
  }
  if (oneOf.length > 0 || anyOf.length > 0) {
    // The WIRE name. It was `ident()`-ed, which turned `pet_type` into
    // `petType` -- a key no member has, so `s.discriminatedUnion` threw at
    // module import in dev and made every member unreachable in production.
    const discriminator = str(obj(schema.discriminator)?.propertyName)
    const unions: IrType[] = []
    if (oneOf.length > 0) {
      unions.push({
        kind: 'union',
        options: oneOf.map((o, i) => toType(obj(o) ?? {}, sub(at, 'oneOf', i), ctx)),
        discriminator,
        declared: declaredDiscriminator(schema, oneOf),
      })
    }
    if (anyOf.length > 0) {
      unions.push({
        kind: 'union',
        options: anyOf.map((o, i) => toType(obj(o) ?? {}, sub(at, 'anyOf', i), ctx)),
        discriminator: oneOf.length > 0 ? undefined : discriminator,
        declared: oneOf.length > 0 ? undefined : declaredDiscriminator(schema, anyOf),
      })
    }
    // Properties NEXT TO the union are shared by every member (GitHub 14,
    // OpenAI 2), and a schema with both `oneOf` and `anyOf` must satisfy both.
    // Each was silently dropped; both are an allOf of their parts, so they
    // take the same merge.
    const base = siblingObject(schema)
    if (unions.length === 1 && !base) return unions[0] as IrType
    if (unions.length === 1 && base) {
      // Merge per member from the RAW member, so a member that only adds
      // `required: [x]` to the shared properties keeps that requirement.
      const baseType = toTypeNonNull(base, at, ctx)
      const members = oneOf.length > 0 ? oneOf : anyOf
      const union = unions[0] as Extract<IrType, { kind: 'union' }>

      return {
        kind: 'union',
        options: members.map((m, i) =>
          mergeParts(
            [
              { type: baseType, required: [] },
              { type: union.options[i] as IrType, required: stringList(obj(m)?.required) },
            ],
            at,
            ctx,
          ),
        ),
        discriminator: union.discriminator,
        declared: union.declared,
      }
    }
    const parts: MergePart[] = []
    if (base) parts.push({ type: toTypeNonNull(base, at, ctx), required: stringList(schema.required) })
    for (const u of unions) parts.push({ type: u, required: [] })

    return mergeParts(parts, at, ctx)
  }

  // `const` (3.1) and `enum` are both a closed set of values, so they share a
  // kind. A `const` is the 3.1 spelling of a discriminator tag; typing it
  // `unknown` (what happened before) accepted any value at all.
  if ('const' in schema) {
    const v = schema.const
    if (isLiteral(v)) return enumOf([v])
    ctx.notes.push({
      code: 'unsupported-const',
      at: sub(at, 'const'),
      message: `\`const: ${JSON.stringify(v)}\` is not a JSON scalar, so it is not enforced — typed as unknown.`,
    })

    return { kind: 'unknown', reason: 'non-scalar const' }
  }
  if (Array.isArray(schema.enum)) {
    const values = schema.enum.filter(isLiteral)
    if (values.length === schema.enum.length && values.length > 0) return enumOf(values)
    if (values.length === 0) return unsupported(at, ctx, '`enum` with no scalar values')
    ctx.notes.push({
      code: 'unsupported-schema',
      at,
      message: `enum holds ${schema.enum.length - values.length} non-scalar value(s) -- kept the ${values.length} scalar one(s); the rest are not accepted.`,
    })

    return enumOf(values)
  }

  // OpenAPI 3.1 allows a LIST of types. `null` among them was handled by the
  // caller; more than one remaining type is a union of each (it used to keep
  // only the first, so `[string, integer]` rejected every integer).
  const rawType = schema.type
  const types = Array.isArray(rawType) ? rawType.map(String) : rawType === undefined ? [] : [String(rawType)]
  const nonNull = types.filter((t) => t !== 'null')
  if (types.length > 0 && nonNull.length === 0) return { kind: 'null' }
  if (nonNull.length > 1) {
    return {
      kind: 'union',
      options: nonNull.map((t) => toTypeNonNull({ ...schema, type: t, nullable: undefined }, at, ctx)),
      discriminator: undefined,
    }
  }
  const t = nonNull[0] ?? inferType(schema)

  switch (t) {
    case 'string':
      return stringType(schema)
    case 'integer':
    case 'number':
      if (schema.format === 'int64') {
        ctx.int64At.add(at)
        if (ctx.int64 === 'bigint') return bigintType(schema)
      }

      return numberType(schema, t === 'integer')
    case 'boolean':
      return { kind: 'boolean' }
    case 'array': {
      const items = obj(schema.items)

      return listType(schema, items ? toType(items, sub(at, 'items'), ctx) : { kind: 'unknown', reason: 'array without items' })
    }
    case 'object':
    case undefined: {
      const props = obj(schema.properties)
      if (!props) {
        // A bare `{}` / `type: object` with no properties is a free-form map.
        const ap = schema.additionalProperties
        if (ap && typeof ap === 'object') {
          return { kind: 'object', fields: [], additional: toType(ap as Json, sub(at, 'additionalProperties'), ctx) }
        }
        if (t === 'object' || ap === true) return { kind: 'object', fields: [], additional: { kind: 'unknown', reason: 'free-form object' } }

        const free: IrType = { kind: 'unknown', reason: 'schema declares no type' }
        const limits = limitsOf(schema)
        if (limits.length > 0) ctx.limits.set(free, limits)

        return free
      }

      return { kind: 'object', fields: fieldsOf(schema, props, at, ctx), additional: undefined }
    }
    default:
      return unsupported(at, ctx, `unsupported type \`${String(t)}\``)
  }
}

/**
 * A `$ref`: a component model by name, anything else inlined -- and, when
 * inlining finds the pointer RECURSIVE, hoisted into a named model.
 *
 * Only `#/components/schemas/*` refs became models, so a recursive schema
 * anywhere else (`#/$defs/Node`, a pointer into a property) was inlined
 * forever: Bun's proper tail calls turned the recursion into a silent hang, and
 * V8 overflowed the stack. `lathe check` in CI hung with it. A recursive
 * pointer now closes through `kind: 'ref'` exactly like a component model, so
 * the emitters' existing cycle handling (`lazy`) applies. A cycle made only of
 * refs (`X: $ref Y`, `Y: $ref X`) describes no value at all; that is reported
 * as `cyclic-ref` and typed `unknown`.
 */
function refType(ref: string, schema: Json, at: string, ctx: Ctx): IrType {
  const key = ref.startsWith('#/components/schemas/') ? ref.slice('#/components/schemas/'.length) : undefined
  const name = key !== undefined ? ctx.modelNames.get(decodePointerSegment(key)) : undefined
  if (name) return { kind: 'ref', name }
  const hoisted = ctx.hoisted.get(ref)
  if (hoisted) return { kind: 'ref', name: hoisted }
  const known = ctx.pointers.get(ref)
  if (known) return known

  const open = ctx.refStack.findIndex((f) => f.ref === ref)
  if (open !== -1) {
    // Re-entered while resolving itself. Every frame from there to here being
    // a bare `$ref` means the cycle never passes through a schema.
    if (ctx.refStack.slice(open).every((f) => f.pure)) {
      ctx.notes.push({
        code: 'cyclic-ref',
        at,
        message: `\`$ref\` \`${ref}\` resolves back to itself through references alone, so it describes no value — typed as unknown.`,
      })

      return { kind: 'unknown', reason: `cyclic $ref ${ref}` }
    }
    ctx.reentered.add(ref)
    let synthetic = ctx.hoisted.get(ref)
    if (!synthetic) {
      synthetic = claimName(ref.split('/').pop() || 'Schema', ctx)
      ctx.hoisted.set(ref, synthetic)
    }

    return { kind: 'ref', name: synthetic }
  }

  const target = obj(deref(schema, at, ctx))
  if (!target) return { kind: 'unknown', reason: `unresolved $ref ${ref}` }
  ctx.refStack.push({ ref, pure: typeof target.$ref === 'string' && Object.keys(target).length === 1 })
  const t = toType(target, at, ctx)
  ctx.refStack.pop()
  const synthetic = ctx.hoisted.get(ref)
  if (synthetic && ctx.reentered.has(ref)) {
    ctx.extraModels.push({ name: synthetic, type: t, doc: str(target.description) ?? str(target.title), stem: ctx.stems.get(synthetic) })
    ctx.reentered.delete(ref)
    return { kind: 'ref', name: synthetic }
  }
  ctx.pointers.set(ref, t)
  markCopied(t.kind === 'nullable' ? t.inner : t, ref, ctx)

  return t
}

/**
 * Keywords next to a `$ref` that ANNOTATE rather than constrain. They are read
 * elsewhere (a property's description, readOnly, nullable, deprecated) or not at
 * all, and never turn a named reference into an inline merge.
 */
const REF_ANNOTATIONS = new Set([
  '$ref', 'description', 'title', 'summary', 'example', 'examples', 'default', 'deprecated',
  'readOnly', 'writeOnly', 'nullable', 'externalDocs', 'xml', '$comment', '$id', '$schema', '$anchor',
  // A bare `type` restating the target's own kind constrains nothing new.
  'type',
])

/** The constraining keywords next to a `$ref`, as a schema, or undefined. */
function constrainingSiblings(schema: Json): Json | undefined {
  const rest: Json = {}
  for (const [k, v] of Object.entries(schema)) {
    if (REF_ANNOTATIONS.has(k) || k.startsWith('x-')) continue
    rest[k] = v
  }
  if (Object.keys(rest).length === 0) return undefined
  if (typeof schema.type === 'string' || Array.isArray(schema.type)) rest.type = schema.type

  return rest
}

/** The type a schema with no `type` keyword implies by its other keywords. */
function inferType(schema: Json): string | undefined {
  if (schema.items !== undefined) return 'array'
  if (schema.properties !== undefined || schema.additionalProperties !== undefined) return 'object'
  if (typeof schema.minLength === 'number' || typeof schema.maxLength === 'number' || typeof schema.pattern === 'string') {
    return 'string'
  }

  return undefined
}

function unsupported(at: string, ctx: Ctx, what: string): IrType {
  ctx.notes.push({ code: 'unsupported-schema', at, message: `${what} — typed as unknown.` })
  return { kind: 'unknown', reason: what }
}

function isLiteral(v: unknown): v is IrLiteral {
  return v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))
}

/** An enum, with `null` lifted out into `nullable` so emitters see one shape. */
function enumOf(values: readonly IrLiteral[]): IrType {
  const unique = [...new Set(values)]
  const nonNull = unique.filter((v) => v !== null)
  if (nonNull.length === 0) return { kind: 'null' }
  const e: IrType = { kind: 'enum', values: nonNull }

  return nonNull.length === unique.length ? e : { kind: 'nullable', inner: e }
}

function stringType(schema: Json): IrType {
  const fmt = str(schema.format)
  const format = fmt && (FORMATS as readonly string[]).includes(fmt) ? (fmt as StringFormat) : undefined
  return {
    kind: 'string',
    format,
    minLength: count(schema.minLength),
    maxLength: count(schema.maxLength),
    pattern: str(schema.pattern),
  }
}

/**
 * One note for every `format: int64` number in the spec.
 *
 * A JSON number past 2^53 - 1 is ROUNDED by `JSON.parse`, before any schema
 * runs, so no generated type can recover it: mapping the field to `bigint` or a
 * string validates a value that is already wrong. The honest fix lives at parse
 * time (a reviver, or the server sending the id as a string), so this is
 * reported, not papered over. Aggregated because an int64-heavy spec would
 * otherwise bury every other loss under hundreds of identical lines.
 */
function noteInt64(ctx: Ctx): void {
  // Under `int64: 'bigint'` the value is decoded from its source text and
  // carried as a bigint, so nothing is rounded and there is nothing to report.
  if (ctx.int64At.size === 0 || ctx.int64 === 'bigint') return
  const all = [...ctx.int64At]
  const first = all[0] as string
  const more = all.length > 1 ? ` (and ${all.length - 1} more)` : ''
  ctx.notes.push({
    code: 'int64-precision',
    at: first,
    message: `${all.length} \`format: int64\` number${all.length === 1 ? '' : 's'}${more} — JSON.parse rounds any value past 2^53 - 1 (9007199254740991) before validation runs, so such values arrive silently rounded. Typed as \`number\`. Set \`int64: 'bigint'\` to decode them losslessly as \`bigint\` (web), or have the API send the value as a string.`,
  })
}

/**
 * A `format: int64` integer under `int64: 'bigint'`.
 *
 * The same bounds as {@link numberType}, with one extra rule: a bound past
 * 2^53 - 1 was ROUNDED when the spec text itself was parsed (the spec is JSON
 * or YAML, read into doubles like any other), so enforcing it would enforce
 * the wrong number -- `maximum: 9223372036854775807` reads as 2^63, which
 * admits a value one past the real bound. Such a bound is dropped; at that
 * magnitude it only restates the int64 range anyway.
 */
function bigintType(schema: Json): IrBigIntType {
  const n = numberType(schema, true)
  const exact = (v: number | undefined): number | undefined =>
    v !== undefined && Number.isSafeInteger(v) ? v : undefined

  return {
    kind: 'bigint',
    minimum: exact(n.minimum),
    maximum: exact(n.maximum),
    exclusiveMinimum: exact(n.exclusiveMinimum),
    exclusiveMaximum: exact(n.exclusiveMaximum),
    multipleOf: exact(n.multipleOf),
  }
}

function numberType(schema: Json, integer: boolean): IrNumberType {
  // 3.0 spells a strict bound as `minimum: 5, exclusiveMinimum: true`; 3.1 as
  // `exclusiveMinimum: 5`. Both normalize to the number. Reading the 3.0 form
  // as an inclusive `minimum` (what happened before) accepted the bound itself.
  let minimum = num(schema.minimum)
  let maximum = num(schema.maximum)
  let exclusiveMinimum = num(schema.exclusiveMinimum)
  let exclusiveMaximum = num(schema.exclusiveMaximum)
  if (schema.exclusiveMinimum === true && minimum !== undefined) {
    exclusiveMinimum = minimum
    minimum = undefined
  }
  if (schema.exclusiveMaximum === true && maximum !== undefined) {
    exclusiveMaximum = maximum
    maximum = undefined
  }
  const multipleOf = num(schema.multipleOf)

  return {
    kind: 'number',
    integer,
    minimum,
    maximum,
    exclusiveMinimum,
    exclusiveMaximum,
    multipleOf: multipleOf !== undefined && multipleOf > 0 ? multipleOf : undefined,
  }
}

function listType(schema: Json, items: IrType): IrType {
  return {
    kind: 'array',
    items,
    minItems: count(schema.minItems),
    maxItems: count(schema.maxItems),
    uniqueItems: schema.uniqueItems === true ? true : undefined,
  }
}

/** The limits of a schema without a type: `maximum` limits a number and `minItems` a list, and neither says anything about other values. */
function limitsOf(schema: Json): IrType[] {
  const has = (...keys: string[]): boolean => keys.some((k) => schema[k] !== undefined)
  const limits: IrType[] = []
  if (has('minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf')) limits.push(numberType(schema, false))
  if (has('minItems', 'maxItems', 'uniqueItems')) limits.push(listType(schema, { kind: 'unknown', reason: 'array without items' }))

  return limits
}

function fieldsOf(schema: Json, props: Json, at: string, ctx: Ctx): IrField[] {
  const required = new Set(arr(schema.required).filter((r): r is string => typeof r === 'string'))
  const out: IrField[] = []
  for (const key of Object.keys(props)) {
    const p = obj(props[key])
    if (!p) continue
    out.push({
      name: key,
      type: toType(p, sub(at, 'properties', key), ctx),
      required: required.has(key),
      doc: str(p.description) ?? str(p.title),
      example: p.example,
      deprecated: p.deprecated === true ? true : undefined,
      readOnly: p.readOnly === true ? true : undefined,
      writeOnly: p.writeOnly === true ? true : undefined,
    })
  }

  return out
}

/** One operand of an `allOf`-style merge. */
interface MergePart {
  type: IrType
  /** A part's own `required` list -- `{ required: [x] }` has no properties at all. */
  required: readonly string[]
}

/** A part that only says which fields are required. */
function requiredOnly(required: readonly string[]): MergePart {
  return { type: { kind: 'unknown', reason: 'constraint only' }, required }
}

function stringList(v: unknown): string[] {
  return arr(v).filter((x): x is string => typeof x === 'string')
}

/** The object-shaped siblings of a union or allOf, as a schema, if any. */
function siblingObject(schema: Json): Json | undefined {
  if (!obj(schema.properties) && schema.additionalProperties === undefined) return undefined
  return {
    type: 'object',
    properties: schema.properties,
    required: schema.required,
    additionalProperties: schema.additionalProperties,
  }
}

/** `{ type: object }`, with nothing next to it but annotations and `required`. */
function isBareObject(schema: Json): boolean {
  const { required: _required, ...rest } = schema

  return schema.type === 'object' && schema.nullable !== true && schema.$ref === undefined && constrainingSiblings(rest) === undefined
}

/**
 * Whether every value of a schema is an object, as this file reads it. `known` holds the answers so far. A schema that
 * leads back to itself counts as unproven there: the caller then keeps a limit that may not be needed.
 */
function isObjectSchema(schema: Json, ctx: Ctx, known: Map<Json, boolean> = new Map()): boolean {
  const seen = known.get(schema)
  if (seen !== undefined) return seen
  known.set(schema, false)
  const proven = (member: unknown): boolean => isObjectSchema(obj(member) ?? {}, ctx, known)
  const unions = [arr(schema.oneOf), arr(schema.anyOf)].filter((members) => members.length > 0)
  let answer: boolean
  if (declaresNull(schema)) answer = false
  // An unresolvable reference is reported where it is converted.
  else if (str(schema.$ref)) answer = proven(deref(schema, '', { ...ctx, notes: [] }))
  else if (arr(schema.allOf).length > 0) answer = arr(schema.allOf).some(proven)
  else if (unions.length > 0) answer = unions.every((members) => members.every(proven))
  else if ('const' in schema || Array.isArray(schema.enum)) answer = false
  else answer = (schema.type === undefined ? inferType(schema) : String(schema.type)) === 'object'
  known.set(schema, answer)

  return answer
}

/** Keywords that narrow a scalar or a list. */
const BOUNDS = [
  'enum', 'const', 'format', 'minLength', 'maxLength', 'pattern', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum',
  'multipleOf', 'items', 'minItems', 'maxItems', 'uniqueItems',
]

/** What stands next to an `allOf` and narrows a scalar or a list, as a schema: one more part of it. */
function ownBounds(schema: Json): Json | undefined {
  const own = Object.fromEntries(BOUNDS.filter((k) => schema[k] !== undefined).map((k) => [k, schema[k]]))
  if (Object.keys(own).length === 0) return undefined

  return schema.type === undefined ? own : { type: schema.type, ...own }
}

function mergeAllOf(parts: unknown[], self: Json, at: string, ctx: Ctx): IrType {
  const namesObject = parts.some((p) => str(obj(p)?.$ref) !== undefined && isObjectSchema(p as Json, ctx))
  const merged: MergePart[] = parts.map((p, i) => {
    const raw = obj(p) ?? {}
    // Next to a reference that is an object, `{ type: object }` only repeats that. It does not open the object to other
    // keys; an `additionalProperties` does, and is read.
    if (namesObject && isBareObject(raw)) return requiredOnly(stringList(raw.required))

    return { type: toType(raw, sub(at, 'allOf', i), ctx), required: stringList(raw.required) }
  })
  // Properties / required / additionalProperties declared ALONGSIDE the allOf
  // are one more part. A sibling `oneOf` is one more part too.
  const own = siblingObject(self)
  if (own) merged.push({ type: toTypeNonNull(own, at, ctx), required: [] })
  else if (Array.isArray(self.required)) merged.push(requiredOnly(stringList(self.required)))
  if (arr(self.oneOf).length > 0 || arr(self.anyOf).length > 0) {
    const { allOf: _allOf, properties: _p, required: _r, additionalProperties: _a, ...union } = self
    merged.push({ type: toTypeNonNull(union, at, ctx), required: [] })
  }
  const bounds = ownBounds(self)
  if (bounds) merged.push({ type: toTypeNonNull(bounds, at, ctx), required: [] })

  return mergeParts(merged, at, ctx)
}

/** Resolve a part through refs; a cyclic one contributes nothing. `followed` holds the names on the way here. */
function resolvePart(t: IrType, at: string, ctx: Ctx, followed: readonly string[] = []): { type: IrType; nullable: boolean } | undefined {
  settle(t, ctx)
  if (t.kind === 'nullable') {
    const inner = resolvePart(t.inner, at, ctx, followed)
    return inner ? { type: inner.type, nullable: true } : undefined
  }
  if (t.kind === 'ref') {
    const key = ctx.modelKeys.get(t.name)
    if (key !== undefined) {
      const target = followed.includes(t.name) ? undefined : modelType(key, ctx)
      if (target) return resolvePart(target, at, ctx, [...followed, t.name])
      // Still being converted: an allOf CYCLE. A schema that is "all of
      // itself and X" is just X, so the cyclic part contributes nothing.
      // Two models that are only names for each other say nothing either.
      ctx.notes.push({
        code: 'cyclic-ref',
        at,
        message: `allOf reaches \`${t.name}\` again while merging it — the cyclic part contributes no fields.`,
      })

      return undefined
    }
    const hoisted = ctx.extraModels.find((m) => m.name === t.name)
    if (hoisted) return resolvePart(hoisted.type, at, ctx)
  }

  return { type: t, nullable: false }
}

/** How many merged shapes a union distribution may produce before it gives up. */
const MAX_DISTRIBUTION = 64

/**
 * Merge the operands of an `allOf` (or a union with sibling properties).
 *
 * The previous flattening kept the FIRST declaration of each field and dropped
 * everything it could not flatten, silently:
 *
 *  - a required-only refinement (`allOf: [{$ref: Base}, {required: [x]}]`)
 *    left `x` optional -- `required` is now the union over every part;
 *  - a later part refining a field (`status: string` -> `status: enum`) lost
 *    the refinement -- a value now has to satisfy both (`refineTypes`);
 *  - a part that is itself a `oneOf` vanished whenever any fields existed --
 *    it now DISTRIBUTES: `A ∧ (B ∨ C)` is `(A ∧ B) ∨ (A ∧ C)`, keeping the
 *    discriminator;
 *  - sibling `additionalProperties` / nullability were dropped.
 *
 * A merge COPIES: the result holds the fields of every model it read, not their names. Three rules keep that from
 * nesting (#5596), where each copied field was itself a copy and the output doubled with every model:
 *
 *  - parts that say nothing (`{ description }`, the same reference twice) are left out, and a merge of ONE part is that
 *    part, unread: `allOf: [{ $ref: X }]` is `X` by name;
 *  - a merge below a model's root waits until no model is half converted (`putOff`). It needs the fields of models that
 *    may lead back to it; read in the middle, those looked like an `allOf` cycle and their fields became `unknown`;
 *  - a merged shape that contains itself, or is large and repeated, becomes a model (`nameCopiedShapes`).
 */
function mergeParts(parts: readonly MergePart[], at: string, ctx: Ctx): IrType {
  const speaking: MergePart[] = []
  for (const p of parts) {
    const silent = saysNothing(p.type, ctx) || speaking.some((q) => sameRef(p.type, q.type))
    if (!silent || p.required.length > 0) speaking.push(p)
  }
  if (speaking.every((p) => p.required.length === 0)) {
    const one = speaking.length === 1 ? speaking[0]?.type : oneName(speaking.map((p) => p.type))
    if (one) return one
  }
  const root = [...ctx.converting].at(-1)
  if (root !== undefined && at !== ptr('components', 'schemas', root)) return putOff('allOf', speaking, at, ctx, (all) => mergeNow(all, at, ctx))
  const merged = mergeNow(speaking, at, ctx)
  // Every model is converted, so what this merge put off can be done, unless a `$ref` outside the models is being read.
  if (root === undefined && ctx.refStack.length === 0) settleAll(ctx)

  return merged
}

/** Whether a merge can leave `t` out. */
function saysNothing(t: IrType, ctx: Ctx): boolean {
  return t.kind === 'unknown' && !isOpen(t, ctx) && !ctx.limits.has(t)
}

function sameRef(a: IrType, b: IrType): boolean {
  return a.kind === 'ref' && b.kind === 'ref' && a.name === b.name
}

/** The reference that all of these are, if it is the same one. It may be `null` if each of them may. */
function oneName(types: readonly IrType[]): IrType | undefined {
  const inner = (t: IrType): IrType => (t.kind === 'nullable' ? t.inner : t)
  const [first] = types
  if (!first || !types.every((t) => sameRef(inner(t), inner(first)))) return undefined

  return types.find((t) => t.kind === 'ref') ?? first
}

/**
 * The placeholder of a merge that is done when every model is converted: one for the same merge in two places.
 *
 * A part that was put off itself is replaced by what it merges. Without that a field that leads back to its own merge
 * (`Node.next` is a `Node` and more) would be a new merge at every level, without an end.
 */
function putOff(kind: Reading['kind'], parts: readonly MergePart[], at: string, ctx: Ctx, merge: (parts: readonly MergePart[]) => IrType): IrType {
  const all = new Map<string, MergePart>()
  for (const p of parts.flatMap((part) => partsOf(part, ctx))) {
    // A shape held by several places counts by identity, so this reads as much as the spec wrote here and no more.
    const key = JSON.stringify(p, (_key, value) => ctx.copied.get(value)?.id ?? ctx.limits.get(value) ?? value)
    if (!all.has(key)) all.set(key, p)
  }
  const whole = parts.find((p) => p.required.length === 0 && ctx.mergedFrom.get(p.type)?.length === all.size)
  if (whole) return whole.type
  const same = `${kind} ${[...all.keys()].join()}`
  const known = ctx.sameMerge.get(same)
  if (known) return known
  const placeholder: IrType = { kind: 'unknown', reason: 'merged later' }
  const flat = [...all.values()]
  ctx.sameMerge.set(same, placeholder)
  ctx.mergedFrom.set(placeholder, flat)
  markCopied(placeholder, at, ctx)
  ctx.waiting.set(placeholder, () => merge(flat))

  return placeholder
}

/** What a part merges, if it was put off (`null` or a merge is each of its parts, or `null`), else the part. */
function partsOf(part: MergePart, ctx: Ctx): readonly MergePart[] {
  const orNull = part.type.kind === 'nullable'
  const inner = part.type.kind === 'nullable' ? part.type.inner : part.type
  const merged = ctx.mergedFrom.get(inner)
  if (!merged) return [part]
  const all = orNull ? merged.map((p) => ({ ...p, type: nullable(p.type) })) : merged

  return part.required.length > 0 ? [...all, requiredOnly(part.required)] : all
}

/** A part whose references were followed. */
interface Operand {
  type: IrType
  nullable: boolean
  required: readonly string[]
  /** The part as it was written: by name, if it is a reference. */
  written: IrType
  /** Where it stands among the parts. */
  place: number
}

/** No value satisfies the parts of a merge. */
type Nothing = { kind: 'none' }

/**
 * What parts say together, or why that has no type: nothing satisfies them, it takes too many shapes to write, or a
 * discriminator would be lost (`losesTag`).
 */
type Merged = IrType | Nothing | { kind: 'wide'; width: number | string } | { kind: 'mixed' }

/** The parts that say something. */
function operandsOf(parts: readonly MergePart[], at: string, ctx: Ctx): Operand[] {
  return parts.flatMap((p, place) => {
    const r = resolvePart(p.type, at, ctx) ?? { type: { kind: 'unknown', reason: 'cyclic' } as const, nullable: false }
    const silent = r.type.kind === 'unknown' && !ctx.limits.has(r.type) && p.required.length === 0

    return silent ? [] : [{ ...r, required: p.required, written: p.type, place }]
  })
}

/** What a merge does where a spec contradicts itself, or leaves open what it means. */
interface Reading {
  /**
   * An `allOf`, or a field declared more than once. They differ in three places:
   *
   *  - a typed `additionalProperties` applies to every key that its own schema does not declare. That is how a field is
   *    read. In an `allOf`, specs write it for the keys that no part declares, and it is read that way;
   *  - where two operands contradict each other in a field, the later one counts. In an `allOf` that is a union's member,
   *    wherever the union stands, so its own refinement of a shared field (its discriminator tag) survives;
   *  - in an `allOf` the tags of every union lead to their members. In a field those of the last declaration do, and an
   *    earlier one can lose its discriminator to a name (`Cat` next to `Pet` is `Cat`).
   */
  kind: 'allOf' | 'field'
  /**
   * What stands for operands that nothing satisfies (none of them a union). Without it they are left out. With it every
   * member of a union is written next to every other one.
   */
  none?: (operands: readonly Operand[]) => IrType
}

/** The merge of an `allOf`. Where the spec contradicts itself, the generated schema stays usable and a note says so. */
function mergeNow(parts: readonly MergePart[], at: string, ctx: Ctx): IrType {
  const operands = operandsOf(parts, at, ctx)
  const note = (message: string): void => void ctx.notes.push({ code: 'unsupported-schema', at, message })
  const none = (contradicting: readonly Operand[]): IrType => {
    const values = contradicting.filter((p) => p.type.kind !== 'object' && p.type.kind !== 'unknown').map((p) => p.type)
    if (contradicting.some((p) => p.type.kind === 'object')) {
      // Objects that contradict each other in a field have their note there.
      if (values.length > 0) note(`allOf mixes object and non-object parts (${values.map((v) => v.kind).join(', ')}) — the non-object parts are dropped.`)

      return mergeObjects(contradicting, at, ctx, 'allOf')
    }
    const enums = values.every((v) => v.kind === 'enum')
    // `string ∧ integer` accepts nothing.
    note(enums ? 'allOf of enums without a common value — kept the last.' : 'allOf of incompatible non-object schemas — kept the first.')

    return values.at(enums ? -1 : 0) as IrType
  }
  const strict = intersect(operands, at, ctx, { kind: 'allOf' })
  const merged = strict.kind === 'none' || strict.kind === 'mixed' ? intersect(operands, at, ctx, { kind: 'allOf', none }) : strict
  if (merged.kind !== 'wide') return merged as IrType
  note(`merging these parts would expand to ${merged.width} shapes — kept the first union's members without the other constraints.`)
  const union = operands.find((p) => p.type.kind === 'union')?.type as IrType

  return admitsNull(operands) ? nullable(union) : union
}

/**
 * One value declared more than once: a field that several parts of an `allOf` declare, or the items of a list. It has to
 * satisfy every declaration, by reference or written out. If it cannot, the later one is kept, with a note.
 */
function refineTypes(types: readonly IrType[], at: string, ctx: Ctx): IrType {
  const speaking = types.filter((t) => !saysNothing(t, ctx))
  const [first, second] = speaking
  if (!first || !second) return first ?? (types.at(-1) as IrType)
  const one = oneName(speaking)
  if (one) return one
  const merge = (parts: readonly MergePart[]): IrType => {
    const merged = intersect(operandsOf(parts, at, ctx), at, ctx, { kind: 'field' })
    if (merged.kind !== 'none' && merged.kind !== 'wide' && merged.kind !== 'mixed') return merged
    const why = merged.kind === 'none' ? 'no value satisfies both' : merged.kind === 'mixed' ? 'the members of both have no tags that tell them apart' : `both together would expand to ${merged.width} shapes`
    ctx.notes.push({ code: 'unsupported-schema', at, message: `declared more than once, and ${why} — kept the later declaration.` })

    // An enum says more than the plain type of another value.
    return settle(speaking.reduce((a, b) => (a.kind === 'enum' && isScalar(b) ? a : b)), ctx)
  }
  const parts = speaking.map((type) => ({ type, required: [] }))

  return speaking.some((t) => needsModels(t, ctx)) ? putOff('field', parts, at, ctx, merge) : merge(parts)
}

function isScalar(t: IrType): boolean {
  return t.kind === 'string' || t.kind === 'number' || t.kind === 'bigint' || t.kind === 'boolean'
}

/** Whether reading `t` can lead to a model, or back to a merge. */
function needsModels(t: IrType, ctx: Ctx): boolean {
  if (t.kind === 'ref' || ctx.copied.has(t)) return true
  if (t.kind === 'nullable') return needsModels(t.inner, ctx)

  return t.kind === 'union' && t.options.some((o) => needsModels(o, ctx))
}

/** The type of the values that satisfy every operand. */
function intersect(operands: readonly Operand[], at: string, ctx: Ctx, reading: Reading): Merged {
  const last = Math.max(...operands.map((p) => p.place))
  const isAllOf = reading.kind === 'allOf'
  const merge: UnionMerge = { ctx, reading, isKept: (union) => isAllOf || union.place === last, untagged: new Set(), isMixed: false }
  // Dispatched unions stay outermost: a value finds its member by the tag first. Of a field, the last declaration does.
  const order = (p: Operand): number => (!isAllOf && p.place === last ? 0 : isTagged(p) ? 1 : 2)
  const unions = operands.filter((p) => p.type.kind === 'union').toSorted((a, b) => order(a) - order(b))
  const shared = operands.filter((p) => p.type.kind !== 'union').reduce<readonly Operand[]>((all, p) => narrowed(all, p, ctx), [])
  let cases: Case[] = [{ all: shared, path: [] }]
  for (const union of unions) {
    // In an `allOf` a member comes after the shared parts.
    const members = membersOf(isAllOf ? { ...union, place: union.place + MAX_CASES } : union, at, ctx)
    const next = members && distribute(cases, members, merge)
    if (!next) return { kind: 'wide', width: `more than ${MAX_CASES}` }
    cases = next
  }
  if (cases.length > MAX_DISTRIBUTION && !wholeOf(cases, 0, merge)) return { kind: 'wide', width: cases.length }

  const type = unionOf(cases, 0, at, merge)

  return merge.isMixed && reading.none === undefined ? { kind: 'mixed' } : type
}

/** One merge of unions. */
interface UnionMerge {
  ctx: Ctx
  reading: Reading
  /** Whether each tag of this union has to lead to its member in the result. */
  isKept: Unions
  /** The other unions that lost a member to one with another tag: their tags would refuse a value that fits. */
  untagged: Set<Operand>
  /** A discriminator was lost (`losesTag`). */
  isMixed: boolean
}

/** One member of a union, or what is left of it next to other operands. */
interface Case {
  all: readonly Operand[]
  /** The unions it was chosen from, from the outside in. */
  path: readonly Step[]
}

/** The choice of one member of a union. */
interface Step {
  union: Operand
  index: number
  /** The name of the member's model. */
  name: string | undefined
  /** The property that dispatches the union, and its values for this member. */
  property: string | undefined
  tags: readonly IrLiteral[]
  /** Every case of that union on its own. */
  cases: readonly Case[]
}

/** How many cases are compared with each other before a merge is given up. */
const MAX_CASES = 1024

/** How many pairs of cases are tried for that. Most of them contradict each other where both sides have tags. */
const MAX_PAIRS = 16_384

function isTagged({ type }: Operand): boolean {
  return type.kind === 'union' && (type.discriminator !== undefined || type.declared !== undefined)
}

/**
 * The members of a union, and those of the unions among them, each with the way to it. A union that is a member of
 * itself adds no value to it, and one that was met before adds none either, unless a tag leads to it. `undefined`: too many.
 */
function membersOf(union: Operand, at: string, ctx: Ctx, above: readonly Step[] = [], seen: { union: Operand; path: readonly Step[] }[] = []): Case[] | undefined {
  const { options, discriminator, declared } = union.type as Extract<IrType, { kind: 'union' }>
  const property = discriminator ?? declared?.property
  const cases: Case[] = []
  seen.push({ union, path: above })
  for (const [index, option] of options.entries()) {
    const own = memberOf(union, option, at, ctx)
    const name = option.kind === 'ref' ? option.name : undefined
    const step: Step = { union, index, name, property, tags: fixedValues(own?.type, property) ?? declared?.tags[index] ?? [], cases }
    const path = [...above, step]
    if (own?.type.kind !== 'union') {
      cases.push({ all: own ? [own] : [], path: [step] })
      continue
    }
    if (seen.some((u) => isWithin(own, u.union, ctx) && (path.some((s) => s.union === u.union) || sameTags(path, u.path, EVERY)))) continue
    const inner = seen.length > MAX_CASES ? undefined : membersOf(own, at, ctx, path, seen)
    if (!inner || cases.length + inner.length > MAX_CASES) return undefined
    cases.push(...inner.map((c) => ({ ...c, path: [step, ...c.path] })))
  }

  return cases
}

/** One member with what its union says about every member. `undefined`: it says nothing. */
function memberOf(union: Operand, option: IrType, at: string, ctx: Ctx): Operand | undefined {
  const [m] = operandsOf([{ type: option, required: union.required }], at, ctx)
  const orNull = union.nullable && !m?.nullable

  return m && { ...m, place: union.place, nullable: m.nullable || union.nullable, written: orNull ? nullable(m.written) : m.written }
}

/** The values that an object type fixes for a property (`kind: { enum: [cat] }`). */
function fixedValues(type: IrType | undefined, property: string | undefined): readonly IrLiteral[] | undefined {
  const field = type?.kind === 'object' ? type.fields.find((f) => f.name === property)?.type : undefined

  return field?.kind === 'enum' ? field.values : undefined
}

/** Which unions count for a question. */
type Unions = (union: Operand) => boolean

const EVERY: Unions = () => true

/** Whether the discriminators on both ways lead to the same members. */
function sameTags(a: readonly Step[], b: readonly Step[], unions: Unions): boolean {
  const tagged = (path: readonly Step[]): Step[] => path.filter((s) => s.property !== undefined && unions(s.union))
  const others = tagged(b)

  return tagged(a).length === others.length && tagged(a).every((s, i) => s.union.type === others[i]?.union.type && s.index === others[i]?.index)
}

/**
 * `A ∧ (B ∨ C)` is `(A ∧ B) ∨ (A ∧ C)`, and `A` alone if all of it is in `B`. A case that contradicts itself is left out,
 * and one that is another case and more: `Cat ∧ Dog` next to `Dog`. `undefined`: too many.
 */
function distribute(cases: readonly Case[], members: readonly Case[], merge: UnionMerge): Case[] | undefined {
  const { ctx, reading, isKept } = merge
  // A union that lists only itself says nothing.
  if (members.length === 0) return [...cases]
  const byTag = members.some((m) => m.path.some((s) => s.property !== undefined))
  const next: Case[] = []
  let pairs = 0
  for (const c of cases) {
    const around = reading.none ? [] : members.filter((m) => m.all.every((p) => c.all.some((q) => isWithin(q, p, ctx))))
    for (const m of byTag || around.length === 0 ? members : around.slice(0, 1)) {
      if (++pairs > MAX_PAIRS) return undefined
      const all = m.all.reduce((known, p) => narrowed(known, p, ctx), c.all)
      const path = [...c.path, ...m.path]
      // All of `c` is in a member, so another one adds nothing that no tag leads to.
      if (around.length > 0 && !around.includes(m) && !hasTag({ all, path }, EVERY)) continue
      const nothing = reading.none === undefined && isImpossible(all, ctx, reading)
      if (nothing && !admitsNull(all)) continue
      next.push({ all: nothing ? [ONLY_NULL] : all, path })
      if (next.length > MAX_CASES) return undefined
    }
  }
  if (reading.none) return next
  const kept = leaveOut(next, isKept)
  dropTags(next, kept, merge)

  return kept
}

/** Find the unions whose tags lead nowhere now that only the cases of `kept` are left. */
function dropTags(cases: readonly Case[], kept: readonly Case[], { isKept, untagged }: UnionMerge): void {
  for (const c of cases) {
    const isServed = hasTag(c, EVERY) ? kept.some((d) => holds(d, c) && sameTags(c.path, d.path, EVERY)) : !kept.includes(c)
    if (!isServed) for (const s of c.path) if (!isKept(s.union)) untagged.add(s.union)
  }
}

/**
 * The cases without those that are another one and more. One stays if a tag leads to it and not to the other: a value
 * with that tag would have no member. If no value can have its tags, or another case has them, nothing needs it.
 */
function leaveOut(cases: readonly Case[], isKept: Unions): Case[] {
  const left = new Set(cases)
  const reachable = cases.filter((c) => hasTag(c, EVERY))
  const isNeeded = (c: Case): boolean => {
    const isFree = !hasTag(c, isKept) || (!hasTag(c, EVERY) && reachable.some((d) => sameTags(c.path, d.path, isKept)))
    for (const d of left) if (d !== c && holds(d, c) && (isFree || sameTags(c.path, d.path, isKept))) return false

    return true
  }
  // Those that no tag leads to go first, and of two equal ones the later.
  for (const c of [...reachable, ...cases.filter((d) => !reachable.includes(d))].toReversed()) if (!isNeeded(c)) left.delete(c)

  return [...left]
}

/** What is left of two types that share no value but `null`. */
const ONLY_NULL: Operand = { type: { kind: 'null' }, nullable: true, required: [], written: { kind: 'null' }, place: 0 }

/** Whether case `c` is case `d` and more, so that each value of `c` is one of `d`. */
function holds(d: Case, c: Case): boolean {
  return d.all.every((p) => c.all.some((q) => q.type === p.type && q.nullable === p.nullable && p.required.every((r) => q.required.includes(r))))
}

/** Whether a value can have a tag that leads to this case through each of the unions on its way. */
function hasTag(c: Case, unions: Unions): boolean {
  return c.path.every((s) => s.property === undefined || !unions(s.union) || tagValues(c, s.property, unions)?.length !== 0)
}

/** The values that a property can have in a case, by the tags on its way and the values its parts fix. `undefined`: any. */
function tagValues({ all, path }: Case, property: string, unions: Unions): readonly IrLiteral[] | undefined {
  const tags = path.filter((s) => s.property === property && s.tags.length > 0 && unions(s.union)).map((s) => s.tags)
  const [first, ...others] = [...tags, ...all.map((p) => fixedValues(p.type, property)).filter((values) => values !== undefined)]

  return first?.filter((v) => others.every((values) => values.includes(v)))
}

/**
 * The union that the cases are, with the unions among them where they were: each keeps its own discriminator and the tags
 * of its own members. The cases of one tag that are more than one shape are a union of their own.
 */
function unionOf(cases: readonly Case[], depth: number, at: string, merge: UnionMerge): IrType | Nothing {
  const [first, second] = cases
  if (!first) return { kind: 'none' }
  const whole = wholeOf(cases, depth, merge)
  if (whole) return whole.written
  if (!second) return typeOfCase(first, at, merge)
  const groups = new Map<number, Case[]>()
  for (const c of cases) {
    const { index } = c.path[depth] as Step
    groups.set(index, [...(groups.get(index) ?? []), c])
  }
  if (groups.size === 1) return unionOf(cases, depth + 1, at, merge)
  const steps = [...groups.values()].map(([own]) => own?.path[depth] as Step)
  const { union } = steps[0] as Step
  const { type } = union
  const options = [...groups.values()].map((own, i) => unionOf(own, depth + 1, sub(at, steps[i]?.name ?? `option${i + 1}`), merge) as IrType)
  const isDispatched = (p: Operand): boolean => !merge.untagged.has(p)
  if (type.kind === 'union' && isTagged(union) && isDispatched(union)) return { kind: 'union', options, discriminator: type.discriminator, declared: declaredBy(steps) }
  const declared = tagsApart([...groups.values()], isDispatched)
  if (!declared && losesTag([...groups.values()], depth + 1, isDispatched)) merge.isMixed = true

  return { kind: 'union', options, discriminator: undefined, declared }
}

/**
 * Whether one member of a union without tags was a union with tags, and has one member left. On its own that member does
 * not check its tag in Swift and Kotlin, so it would take the values of the members after it.
 */
function losesTag(groups: readonly (readonly Case[])[], depth: number, unions: Unions): boolean {
  return groups.some(([first, ...rest], i) =>
    first?.path.slice(depth).some(({ union, index, property, cases }, d) => {
      const isOnly = rest.every((c) => c.path[depth + d]?.union === union && c.path[depth + d]?.index === index)
      if (!isOnly || property === undefined || !unions(union) || cases.length < 2) return false
      const own = tagValues(first, property, unions)
      const others = groups.slice(i + 1).flat().filter((c) => c.all.some((p) => p.type.kind === 'object' && p.type.fields.some((f) => f.name === property)))

      return others.some((c) => tagValues(c, property, unions)?.every((v) => own?.includes(v)) !== true)
    }),
  )
}

/** One case. A merge that is a member of a union is a shape of its own, which can get a name. */
function typeOfCase({ all, path }: Case, at: string, { ctx, reading }: UnionMerge): IrType | Nothing {
  const merged = mergeCase(all.toSorted((a, b) => a.place - b.place), at, ctx, reading)
  if (merged.kind === 'ref' || merged.kind === 'none' || path.length === 0) return merged
  const copy = { ...merged }
  markCopied(copy, at, ctx)

  return copy
}

/** The tag values of the members that are left, as a member fixes them itself or as its union declares them. */
function declaredBy(steps: readonly Step[]): Extract<IrType, { kind: 'union' }>['declared'] {
  const property = steps[0]?.property
  const tags = steps.map((s) => s.tags.filter((v) => typeof v === 'string'))

  return property !== undefined && tags.some((values) => values.length > 0) ? { property, tags } : undefined
}

/** The tags of a union without a discriminator: a property that every member requires, with other values in each. */
function tagsApart(groups: readonly (readonly Case[])[], unions: Unions): Extract<IrType, { kind: 'union' }>['declared'] {
  const [first] = groups[0] ?? []
  const fields = first?.all.flatMap((p) => (p.type.kind === 'object' ? p.type.fields.map((f) => f.name) : [])) ?? []
  for (const property of new Set([...(first?.path.map((s) => s.property) ?? []), ...fields])) {
    if (property === undefined || !groups.flat().every((c) => requires(c, property, unions))) continue
    const tags = groups.map((cases) => [...new Set(cases.flatMap<IrLiteral | undefined>((c) => tagValues(c, property, unions) ?? [undefined]))])
    const all = tags.flat()
    if (all.every((v) => typeof v === 'string') && tags.every((own) => own.length > 0) && new Set(all).size === all.length) return { property, tags: tags as string[][] }
  }

  return undefined
}

function requires({ all, path }: Case, property: string, unions: Unions): boolean {
  const isRequired = (p: Operand): boolean => p.required.includes(property) || (p.type.kind === 'object' && p.type.fields.some((f) => f.name === property && f.required))

  return path.some((s) => s.property === property && unions(s.union)) || all.some(isRequired)
}

/** The union that has exactly these cases, a named one if there is one. Its name must not hide a discriminator that still counts. */
function wholeOf(cases: readonly Case[], depth: number, { isKept }: UnionMerge): Operand | undefined {
  const isTag = (s: Step): boolean => s.property !== undefined
  const whole = (cases[0]?.path ?? []).slice(depth).filter((step) => {
    if (step.union.required.length > 0 || !sameCases(cases, step.cases)) return false
    const own = step.cases.flatMap((c) => c.path)
    const known = new Set(own.map((s) => s.union))

    return own.every(isTag) || !cases.some((c) => c.path.slice(depth).some((s) => isTag(s) && isKept(s.union) && !known.has(s.union)))
  })
  const isNamed = ({ union: { written } }: Step): boolean => (written.kind === 'nullable' ? written.inner : written).kind === 'ref'

  return (whole.find(isNamed) ?? whole[0])?.union
}

/** Whether every value of `a` is known to be one of `b`: the same type, or one that was merged from it. */
function isWithin(a: Operand, b: Operand, ctx: Ctx): boolean {
  if ((a.nullable && !b.nullable) || !b.required.every((r) => a.required.includes(r))) return false
  // Two ways can lead to one type, so each is looked at once.
  const made = new Set([a.type])
  for (const t of made) for (const from of ctx.narrows.get(t) ?? []) made.add(from)

  return made.has(b.type)
}

/** Operands with one more, without those that say less than another one. */
function narrowed(all: readonly Operand[], next: Operand, ctx: Ctx): readonly Operand[] {
  return all.some((p) => isWithin(p, next, ctx)) ? all : [...all.filter((p) => !isWithin(next, p, ctx)), next]
}

function sameCases(cases: readonly Case[], members: readonly Case[]): boolean {
  const same = (a: Operand | undefined, b: Operand | undefined): boolean => a?.type === b?.type && a?.nullable === b?.nullable && !a?.required.length

  return cases.length === members.length && cases.every((c, i) => c.all.length === 1 && same(c.all[0], members[i]?.all[0]))
}

/** `null` satisfies every part only if every CONSTRAINING part admits it. */
function admitsNull(operands: readonly Operand[]): boolean {
  const constraining = operands.filter((p) => p.type.kind !== 'unknown')

  return constraining.length > 0 && constraining.every((p) => p.nullable || p.type.kind === 'null')
}

/** The operands together, none of them a union. */
function mergeCase(operands: readonly Operand[], at: string, ctx: Ctx, reading: Reading): IrType | Nothing {
  const constraining = operands.filter((p) => p.type.kind !== 'unknown')
  const [first, second] = constraining
  if (!first) {
    const limits = operands.flatMap((p) => ctx.limits.get(p.type) ?? [])
    const free: IrType = { kind: 'unknown', reason: 'allOf of unconstrained parts' }
    if (limits.length > 0) ctx.limits.set(free, limits)

    return free
  }
  const applying = applyingLimits(first.type, operands, ctx)
  if (!second && applying.length === 0 && operands.every((p) => p.required.length === 0)) return first.written
  if (isImpossible(operands, ctx, reading)) return admitsNull(operands) ? { kind: 'null' } : (reading.none?.(operands) ?? { kind: 'none' })
  const merged = mergeTypes(operands, applying, at, ctx, reading)
  if (!constraining.some((p) => p.type === merged)) ctx.narrows.set(merged, constraining.map((p) => p.type))

  return admitsNull(operands) ? nullable(merged) : merged
}

function mergeTypes(operands: readonly Operand[], limits: readonly IrType[], at: string, ctx: Ctx, reading: Reading): IrType {
  const [first, ...others] = operands.filter((p) => p.type.kind !== 'unknown').map((p) => p.type) as [IrType, ...IrType[]]
  if (first.kind === 'object') return mergeObjects(operands, at, ctx, reading.kind)

  return [...others, ...limits].reduce((merged, t) => refineValue(merged, t, at, ctx) as IrType, first)
}

/** The object operands together: every field, and what each part requires. */
function mergeObjects(operands: readonly Operand[], at: string, ctx: Ctx, kind: Reading['kind']): IrType {
  const fields = declaredFields(operands, kind).map(({ all, types, required }) => {
    const said = <K extends 'doc' | 'example'>(key: K): IrField[K] | undefined => all.map((f) => f[key]).filter((v) => v !== undefined).at(-1)
    const last = all.at(-1) as IrField

    return { ...last, doc: said('doc'), example: said('example'), type: refineTypes(types, sub(at, 'properties', last.name), ctx), required }
  })
  const additional = operands.flatMap((p) => (p.type.kind === 'object' && p.type.additional ? [p.type.additional] : []))

  return { kind: 'object', fields, additional: additional.length > 0 ? refineTypes(additional, sub(at, 'additionalProperties'), ctx) : undefined }
}

/** Every field of the object operands: its declarations, the types it has to satisfy, and whether one of them requires it. */
function declaredFields(operands: readonly Operand[], kind: Reading['kind']): { all: IrField[]; types: IrType[]; required: boolean }[] {
  const objects = operands.flatMap((p) => (p.type.kind === 'object' ? [p.type] : []))
  const declared = new Map<string, IrField[]>()
  for (const f of objects.flatMap((o) => o.fields)) declared.set(f.name, [...(declared.get(f.name) ?? []), f])
  const required = new Set(operands.flatMap((p) => p.required))

  return [...declared].map(([name, all]) => ({
    all,
    types: objects.flatMap((o) => {
      const own = o.fields.find((d) => d.name === name)?.type ?? (kind === 'field' ? o.additional : undefined)

      return own ? [own] : []
    }),
    required: required.has(name) || all.some((f) => f.required),
  }))
}

/** The limits without a type among the operands that apply to a value of `type`. A limit says nothing about another kind of value. */
function applyingLimits(type: IrType, operands: readonly Operand[], ctx: Ctx): IrType[] {
  return operands.flatMap((p) => ctx.limits.get(p.type) ?? []).filter((l) => valueFamily(l) === valueFamily(type))
}

/** Whether no value but `null` can satisfy the operands, none of them a union. */
function isImpossible(operands: readonly Operand[], ctx: Ctx, { kind }: Reading): boolean {
  const types = operands.filter((p) => p.type.kind !== 'unknown').map((p) => p.type)
  const [first] = types
  if (!first) return false
  if (first.kind !== 'object') return contradict([...types, ...applyingLimits(first, operands, ctx)], ctx)

  return types.some((t) => t.kind !== 'object') || declaredFields(operands, kind).some((f) => f.required && contradict(f.types, ctx))
}

/** Whether no value can satisfy these, as far as that shows without reading a model. */
function contradict(types: readonly IrType[], ctx: Ctx): boolean {
  const [first] = types
  if (!first || types.some((t) => ['unknown', 'ref', 'nullable', 'union'].includes(t.kind))) return false
  if (!types.every((t) => isScalar(t) || t.kind === 'enum')) return types.some((t) => valueFamily(t) !== valueFamily(first))
  const together = types.reduce<IrType | Nothing>((all, t) => (all.kind === 'none' ? all : refineValue(all, t, '', ctx)), first)

  return together.kind === 'none'
}

/** Two types of one value that is not an object: the tighter limit of each kind, and the values of an enum that fit both. */
function refineValue(a: IrType, b: IrType, at: string, ctx: Ctx): IrType | Nothing {
  if (b.kind === 'enum') return enumWithin(b, a)
  if (a.kind === 'enum') return enumWithin(a, b)
  if (a.kind === 'string' && b.kind === 'string') {
    return {
      kind: 'string',
      format: b.format ?? a.format,
      minLength: maxOf(a.minLength, b.minLength),
      maxLength: minOf(a.maxLength, b.maxLength),
      pattern: b.pattern ?? a.pattern,
    }
  }
  // An int64 refined by a plain integer (or the reverse) is still an int64:
  // the other declaration only adds bounds.
  if ((a.kind === 'bigint' || a.kind === 'number') && (b.kind === 'bigint' || b.kind === 'number') && (a.kind === 'bigint' || b.kind === 'bigint')) {
    const exact = (v: number | undefined): number | undefined => (v !== undefined && Number.isSafeInteger(v) ? v : undefined)
    return {
      kind: 'bigint',
      minimum: exact(maxOf(a.minimum, b.minimum)),
      maximum: exact(minOf(a.maximum, b.maximum)),
      exclusiveMinimum: exact(maxOf(a.exclusiveMinimum, b.exclusiveMinimum)),
      exclusiveMaximum: exact(minOf(a.exclusiveMaximum, b.exclusiveMaximum)),
      multipleOf: exact(b.multipleOf ?? a.multipleOf),
    }
  }
  if (a.kind === 'number' && b.kind === 'number') {
    return {
      kind: 'number',
      integer: a.integer || b.integer,
      minimum: maxOf(a.minimum, b.minimum),
      maximum: minOf(a.maximum, b.maximum),
      exclusiveMinimum: maxOf(a.exclusiveMinimum, b.exclusiveMinimum),
      exclusiveMaximum: minOf(a.exclusiveMaximum, b.exclusiveMaximum),
      multipleOf: b.multipleOf ?? a.multipleOf,
      ...(a.acceptsBigInt || b.acceptsBigInt ? { acceptsBigInt: true as const } : {}),
    }
  }
  // `{ type: array, minItems: 2 }` limits the length and says nothing about the items.
  if (a.kind === 'array' && b.kind === 'array') {
    return {
      kind: 'array',
      items: refineTypes([a.items, b.items], sub(at, 'items'), ctx),
      minItems: maxOf(a.minItems, b.minItems),
      maxItems: minOf(a.maxItems, b.maxItems),
      uniqueItems: a.uniqueItems || b.uniqueItems,
    }
  }

  return a.kind === b.kind ? b : { kind: 'none' }
}

/** The values of an enum that another type accepts too. */
function enumWithin(type: Extract<IrType, { kind: 'enum' }>, other: IrType): IrType | Nothing {
  const values = type.values.filter((v) => accepts(other, v))

  return values.length > 0 ? { kind: 'enum', values } : { kind: 'none' }
}

/** Whether a type that is no object, list or reference accepts a value. */
function accepts(type: IrType, value: IrLiteral): boolean {
  if (type.kind === 'enum') return type.values.includes(value)
  if (type.kind === 'string') return typeof value === 'string' && acceptsText(type, value)
  if (type.kind === 'number' || type.kind === 'bigint') return typeof value === 'number' && acceptsNumber(type, value)

  return typeof value === type.kind
}

function acceptsText(type: IrStringType, value: string): boolean {
  const { length } = [...value]

  return length >= (type.minLength ?? 0) && length <= (type.maxLength ?? Infinity) && matches(type.pattern, value)
}

function acceptsNumber(type: IrNumberType | IrBigIntType, value: number): boolean {
  if ((type.kind === 'bigint' || type.integer) && !Number.isInteger(value)) return false
  // `0.3 / 0.1` is not quite 3.
  const steps = value / (type.multipleOf ?? 1)
  if (type.multipleOf !== undefined && Math.abs(steps - Math.round(steps)) > 1e-9) return false
  const above = value >= (type.minimum ?? -Infinity) && value > (type.exclusiveMinimum ?? -Infinity)

  return above && value <= (type.maximum ?? Infinity) && value < (type.exclusiveMaximum ?? Infinity)
}

/** Whether a value matches a `pattern`. One that is no regular expression here rules nothing out. */
function matches(pattern: string | undefined, value: string): boolean {
  if (pattern === undefined) return true
  try {
    return new RegExp(pattern, 'u').test(value)
  } catch {
    return true
  }
}

/**
 * The kind of value a type accepts. An int64 (`bigint` under `int64: 'bigint'`) and a plain integer are both numbers,
 * and an enum of strings is a string.
 */
function valueFamily(type: IrType): string {
  if (type.kind === 'bigint') return 'number'
  if (type.kind !== 'enum') return type.kind
  const kinds = new Set(type.values.map((v) => typeof v))

  return kinds.size === 1 ? ([...kinds][0] as string) : 'enum'
}

function maxOf(a: number | undefined, b: number | undefined): number | undefined {
  return a === undefined ? b : b === undefined ? a : Math.max(a, b)
}

function minOf(a: number | undefined, b: number | undefined): number | undefined {
  return a === undefined ? b : b === undefined ? a : Math.min(a, b)
}

/**
 * One JSON-pointer segment, as it appears in a URI fragment: percent-decoded
 * first (RFC 6901 §6), then `~1` -> `/` and `~0` -> `~` (§4, in that order).
 */
function decodePointerSegment(seg: string): string {
  let s = seg
  try {
    s = decodeURIComponent(seg)
  } catch {
    // A lone `%` is not an escape; the segment is taken literally.
  }

  return s.replace(/~1/g, '/').replace(/~0/g, '~')
}

/**
 * `info.version`, as the string the banner and the surface record.
 *
 * YAML reads an unquoted `version: 1` as a NUMBER, and the old `str()`-only
 * read turned every such spec into `0.0.0` -- a version the author never wrote,
 * stamped on every generated file. A number is stringified instead, with a note,
 * because the conversion is lossy for the case that matters: `version: 1.0`
 * reads as `1` before this code ever sees it.
 */
function specVersion(raw: unknown, notes: IrNote[]): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    notes.push({
      code: 'numeric-version',
      at: '#/info/version',
      message: `\`info.version\` is the number ${raw}, not a string -- used as \`${raw}\`. Quote it in YAML (\`version: '1.0'\`); an unquoted \`1.0\` has already lost its \`.0\` by the time it is read.`,
    })

    return String(raw)
  }

  return str(raw) ?? '0.0.0'
}

/**
 * An RFC 6901 JSON pointer (`#/paths/~1pets~1{id}/get`).
 *
 * A segment's `~` and `/` must be escaped, or the pointer does not resolve:
 * every path key starts with `/`, so every operation note used to point at
 * `#/paths//pets/get`.
 */
export function ptr(...segments: ReadonlyArray<string | number>): string {
  return `#/${segments.map((seg) => String(seg).replace(/~/g, '~0').replace(/\//g, '~1')).join('/')}`
}

/** Append segments to an existing pointer. */
function sub(at: string, ...segments: ReadonlyArray<string | number>): string {
  return `${at}/${ptr(...segments).slice(2)}`
}

function stripTrailingSlash(url: string): string {
  return url.endsWith('/') ? url.slice(0, -1) : url
}

function obj(v: unknown): Json | undefined {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

/** A non-negative integer count (`minLength`, `minItems`, …). */
function count(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined
}
