// A `createHttp({ use: [...] })` client's middleware, as the native compiler reads it.
//
// The array is read ONCE at scan time (it is file-scope metadata, like the client itself) into an ordered list of
// entries the native runtime applies around each request — `PyreonHttpMiddleware` on both targets, an onion with the
// web's semantics (`packages/native/runtime-{swift,kotlin}` PyreonHttp). What lowers:
//
//   bearer(() => token, { crossOrigin })   the token body is lowered at each CALL site, so it is evaluated per request
//   retry({ limit, methods, statuses, network, respectRetryAfter, maxDelayMs })   literal options only
//   logger({ production })                 debug builds only, unless `production: true`
//   forwardHeaders(names, …)               a NO-OP, exactly as in a browser: there is no inbound request to forward from
//
// Everything else — `refresh`, `dedupe`, a custom middleware function, a `backoff`/`log` callback, a non-literal option —
// is UNLOWERABLE, and an unlowerable entry keeps every endpoint call on that client on the web, by name. Dropping it would
// send a request the web never sends (no refresh on a 401, no de-duplication), which is a behaviour change, not a gap.

import {
  cloneIr,
  literalScalar,
  propName,
  readObjectProp,
  topLevelDeclarators,
  unwrapTypeLayers,
  type ExprEmitter,
  type ExprIR,
  type ExtExprIR,
  type ModuleScan,
  type ParseContext,
} from '@pyreon/native-compiler/plugin-api'
import { HTTP_PLUGIN_NAME } from './names'

// biome-ignore lint/suspicious/noExplicitAny: ESTree nodes are read structurally, as in the compiler.
type AnyNode = any

export const MIDDLEWARE_EXPR = 'middleware'

const MIDDLEWARE_MODULE = '@pyreon/http/middleware'

/** The web's defaults (`middleware/retry.ts`), so only a value that DIFFERS is emitted. */
const RETRY_DEFAULTS = {
  limit: 2,
  methods: ['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS'],
  statuses: [408, 413, 429, 500, 502, 503, 504],
  network: true,
  respectRetryAfter: true,
  maxDelay: 30_000,
}

export interface RetryEntry {
  readonly kind: 'retry'
  readonly limit?: number
  readonly methods?: readonly string[]
  readonly statuses?: readonly number[]
  readonly network?: boolean
  readonly respectRetryAfter?: boolean
  readonly maxDelay?: number
}

/** A lowered entry, minus its runtime parts. A `bearer` token is lowered per CALL, from {@link ScannedEntry.tokenNode}. */
export type MiddlewareEntry =
  | { readonly kind: 'bearer'; readonly crossOrigin: boolean }
  | RetryEntry
  /** `throwHttpErrors` (the client's default): not a `use` entry — the client's own status check, prepended outermost. */
  | { readonly kind: 'throwHttpErrors' }
  | { readonly kind: 'logger'; readonly production: boolean }

interface ScannedEntry {
  readonly entry: MiddlewareEntry
  /** The token function's returned expression (bearer only). */
  readonly tokenNode?: AnyNode
  /**
   * Each name the token reads from outside itself, with the declaration it is bound to in the DECLARING file: an import
   * of an app module, resolved to the module that declares it (`ImportedBinding.path` / `.name`), or `undefined` for any
   * other binding (a declaration of that file, a package import, a global). A file that IMPORTS the client lowers the
   * token only where each name reads the same declaration there (see {@link crossFileTokenProblem}).
   */
  readonly tokenNames?: ReadonlyMap<string, { readonly path: string; readonly name: string } | undefined>
}

/** What a client's `use` array scanned into. */
export interface ClientMiddleware {
  readonly entries: readonly ScannedEntry[]
  /** One named reason per entry that cannot lower. Non-empty → the client's calls stay web. */
  readonly unlowerable: readonly string[]
}

/** The payload of the {@link MIDDLEWARE_EXPR} expression: the entries in order, a bearer's token as its next `args` slot. */
interface MiddlewarePayload {
  readonly baseUrl: string
  readonly entries: readonly MiddlewareEntry[]
}

export const NO_MIDDLEWARE: ClientMiddleware = { entries: [], unlowerable: [] }

/** Top-level `const x = signal(…)` / `computed(…)`: the compiler skips those ("belong inside a component"), so a token reading one would reference nothing. */
function moduleReactiveNames(body: readonly AnyNode[]): Set<string> {
  const out = new Set<string>()
  for (const node of body) {
    for (const decl of topLevelDeclarators(node)) {
      const init = unwrapTypeLayers(decl.init) as AnyNode | undefined
      const callee = init?.type === 'CallExpression' ? init.callee : undefined
      if (
        callee?.type === 'Identifier' &&
        (callee.name === 'signal' || callee.name === 'computed')
      ) {
        if (typeof decl.id?.name === 'string') out.add(decl.id.name)
      }
    }
  }

  return out
}

/** Every identifier REFERENCE in `node` (property keys and non-computed member names excluded). */
function referencedNames(node: AnyNode, out: Set<string> = new Set()): Set<string> {
  if (node === null || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const n of node) referencedNames(n, out)
    return out
  }
  if (node.type === 'Identifier') {
    out.add(node.name as string)
    return out
  }
  for (const key of Object.keys(node)) {
    if (key === 'parent' || key === 'loc' || key === 'range') continue
    if (node.type === 'MemberExpression' && key === 'property' && !node.computed) continue
    if (node.type === 'Property' && key === 'key' && !node.computed) continue
    referencedNames(node[key], out)
  }

  return out
}

/** The names `node` reads from outside it: {@link referencedNames}, minus those a function inside it binds as parameters. */
function freeNames(node: AnyNode): Set<string> {
  const out = referencedNames(node)
  const visit = (n: AnyNode): void => {
    if (n === null || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const c of n) visit(c)
      return
    }
    if (n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression') {
      for (const name of referencedNames(n.params)) out.delete(name)
    }
    for (const key of Object.keys(n)) if (key !== 'type' && key !== 'start' && key !== 'end') visit(n[key])
  }
  visit(node)

  return out
}

/** Where each free name of a bearer token is bound in the file that declares the client (see {@link ScannedEntry.tokenNames}). */
function tokenBindings(token: AnyNode, scan: ModuleScan): NonNullable<ScannedEntry['tokenNames']> {
  const out = new Map<string, { path: string; name: string } | undefined>()
  for (const local of freeNames(token)) {
    const binding = scan.importedBindings.find((b) => b.local === local)
    out.set(local, binding === undefined ? undefined : { path: binding.path, name: binding.name })
  }

  return out
}

/**
 * Why a client's bearer token, read in `file` where the client is declared, cannot lower in a file that imports the client,
 * or `undefined` when it can. The token is built into each request where the request is SENT, so it lowers there only when
 * every name it reads is the same declaration in that file: an app module's value (a store is one app-wide singleton
 * natively) that this file imports from the same place, or that the compiler carried here because this file names nothing
 * else by it (`ModuleScan.importedItems`). A declaration of the declaring file itself (a local token function), a package
 * import and a global are not reachable from another file.
 */
export function crossFileTokenProblem(mw: ClientMiddleware, file: string, scan: ModuleScan): string | undefined {
  const carried = new Set(scan.importedItems.map((item) => item.name))
  for (const e of mw.entries) {
    for (const [local, bound] of e.tokenNames ?? []) {
      if (bound === undefined) {
        return `its \`bearer\` token reads \`${local}\`, which ${file} (where the client is declared) does not import from an app module, and a native request built in another file cannot reach a binding of ${file} — read the token from a store (\`defineStore\` in a \`.tsx\` module) the client's file imports, or declare the client in this file`
      }
      // Natively a declaration has ONE name across the app's files: the one it is declared under.
      const here = scan.importedBindings.find((b) => b.local === bound.name)
      const other = here !== undefined && (here.path !== bound.path || here.name !== bound.name)
      const aliased = scan.importedBindings.find((b) => b.path === bound.path && b.name === bound.name && b.local !== bound.name)
      if (aliased !== undefined) {
        return `its \`bearer\` token reads \`${bound.name}\`, which this file imports as \`${aliased.local}\`; natively a declaration has ONE name across the app's files, so the token cannot reach it here — import it as \`${bound.name}\``
      }
      if (other || !carried.has(bound.name)) {
        return `its \`bearer\` token reads \`${bound.name}\` of ${bound.path.split(/[\\/]/).pop() ?? bound.path}, which does not lower in this file: ${other ? `this file imports another \`${bound.name}\`` : `no compiled \`.tsx\` module declares it as a store, or this file binds the name \`${bound.name}\` itself`} — import it here from the same module, or rename the binding that takes its name`
      }
    }
  }

  return undefined
}

/**
 * `mw` with each bearer token spelled as the file that imports the client reads it: every name the token reads is the
 * declaration's own name (the declaring file's parse may spell an import otherwise, e.g. a store named like a framework
 * hook is renamed there because nothing told that parse it is a store). Call after {@link crossFileTokenProblem} passed.
 */
export function respelledTokens(mw: ClientMiddleware): ClientMiddleware {
  const entries = mw.entries.map((e) => {
    if (e.tokenNode === undefined || e.tokenNames === undefined) return e
    const to = new Map([...e.tokenNames].flatMap(([local, bound]) => (bound === undefined || bound.name === local ? [] : [[local, bound.name] as const])))
    if (to.size === 0) return e
    const tokenNode = cloneIr(e.tokenNode) as AnyNode
    const visit = (n: AnyNode, parent: AnyNode | undefined, key: string): void => {
      if (n === null || typeof n !== 'object') return
      if (Array.isArray(n)) {
        for (const c of n) visit(c, parent, key)
        return
      }
      const property = (parent?.type === 'MemberExpression' && key === 'property' && parent.computed !== true) || (parent?.type === 'Property' && key === 'key' && parent.computed !== true)
      if (n.type === 'Identifier' && !property && to.has(n.name as string)) n.name = to.get(n.name as string)
      for (const k of Object.keys(n)) if (k !== 'type' && k !== 'start' && k !== 'end') visit(n[k], n, k)
    }
    visit(tokenNode, undefined, '')

    return { ...e, tokenNode }
  })

  return { entries, unlowerable: mw.unlowerable }
}

/** The single expression a zero-parameter `() => expr` / `() => { return expr }` / `function () { return expr }` returns. */
function returnedExpression(fn: AnyNode | undefined): AnyNode | undefined {
  const f = unwrapTypeLayers(fn) as AnyNode | undefined
  if (f?.type !== 'ArrowFunctionExpression' && f?.type !== 'FunctionExpression') return undefined
  if ((f.params as AnyNode[] | undefined)?.length || f.async || f.generator) return undefined
  if (f.body?.type !== 'BlockStatement') return f.body as AnyNode
  const stmts = f.body.body as AnyNode[]
  if (stmts.length === 1 && stmts[0]?.type === 'ReturnStatement' && stmts[0].argument)
    {return stmts[0].argument}

  return undefined
}

const literalBool = (v: AnyNode | undefined): boolean | undefined => {
  const x = literalScalar(unwrapTypeLayers(v) as AnyNode | undefined)
  return typeof x === 'boolean' ? x : undefined
}

const literalInt = (v: AnyNode | undefined): number | undefined => {
  const x = literalScalar(unwrapTypeLayers(v) as AnyNode | undefined)
  return typeof x === 'number' && Number.isInteger(x) && x >= 0 ? x : undefined
}

/** An array literal of literals of one kind, or undefined. */
function literalArray<T extends string | number>(
  v: AnyNode | undefined,
  kind: 'string' | 'number',
): T[] | undefined {
  const a = unwrapTypeLayers(v) as AnyNode | undefined
  if (a?.type !== 'ArrayExpression') return undefined
  const out: T[] = []
  for (const el of (a.elements as AnyNode[] | undefined) ?? []) {
    const x = literalScalar(el)
    if (typeof x !== kind) return undefined
    out.push(x as T)
  }

  return out
}

/** The option object of a middleware call, as `{ key → value node }`, or a reason it cannot be read. */
function readOptions(arg: AnyNode | undefined, what: string): Map<string, AnyNode> | string {
  const out = new Map<string, AnyNode>()
  const obj = unwrapTypeLayers(arg) as AnyNode | undefined
  if (obj === undefined) return out
  if (obj.type !== 'ObjectExpression')
    {return `${what}'s options are not an object literal, so they cannot be read at build time`}
  for (const prop of (obj.properties as AnyNode[] | undefined) ?? []) {
    const key = prop.type === 'Property' ? propName(prop) : undefined
    if (key === undefined)
      {return `${what}'s options contain a spread or computed key, which cannot be read at build time`}
    out.set(key, prop.value as AnyNode)
  }

  return out
}

function scanRetry(arg: AnyNode | undefined): RetryEntry | string {
  const opts = readOptions(arg, 'retry(…)')
  if (typeof opts === 'string') return opts
  const entry: { -readonly [K in keyof RetryEntry]: RetryEntry[K] } = { kind: 'retry' }
  for (const [key, value] of opts) {
    switch (key) {
      case 'limit':
      case 'maxDelayMs': {
        const n = literalInt(value)
        if (n === undefined) return `retry({ ${key} }) must be a non-negative integer literal`
        // The entry has the names of the native policy.
        const field = key === 'limit' ? 'limit' : 'maxDelay'
        if (n !== RETRY_DEFAULTS[field]) entry[field] = n
        break
      }
      case 'network':
      case 'respectRetryAfter': {
        const b = literalBool(value)
        if (b === undefined) return `retry({ ${key} }) must be a boolean literal`
        if (b !== RETRY_DEFAULTS[key]) entry[key] = b
        break
      }
      case 'methods': {
        const m = literalArray<string>(value, 'string')
        if (m === undefined) return 'retry({ methods }) must be an array of string literals'
        // Verbatim: the web compares `request.method` (upper case) against this list, so a lower-case entry never matches.
        entry.methods = m
        break
      }
      case 'statuses': {
        const s = literalArray<number>(value, 'number')
        if (s === undefined) return 'retry({ statuses }) must be an array of number literals'
        entry.statuses = s
        break
      }
      case 'backoff':
        return 'retry({ backoff }) is a JavaScript function, which cannot be compiled — drop it to use the built-in exponential backoff with jitter, which lowers'
      default:
        return `retry({ ${key} }) is not a retry option the native runtime knows`
    }
  }

  return entry
}

/** Why each known-but-unlowerable middleware stays web. */
const UNLOWERABLE_MIDDLEWARE: Readonly<Record<string, string>> = {
  refresh:
    'refresh(…) runs your async refresh callback and re-issues the request, and a JavaScript callback cannot be compiled',
  dedupe:
    'dedupe(…) shares one in-flight request between concurrent callers, and the native harnesses keep no shared in-flight registry',
}

/** One `use` element → an entry, or the reason it cannot lower. */
function scanEntry(
  el: AnyNode,
  scan: ModuleScan,
  reactive: ReadonlySet<string>,
): ScannedEntry | 'noop' | string {
  const node = unwrapTypeLayers(el) as AnyNode | undefined
  const callee = node?.type === 'CallExpression' ? (node.callee as AnyNode) : undefined
  const imported = (name: string): boolean =>
    callee?.type === 'Identifier' && scan.isImportedReference(callee, MIDDLEWARE_MODULE, name)
  const args = (node?.arguments as AnyNode[] | undefined) ?? []
  if (imported('bearer')) {
    scan.lowered(MIDDLEWARE_MODULE, 'bearer')
    const token = returnedExpression(args[0])
    if (token === undefined) return bearerTokenProblem(args[0])
    const stale = [...referencedNames(token)].filter((n) => reactive.has(n))
    if (stale.length > 0) {
      return `bearer(…)'s token reads the module-scope signal \`${stale[0]}\`, which does not exist on iOS or Android (a file-scope \`signal()\` is skipped) — keep the token in a store (\`defineStore\`) and read it with \`useX().store.token()\``
    }
    const opts = readOptions(args[1], 'bearer(…)')
    if (typeof opts === 'string') return opts
    let crossOrigin = false
    for (const [key, value] of opts) {
      if (key !== 'crossOrigin')
        {return `bearer({ ${key} }) is not a bearer option the native runtime knows`}
      const b = literalBool(value)
      if (b === undefined) return 'bearer({ crossOrigin }) must be a boolean literal'
      crossOrigin = b
    }

    return { entry: { kind: 'bearer', crossOrigin }, tokenNode: token, tokenNames: tokenBindings(token, scan) }
  }
  if (imported('retry')) {
    scan.lowered(MIDDLEWARE_MODULE, 'retry')
    const r = scanRetry(args[0])
    return typeof r === 'string' ? r : { entry: r }
  }
  if (imported('logger')) {
    scan.lowered(MIDDLEWARE_MODULE, 'logger')
    const opts = readOptions(args[0], 'logger(…)')
    if (typeof opts === 'string') return opts
    let production = false
    for (const [key, value] of opts) {
      if (key === 'log')
        {return 'logger({ log }) is a JavaScript function, which cannot be compiled — drop it to log to the platform console, which lowers'}
      if (key !== 'production')
        {return `logger({ ${key} }) is not a logger option the native runtime knows`}
      const b = literalBool(value)
      if (b === undefined) return 'logger({ production }) must be a boolean literal'
      production = b
    }

    return { entry: { kind: 'logger', production } }
  }
  if (imported('forwardHeaders')) {
    // Forwards headers from the INBOUND server request. On a client there is none — the web middleware is a no-op in the
    // browser for the same reason — so the native lowering is the same no-op, not a drop.
    scan.lowered(MIDDLEWARE_MODULE, 'forwardHeaders')
    return 'noop'
  }
  for (const [name, why] of Object.entries(UNLOWERABLE_MIDDLEWARE)) {
    if (imported(name)) {
      scan.lowered(MIDDLEWARE_MODULE, name)
      return why
    }
  }
  if (callee?.type === 'Identifier')
    {return `\`${callee.name}(…)\` is not a middleware the native runtime knows, and a custom middleware function cannot be compiled`}
  if (node?.type === 'Identifier') return referencedEntryProblem(node.name as string, scan)
  if (node?.type === 'ArrowFunctionExpression' || node?.type === 'FunctionExpression')
    {return 'an inline middleware function (`(req, next) => …`) runs JavaScript around every request, which cannot be compiled — use `bearer`, `retry` or `logger`, which lower'}

  return 'a middleware entry built at run time cannot be read at build time — write `bearer(…)`, `retry(…)` or `logger(…)` in `use: [...]`'
}

/** Why `bearer(arg)`'s token function does not lower, naming what is wrong with THIS one. */
function bearerTokenProblem(arg: AnyNode | undefined): string {
  const f = unwrapTypeLayers(arg) as AnyNode | undefined
  const shape = 'an inline function with no parameters that returns one expression — `bearer(() => useAuth().store.token())`'
  if (f?.type !== 'ArrowFunctionExpression' && f?.type !== 'FunctionExpression')
    {return `bearer(…)'s token is ${f?.type === 'Identifier' ? `\`${f.name as string}\`, a reference` : 'not a function written inline'}; the token is compiled into the request, so it must be ${shape}`}
  if (f.async === true || f.generator === true)
    {return `bearer(…)'s token function is ${f.async === true ? '`async`' : 'a generator'}; native code reads the token when the request is sent, without awaiting — return it directly: ${shape}`}
  if ((f.params as AnyNode[] | undefined)?.length)
    {return `bearer(…)'s token function takes a parameter, which the request never passes; it must be ${shape}`}

  return `bearer(…)'s token function has statements before its return; the token is compiled into the request, so it must be ${shape}`
}

/** Why a middleware passed by name (`use: [auth]`) does not lower, saying what the name holds. */
function referencedEntryProblem(name: string, scan: ModuleScan): string {
  for (const stmt of scan.body as AnyNode[]) {
    const decl = (stmt.type === 'ExportNamedDeclaration' ? stmt.declaration : stmt) as AnyNode | undefined
    if (decl?.type !== 'VariableDeclaration') continue
    const init = (decl.declarations as AnyNode[]).find((d) => d.id?.type === 'Identifier' && d.id.name === name)?.init as AnyNode | undefined
    const called = (unwrapTypeLayers(init) as AnyNode | undefined)?.callee as AnyNode | undefined
    if (called?.type === 'Identifier' && ['bearer', 'retry', 'logger'].some((m) => scan.isImportedReference(called, MIDDLEWARE_MODULE, m)))
      {return `\`${name}\` holds \`${called.name as string}(…)\`, and the native build reads a middleware only where \`use: [...]\` writes it — write \`${called.name as string}(…)\` there instead of \`${name}\``}
  }

  return `\`${name}\` is a custom middleware function, which cannot be compiled`
}


/** Read a `createHttp` config's `use` property. */
export function scanClientMiddleware(cfg: AnyNode | undefined, scan: ModuleScan): ClientMiddleware {
  const use = readObjectProp(cfg, 'use') as AnyNode | undefined
  if (use === undefined) return NO_MIDDLEWARE
  const arr = unwrapTypeLayers(use) as AnyNode | undefined
  if (arr?.type !== 'ArrayExpression') {
    return {
      entries: [],
      unlowerable: [
        '`use` is not an array literal, so its middleware cannot be read at build time',
      ],
    }
  }
  const reactive = moduleReactiveNames(scan.body as AnyNode[])
  const entries: ScannedEntry[] = []
  const unlowerable: string[] = []
  for (const el of (arr.elements as AnyNode[] | undefined) ?? []) {
    if (el === null || el === undefined) continue
    if (el.type === 'SpreadElement') {
      unlowerable.push('a spread inside `use` cannot be read at build time')
      continue
    }
    const r = scanEntry(el, scan, reactive)
    if (r === 'noop') continue
    if (typeof r === 'string') unlowerable.push(r)
    else entries.push(r)
  }

  return { entries, unlowerable }
}

/**
 * The client's middleware as the expression the emit hands to `PyreonHttp.send(…, middleware:)`, or `undefined` when
 * there is nothing to apply. Each bearer token is lowered HERE, at the call site, so it is the component's own expression.
 */
export function middlewareExpr(
  mw: ClientMiddleware,
  baseUrl: string,
  ctx: ParseContext,
): ExprIR {
  const args: ExprIR[] = []
  for (const e of mw.entries) if (e.tokenNode !== undefined) args.push(ctx.expr(e.tokenNode))
  // The web client checks the status AFTER its `use` chain returns (`throwHttpErrors`, the default), and rejects with
  // `HttpError` naming the request as sent — so the native check is the OUTERMOST layer, around every `use` entry.
  const payload: MiddlewarePayload = { baseUrl, entries: [{ kind: 'throwHttpErrors' }, ...mw.entries.map((e) => e.entry)] }

  return {
    kind: 'ext-expr',
    plugin: HTTP_PLUGIN_NAME,
    type: MIDDLEWARE_EXPR,
    payload: payload as never,
    args,
  }
}

/** The names of the lowered entries, for a message. */
export function middlewareNames(mw: ClientMiddleware): string {
  return mw.entries.map((e) => e.entry.kind).join(', ')
}

const payloadOf = (e: ExtExprIR): MiddlewarePayload => e.payload as unknown as MiddlewarePayload

/** Render the non-default retry fields as `name: value` / `name = value` pairs. */
function retryFields(
  r: RetryEntry,
  list: (xs: readonly string[]) => string,
  str: (s: string) => string,
  sep: string,
): string[] {
  const out: string[] = []
  if (r.limit !== undefined) out.push(`limit${sep}${r.limit}`)
  if (r.methods !== undefined) out.push(`methods${sep}${list(r.methods.map(str))}`)
  if (r.statuses !== undefined) out.push(`statuses${sep}${list(r.statuses.map(String))}`)
  if (r.network !== undefined) out.push(`network${sep}${r.network}`)
  if (r.respectRetryAfter !== undefined) out.push(`respectRetryAfter${sep}${r.respectRetryAfter}`)
  if (r.maxDelay !== undefined) out.push(`maxDelay${sep}${r.maxDelay}.0`)

  return out
}

/** Swift `[PyreonHttpMiddleware]` / Kotlin `List<PyreonHttpMiddleware>` — the runtime surface in PyreonHttp.{swift,kt}. */
export const middlewareExprEmitter: ExprEmitter = {
  readsLater: true,
  swift: (e, ctx) => {
    const p = payloadOf(e)
    let token = 0
    const items = p.entries.map((entry) => {
      switch (entry.kind) {
        case 'bearer': {
          const body = ctx.expr(e.args[token++]!)
          return `.bearer(baseUrl: ${ctx.stringLiteral(p.baseUrl)}, crossOrigin: ${entry.crossOrigin}, token: { ${body} })`
        }
        case 'retry': {
          const fields = retryFields(
            entry,
            (xs) => `[${xs.join(', ')}]`,
            (s) => ctx.stringLiteral(s),
            ': ',
          )

          return `.retry(PyreonRetryPolicy(${fields.join(', ')}))`
        }
        case 'logger':
          return `.logger(production: ${entry.production})`
        case 'throwHttpErrors':
          return '.throwHttpErrors'
      }
    })

    return `[${items.join(', ')}] as [PyreonHttpMiddleware]`
  },
  kotlin: (e, ctx) => {
    const p = payloadOf(e)
    let token = 0
    const items = p.entries.map((entry) => {
      switch (entry.kind) {
        case 'bearer': {
          const body = ctx.expr(e.args[token++]!)
          return `PyreonHttpMiddleware.Bearer(baseUrl = ${ctx.stringLiteral(p.baseUrl)}, crossOrigin = ${entry.crossOrigin}, token = { ${body} })`
        }
        case 'retry': {
          const fields = retryFields(
            entry,
            (xs) => `listOf(${xs.join(', ')})`,
            (s) => ctx.stringLiteral(s),
            ' = ',
          )

          return `PyreonHttpMiddleware.Retry(PyreonRetryPolicy(${fields.join(', ')}))`
        }
        case 'logger':
          return `PyreonHttpMiddleware.Logger(production = ${entry.production})`
        case 'throwHttpErrors':
          return 'PyreonHttpMiddleware.ThrowHttpErrors'
      }
    })

    return `listOf<PyreonHttpMiddleware>(${items.join(', ')})`
  },
}
