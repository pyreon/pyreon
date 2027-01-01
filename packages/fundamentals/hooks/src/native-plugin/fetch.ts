// How `useFetch<T>(url, init?)` crosses to native: a reactive `PyreonFetch<T>` container the component holds, driven by a
// mount-time harness (SwiftUI `.task`, Compose `LaunchedEffect(Unit)`) that issues the request and resolves or rejects it.
//
//   Swift   → `@State private var user = PyreonFetch<User>()` + `.task { await user.run { …; return decoded } }`
//   Kotlin  → `val user = remember { PyreonFetch<User>() }` + `LaunchedEffect(Unit) { user.run(launch = …) { …; decoded } }`
// The harness REGISTERS the request with the runtime (`run`), so `user.refetch()` re-runs it. It used to fetch inline
// (`begin()` … `resolve(…)`), and a compiled `refetch()` was a silent no-op on both targets — the same class as
// useQuery's #4504.
//
// The URL is BAKED into the harness, so it must be knowable at build time: an inline string, a module-scope string `const`, or a
// same-file endpoint call a request source (`@pyreon/http`) resolves. A request with a verb, headers or a body goes through
// `PyreonHttp` (the runtime with full verb support); a bare GET keeps the device-proven `URLSession` / `URL.readText` path.

import {
  classifyHeaderValue,
  hasDynamicKey,
  isNullishLiteral,
  kotlinHttpRequestArgs,
  kotlinSendLines,
  swiftHttpRequestArgs,
  swiftSendLines,
  kotlinStr,
  staticPropKey,
  swiftStr,
  type CallRecognizer,
  type DeclEmitter,
  type EmitContext,
  type ExprIR,
  type ExtDecl,
  type ExtPayload,
  type KotlinEmitContext,
  type ReceiverLowering,
  type ReceiverSite,
  type TypeIR,
} from '@pyreon/native-compiler/plugin-api'
import { call } from './hook-options'
import { writtenProperties, writtenValue } from './written-object'

// biome-ignore lint/suspicious/noExplicitAny: ESTree nodes are read structurally, as in the compiler.
type AnyNode = any

export const FETCH_TYPE = 'fetch'

interface FetchPayload {
  readonly type: TypeIR
  readonly url: string
  /**
   * The URL as a runtime TEMPLATE, when a query value is only known at runtime (`ep({ query: { q: search() } })`):
   * serialized as the harness builds the request — on mount, the moment the web evaluates the endpoint call.
   */
  readonly urlExpr?: ExprIR
  readonly method?: string
  readonly headers?: Readonly<Record<string, string>>
  /**
   * Header values that are runtime expressions, evaluated when the harness builds the request — on mount, the same moment
   * the web reads `init.headers`. Literals stay in `headers`.
   */
  readonly headerExprs?: Readonly<Record<string, ExprIR>>
  readonly body?: string
  /** The endpoint client's lowered `use: [...]` middleware (an `@pyreon/http` expression), applied around the request. */
  readonly middleware?: ExprIR
  /** The endpoint's request deadline in milliseconds (call → declaration → client → the web default). */
  readonly timeoutMs?: number
  /**
   * A body only known at runtime — `JSON.stringify(draft)`, a string a signal holds — evaluated when the harness builds
   * the request: on mount, the moment the web's `useFetch` reads `init.body`. Mutually exclusive with `body`.
   */
  readonly bodyExpr?: ExprIR
  /** A streamed body (`multipart` / a raw `body`) from an endpoint call, built on mount. */
  readonly upload?: ExprIR
  /**
   * An endpoint call (`useFetch(ep(…))`), whose promise resolves `undefined` for an answer without JSON (a bodyless 204 /
   * 205 / 304 or an empty body): the container then settles with no data instead of failing to decode.
   */
  readonly emptyAsUndefined?: boolean
}

const payloadOf = (d: ExtDecl): FetchPayload => d.payload as unknown as FetchPayload

/** A native `Error` — what the container's `error` field holds on both runtimes (and on the web). */
const ERROR_OBJECT: TypeIR = { kind: 'typeRef', name: 'Error', args: [] }

/** The fields a fetch container exposes as plain reads (the web reads them as signals), with their name there. `refetch` is a real method. */
const FETCH_FIELDS: ReadonlyMap<string, string> = new Map([['data', 'data'], ['pending', 'isPending'], ['error', 'error']])

const isStringLiteral = (node: AnyNode): boolean =>
  (node?.type === 'Literal' || node?.type === 'StringLiteral') && typeof node.value === 'string'

/**
 * `const x = useFetch<T>('/url', { method, headers, body })`. The decoded type comes from the generic argument. A request that
 * goes out with another verb, or without a header or its body, does something else than the author wrote, so whatever of these
 * cannot be sent stops the build. Only what a browser alone has (`credentials`, `cache`) is named in a warning and left out.
 */
export const recognizeFetch: CallRecognizer = (_call, ctx) => {
  const type = ctx.typeArg()
  const urlArg = ctx.args[0] as AnyNode | undefined
  // A request source's endpoint DSL — `useFetch<T>(getUser({ params: { id: '1' } }))` (`@pyreon/http`, through
  // `CompilerPlugin.requestSources`). A same-file, compile-time-templated call resolves to a concrete URL literal + HTTP
  // method, then feeds the path below exactly as if the author had written `useFetch<T>('/api/users/1', { method: 'GET' })`.
  // Reactive params / a non-literal client baseUrl bail (the source pushes the warning) and the call stays web.
  let resolvedUrl: string | undefined
  let emptyAsUndefined = false
  let resolvedEndpoint:
    | {
        method?: string | undefined
        headers?: Record<string, string> | undefined
        headerExprs?: Record<string, ExprIR> | undefined
        body?: string | undefined
        bodyExpr?: ExprIR | undefined
        urlExpr?: ExprIR | undefined
        upload?: ExprIR | undefined
        middleware?: ExprIR | undefined
        timeoutMs?: number | undefined
      }
    | undefined
  if (urlArg?.type === 'CallExpression' && urlArg.callee?.type === 'Identifier' && ctx.requests.has(urlArg.callee.name as string)) {
    const resolved = ctx.requests.resolve(urlArg.callee.name as string, urlArg.arguments?.[0] as AnyNode | undefined, {
      allowRuntimeParams: false,
      streaming: false,
      // The harness builds the request on mount — when the web evaluates the endpoint call — so a runtime body or
      // header value is read at the same moment on every target. It also passes the client's middleware to
      // `PyreonHttp.send(…, middleware:)`.
      runtimeValues: true,
      middleware: true,
    })
    if (!resolved) return null // warning already pushed; stays web
    ctx.recordDecode(type, resolved.response)
    resolvedUrl = resolved.url
    resolvedEndpoint = resolved
    emptyAsUndefined = resolved.emptyAsUndefined === true
  }
  // A module-scope `const` counts: naming an endpoint once and reusing it is ordinary, and the value is as known at build time
  // as an inline string.
  const constUrl = resolvedUrl === undefined ? ctx.staticString(urlArg) : null
  if (resolvedUrl === undefined && constUrl === null) {
    ctx.warn(
      `useFetch needs a statically-known url — an inline string, or a module-scope \`const\` holding one. The url is BAKED into the native request, so a computed one cannot be resolved at build time. Got ${urlArg?.type ?? 'nothing'}.`,
    )

    return null
  }
  const url = resolvedUrl ?? (constUrl as string)
  // No generic → `unknown` → Swift emits `decode(Any.self, …)`, which does NOT compile: `Any` cannot conform to Decodable. Kotlin
  // is unaffected, so this is a Swift-only silent break, and the device-proven examples all use the typed form.
  if (type.kind === 'unknown') {
    ctx.warn(
      `useFetch without a response type lowers to decode(Any.self, ...) on Swift, which does NOT compile - Any cannot conform to Decodable. Give it the shape you expect: useFetch<Response>('${url}') with a type/interface declared alongside the component. Kotlin compiles either way, so this breaks iOS only.`,
    )
  }
  const initArg = writtenValue(ctx.args[1], ctx) as AnyNode | undefined
  const where = call('useFetch', ctx.declName)
  const req: {
    method?: string
    headers?: Record<string, string>
    headerExprs?: Record<string, ExprIR>
    body?: string
    bodyExpr?: ExprIR
    urlExpr?: ExprIR
    upload?: ExprIR
    middleware?: ExprIR
    timeoutMs?: number
  } = {}
  if (resolvedEndpoint?.urlExpr !== undefined) req.urlExpr = resolvedEndpoint.urlExpr
  if (resolvedEndpoint?.upload !== undefined) req.upload = resolvedEndpoint.upload
  // An endpoint's verb / headers / json body are the DEFAULTS; an explicit second argument still wins (the loop below overwrites).
  if (resolvedEndpoint?.method) req.method = resolvedEndpoint.method
  if (resolvedEndpoint?.headers) req.headers = resolvedEndpoint.headers
  if (resolvedEndpoint?.headerExprs) req.headerExprs = { ...resolvedEndpoint.headerExprs }
  if (resolvedEndpoint?.body !== undefined) req.body = resolvedEndpoint.body
  if (resolvedEndpoint?.middleware !== undefined) req.middleware = resolvedEndpoint.middleware
  if (resolvedEndpoint?.timeoutMs !== undefined) req.timeoutMs = resolvedEndpoint.timeoutMs
  if (resolvedEndpoint?.bodyExpr !== undefined) req.bodyExpr = resolvedEndpoint.bodyExpr
  if (!isNullishLiteral(initArg)) {
    if (initArg.type !== 'ObjectExpression') {
      ctx.fail(`${where}: write its options as an object, in the call or as a constant of this file. iOS and Android must know at build time what they send.`)
    } else {
      for (const prop of writtenProperties(initArg, where, 'option', ctx) as AnyNode[]) {
        if (hasDynamicKey(prop)) ctx.fail(`${where}: write each option by name. The name \`${ctx.dynamicKeyText(prop)}\` is only known while the app runs.`)
        const key = staticPropKey(prop)
        if (!key) continue
        const value = ctx.unwrap(prop.value) as AnyNode
        const written = writtenValue(value, ctx) as AnyNode
        // As on the web: an option that is `undefined` was not passed.
        if (isNullishLiteral(value) || isNullishLiteral(written)) continue
        if (key === 'method') {
          if (!isStringLiteral(written)) {
            ctx.fail(`${where}: the \`method\` must be a string, in the call or as a constant of this file. For a method that changes, call \`useFetch\` once for each, or use \`useMutation\` of \`@pyreon/query\`.`)
          }
          req.method = String(written.value).toUpperCase()
        } else if (key === 'body') {
          delete req.body
          delete req.bodyExpr
          if (isStringLiteral(value)) {
            req.body = String(value.value)
          } else if (value !== undefined) {
            // A runtime body — `JSON.stringify(draft)` (the web-identical serializer), or any string expression. The
            // web reads `init.body` ONCE, at setup; the harness builds the request once, on mount — the same moment.
            // Its type is judged at emit, where inference can see it, so it is taken as written: `draft()!` is a string.
            req.bodyExpr = ctx.expr(prop.value)
          }
        } else if (key === 'headers') {
          if (written?.type !== 'ObjectExpression') {
            ctx.fail(`${where}: write the \`headers\` as an object, in the call or as a constant of this file. A value in it can be a prop or a signal: \`headers: { authorization: props.token }\`.`)
          }
          // An endpoint's literal headers are the defaults; an explicit header of the same name wins.
          const headers: Record<string, string> = { ...req.headers }
          const headerExprs: Record<string, ExprIR> = { ...req.headerExprs }
          for (const h of writtenProperties(written, where, 'header', ctx) as AnyNode[]) {
            if (hasDynamicKey(h)) ctx.fail(`${where}: write each header by name. The name \`${ctx.dynamicKeyText(h)}\` is only known while the app runs.`)
            const hk = staticPropKey(h)
            if (!hk) continue
            const hv = h.value as AnyNode | undefined
            if (!hv) continue
            // A runtime value is kept as an expression; its type is judged at emit time, where inference can see it.
            const v = classifyHeaderValue(hv, ctx)
            if (v.kind === 'literal') {
              headers[hk] = v.value
              delete headerExprs[hk]
            } else {
              delete headers[hk]
              headerExprs[hk] = v.expr
            }
          }
          if (Object.keys(headers).length > 0) req.headers = headers
          else delete req.headers
          if (Object.keys(headerExprs).length > 0) req.headerExprs = headerExprs
          else delete req.headerExprs
        } else {
          // `signal`, `credentials`, `mode`, … are web-fetch options with no native analogue. Naming them beats dropping them silently.
          ctx.warn(`useFetch init option "${key}" has no native equivalent and is ignored on iOS and Android.`)
        }
      }
    }
  }
  // A plain-url fetch decodes into `type` too, with no schema to settle its number fields: record it so the core can name an
  // integer-default field a fractional payload would fail to decode (#3956). The endpoint path recorded it above, with its schema.
  if (resolvedEndpoint === undefined) ctx.recordDecode(type, undefined)
  // The IR inside the payload (`TypeIR`) is JSON, which `ExtPayload` cannot express structurally.
  return { type: FETCH_TYPE, payload: { type, url, ...req, ...(emptyAsUndefined ? { emptyAsUndefined } : {}) } as unknown as ExtPayload }
}

/**
 * The middleware a harness sends through: an endpoint's (its client's `use: [...]`, led by `@pyreon/http`'s
 * `throwHttpErrors` check), or — for `useFetch(url)` — the one layer that rejects a non-2xx with the web hook's own
 * error, `[Pyreon] useFetch <url>: HTTP <status>`.
 */
function harnessMiddleware(p: FetchPayload, ctx: EmitContext, swift: boolean): string {
  if (p.middleware !== undefined) return ctx.expr(p.middleware, 0)
  const url = swift ? swiftStr(p.url) : kotlinStr(p.url)
  return swift
    ? `[.reject { $0.fetchError(url: ${url}) }] as [PyreonHttpMiddleware]`
    : `listOf<PyreonHttpMiddleware>(PyreonHttpMiddleware.Reject { it.fetchError(${url}) })`
}

/** What writes the request: a part of it that cannot be sent stops the build. */
const requestCtx = (ctx: EmitContext) => ({
  expr: (e: ExprIR, at?: number) => ctx.expr(e, at),
  rowFields: (t: TypeIR) => ctx.rowFields(t),
  stringLiteral: (value: string) => ctx.stringLiteral(value),
  inferType: (e: ExprIR) => ctx.inferType(e),
  warn: (message: string) => ctx.warn(message),
  refuse: (message: string): never => {
    throw new Error(`[Pyreon] ${message}`)
  },
})

/** `.task { await x.run { … } }` on the stable-identity host: registers the request (so `refetch()` re-runs it) and fetches it. Lines are relative to the modifier's own indentation. */
function swiftHarness(d: ExtDecl, ctx: EmitContext): readonly string[] {
  const p = payloadOf(d)
  const name = ctx.ident(d.name)
  const lines: string[] = [`.task {`, `  await ${name}.${p.emptyAsUndefined === true ? 'runAllowingEmpty' : 'run'} {`]
  // Every request goes through PyreonHttp, so a non-2xx REJECTS with the web's error (see `harnessMiddleware`) rather
  // than handing an error page to the decoder — the bare-URLSession path this replaced read any status as data.
  const where = `${call('useFetch', d.name)}:`
  // Header and body expressions are evaluated as the request is built, inside the harness.
  const args = swiftHttpRequestArgs(
    { method: p.method, url: p.urlExpr !== undefined ? ctx.expr(p.urlExpr, 0) : swiftStr(p.url), headers: p.headers, headerExprs: p.headerExprs, body: p.body, bodyExpr: p.bodyExpr, upload: p.upload, timeoutMs: p.timeoutMs },
    requestCtx(ctx),
    where,
  )
  for (const line of swiftSendLines(args, harnessMiddleware(p, ctx, true))) lines.push(`    ${line}`)
  // The web's endpoint promise resolves `undefined` for an answer without JSON: settled, no data (`nil` → `resolveEmpty`).
  if (p.emptyAsUndefined === true) lines.push(`    if __response.isNoContent { return nil }`)
  lines.push(`    return try __response.decode(${ctx.typeText(p.type)}.self)`)
  // A failure is the runtime's to record (`error`), so the closure just throws.
  lines.push(`  }`, `}`)

  return lines
}

/** `LaunchedEffect(Unit) { x.run(launch = …) { … } }` — registers the request with a launcher on the composable's scope so `refetch()` can re-run it; a SIBLING node keyed on a stable `Unit`, which recomposition does not cancel. */
function kotlinHarness(d: ExtDecl, ctx: KotlinEmitContext): readonly string[] {
  const p = payloadOf(d)
  const name = ctx.ident(d.name)
  const run = p.emptyAsUndefined === true ? 'runAllowingEmpty' : 'run'
  const lines: string[] = [`LaunchedEffect(Unit) {`, `  ${name}.${run}(launch = { __refetch -> ${ctx.coroutineScope()}.launch { __refetch() } }) {`]
  // Mirrors the Swift harness one-for-one: every request through PyreonHttp, a non-2xx rejected with the web's error.
  const where = `${call('useFetch', d.name)}:`
  const args = kotlinHttpRequestArgs(
    { method: p.method, url: p.urlExpr !== undefined ? ctx.expr(p.urlExpr, 0) : kotlinStr(p.url), headers: p.headers, headerExprs: p.headerExprs, body: p.body, bodyExpr: p.bodyExpr, upload: p.upload, timeoutMs: p.timeoutMs },
    requestCtx(ctx),
    where,
  )
  for (const line of kotlinSendLines(args, harnessMiddleware(p, ctx, false))) lines.push(`    ${line}`)
  const decode = `PyreonJson.decode<${ctx.typeText(p.type)}>(__response.body)`
  if (p.emptyAsUndefined === true) lines.push(`    if (__response.isNoContent) null else ${decode}`)
  else lines.push(`    ${decode}`)
  // A failure is the runtime's to record (`error`), so the lambda just throws.
  lines.push(`  }`, `}`)

  return lines
}

export const fetchDecl: DeclEmitter = {
  // The declaration was a closed `fetch` compiler kind before it moved here; the struct names the compiler derives from a
  // declaration's shape hash it under that name, so emitted names did not move.
  legacyKind: 'fetch',
  swift: (d, ctx) => `@State private var ${ctx.ident(d.name)} = PyreonFetch<${ctx.typeText(payloadOf(d).type)}>()`,
  kotlin: (d, ctx) => `val ${ctx.ident(d.name)} = remember { PyreonFetch<${ctx.typeText(payloadOf(d).type)}>() }`,
  lifecycle: {
    // A `.task` on a transparent conditional would restart forever (see `DeclLifecycle.stableHost`).
    stableHost: true,
    // After the compiler's own modifiers, in the order the fetch → query → stream harnesses always had.
    tailOrder: 10,
    swift: swiftHarness,
    kotlin: kotlinHarness,
  },
  // `<Suspense>` shows its fallback while ANY source is pending, `<ErrorBoundary>` while ANY failed.
  asyncState: {
    swift: (d, ctx) => ({ pending: `${ctx.ident(d.name)}.isPending`, error: `${ctx.ident(d.name)}.error != nil` }),
    kotlin: (d, ctx) => ({ pending: `${ctx.ident(d.name)}.isPending.value`, error: `${ctx.ident(d.name)}.error.value != null` }),
  },
  typing: {
    // `quotes.data()` is the web signal read: data → T | undefined, pending → boolean, error → an optional error object.
    // `data` is OPTIONAL on every layer (the web hook is `signal<T | undefined>(undefined)`, Swift is `var data: T?`, Kotlin is
    // `MutableState<T?>`); inferring a bare `T` made the receiver look provably non-null, so the Swift member emit STRIPPED the `?.`
    // the author wrote and produced `created.data.id` for `created.data()?.id`.
    callRead(d, property) {
      switch (property) {
        case 'data': {
          const t = payloadOf(d).type
          // Already a union carrying null/undefined — leave it alone rather than nesting a second optional layer.
          if (t.kind === 'union' && t.branches.some((b) => b.kind === 'null' || b.kind === 'undefined')) return t
          return { kind: 'union', branches: [t, { kind: 'undefined' }] }
        }
        case 'pending':
          return { kind: 'boolean' }
        case 'error':
          return { kind: 'union', branches: [ERROR_OBJECT, { kind: 'undefined' }] }
        default:
          return undefined
      }
    },
    // `quotes.data` — the property form, the native shape.
    member(d, property) {
      switch (property) {
        case 'data':
          return payloadOf(d).type
        case 'pending':
          return { kind: 'boolean' }
        case 'error':
          return { kind: 'union', branches: [ERROR_OBJECT, { kind: 'undefined' }] }
        default:
          return undefined
      }
    },
  },
}

/**
 * The container's field for an exact `<binding>.<prop>()` call or `<binding>.<prop>` read on the receiver (the web's signal-read
 * shape), or `undefined` for anything longer or not a plain field.
 */
function fieldOf(site: ReceiverSite): string | undefined {
  if (site.kind === 'call') {
    const callee = site.expr.callee
    if (site.expr.args.length !== 0 || callee.kind !== 'member' || callee.object.kind !== 'identifier') return undefined

    return FETCH_FIELDS.get(callee.property)
  }
  const read = site.expr
  if (read.object.kind !== 'identifier') return undefined

  return FETCH_FIELDS.get(read.property)
}

export const fetchReceiver: ReceiverLowering = {
  swift: {
    // `quotes.data()` → a plain @Observable property read. `refetch` is a real method (parens preserved by the generic call emit).
    expr(site, ctx) {
      const field = fieldOf(site)

      return field === undefined ? undefined : `${ctx.ident(site.receiver.name)}.${ctx.ident(field)}`
    },
  },
  kotlin: {
    // Compose `MutableState` fields: both the call form and the property form read `.value`.
    expr(site, ctx) {
      const field = fieldOf(site)
      return field === undefined ? undefined : `${ctx.ident(site.receiver.name)}.${field}.value`
    },
  },
}
