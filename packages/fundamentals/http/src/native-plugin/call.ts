// An endpoint CALLED from an event handler — `await signIn({ json: { email: email() } })` — as the native compiler
// lowers it.
//
// The declaration forms (`useFetch(ep(…))`, `useQuery(() => ep.query(…))`) read a request at mount or per query run.
// This is the other half of the web contract: a request issued when something HAPPENS, carrying what the user entered.
// On the web the call is a Promise that rejects on a non-2xx or a network failure; awaiting it inside an `async`
// handler ends the handler there and surfaces as an unhandled rejection. Natively:
//
//   Swift   → `try await PyreonHttp.call(PyreonHttpRequest(…))` inside the handler's `Task`, whose body the core
//             wraps in `do { … } catch { <report> }` (`ExprEmitter.throws`)
//   Kotlin  → `withContext(Dispatchers.IO) { PyreonHttp.call(PyreonHttpRequest(…), fallback = PyreonHttpOkHttp) }`
//             inside the handler's coroutine, wrapped in `try { … } catch` so a failure cannot crash the app
//
// Which positions lower is decided by the shape of the SOURCE, recorded once per file by `scanCallRoles` (an ESTree
// node carries no parent pointer, so a call cannot tell from its own node whether it is awaited):
//
//   - `await ep(…)` as a statement (or the expression body of an arrow) → lowers; the response is checked, not decoded.
//   - `ep(…)` as a statement, NOT awaited → fire-and-forget, exactly what the web does with an un-awaited Promise:
//     launched on its own Task / coroutine, a failure reported.
//   - `const user = await ep(…)` — the VALUE is the decoded JSON, and nothing on this path names the type to decode it
//     into, so it is refused by name and pointed at `useMutation<T>(ep.mutation())`, whose `T` does.
//
// A call in any other position (an argument to a hook recognizer, `useFetch(ep(…))`) is not this file's: it declines.

import {
  kotlinHttpRequestArgs,
  kotlinStr,
  swiftHttpRequestArgs,
  swiftStr,
  unwrapTypeLayers,
  type CallExprRecognizer,
  type ExprEmitter,
  type ExprIR,
  type ExtExprIR,
  type HttpRequestParts,
} from '@pyreon/native-compiler/plugin-api'
import { httpFacts } from './endpoint'

// biome-ignore lint/suspicious/noExplicitAny: ESTree nodes are read structurally, as in the compiler.
type AnyNode = any

/** The `ext-expr` type an endpoint call lowers to. */
export const HTTP_CALL_TYPE = 'http-call'

/** Where an endpoint call sits, which decides whether and how it lowers. */
type CallRole = 'awaited' | 'fired' | 'value'

interface CallRoles {
  readonly roles: WeakMap<object, CallRole>
  /** Names a `const x = <endpoint>` (or an alias of one) binds anywhere in the file: their calls may be endpoint calls. */
  aliases: Set<string>
}

const ROLES_KEY = '@pyreon/http:call-roles'

/** The roles `scanCallRoles` recorded for this file. */
function callRoles(source: { fileState<T>(key: string, init: () => T): T }): CallRoles {
  return source.fileState<CallRoles>(ROLES_KEY, () => ({ roles: new WeakMap(), aliases: new Set() }))
}

/** The name `node` calls, when it is a call of a bare identifier (`listItems(…)`), else `undefined`. */
function identifierCallee(node: AnyNode): string | undefined {
  if (node?.type !== 'CallExpression') return undefined
  const callee = node.callee as AnyNode

  return callee?.type === 'Identifier' ? (callee.name as string) : undefined
}

/** Whether `name` may be an endpoint here: one of the file's, or a name a `const` aliases one to. Scope decides later. */
const mayBeEndpoint = (name: string, endpoints: ReadonlyMap<string, unknown>, aliases: ReadonlySet<string>): boolean =>
  endpoints.has(name) || aliases.has(name)

/**
 * Record the role of every endpoint call in the file: one walk over the whole program, carrying each node's parent.
 * Cheap to skip — a file that declares no endpoint never walks.
 */
export function scanCallRoles(
  body: readonly AnyNode[],
  endpoints: ReadonlyMap<string, unknown>,
  source: { fileState<T>(key: string, init: () => T): T },
): void {
  if (endpoints.size === 0) return
  const { roles, aliases } = callRoles(source)
  collectAliases(body, endpoints, aliases)
  const visit = (node: AnyNode, parent: AnyNode | undefined, parentKey: string | undefined): void => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) visit(child, parent, parentKey)
      return
    }
    if (typeof node.type !== 'string') return
    // A position whose VALUE is discarded: an expression statement, or an arrow's expression body (a handler's
    // returned Promise is dropped by the event slot it is bound to).
    const discarded =
      parent?.type === 'ExpressionStatement' ||
      (parent?.type === 'ArrowFunctionExpression' && parentKey === 'body')
    const awaited = node.type === 'AwaitExpression'
    if (awaited || discarded) {
      const call = unwrapTypeLayers((awaited ? node.argument : node) as AnyNode) as AnyNode
      const name = identifierCallee(call)
      if (name !== undefined && mayBeEndpoint(name, endpoints, aliases)) {
        if (awaited) roles.set(call, discarded ? 'awaited' : 'value')
        else if (!roles.has(call)) roles.set(call, 'fired')
      }
    }
    for (const key of Object.keys(node)) {
      if (key === 'type' || key === 'start' || key === 'end' || key === 'loc' || key === 'range') continue
      const value = node[key]
      if (value !== null && typeof value === 'object') visit(value, node, key)
    }
  }
  for (const node of body) visit(node, undefined, undefined)
}

/**
 * Every name a `const x = y` binds where `y` is an endpoint or (transitively) such a name — the candidates for an alias
 * call (`const send = other; send()`). A candidate only lowers when the compiler's scope-aware lookup resolves it to a
 * request at the call (`ctx.requests`); a same-named binding elsewhere is not one.
 */
function collectAliases(body: readonly AnyNode[], endpoints: ReadonlyMap<string, unknown>, aliases: Set<string>): void {
  const pairs: [string, string][] = []
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) visit(child)
      return
    }
    const n = node as AnyNode
    if (n.type === 'VariableDeclarator' && (n.id as AnyNode | undefined)?.type === 'Identifier') {
      const init = unwrapTypeLayers(n.init as AnyNode) as AnyNode | undefined
      if (init?.type === 'Identifier') pairs.push([(n.id as AnyNode).name as string, init.name as string])
    }
    for (const key of Object.keys(n)) if (key !== 'type' && key !== 'start' && key !== 'end') visit(n[key])
  }
  visit(body)
  for (let grew = true; grew; ) {
    grew = false
    for (const [local, target] of pairs) {
      if (aliases.has(local) || !mayBeEndpoint(target, endpoints, aliases)) continue
      aliases.add(local)
      grew = true
    }
  }
}

/** What the emitter reads back off an `http-call` node. The runtime halves live in `args`, so renames reach them. */
interface CallPayload {
  readonly role: 'awaited' | 'fired'
  readonly method: string
  /** The literal URL; absent when `args[0]` is a runtime template. */
  readonly url?: string
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: string
  /** Names of the runtime headers, in `args` order after the url / body slots. */
  readonly headerExprNames: readonly string[]
  readonly hasUrlExpr: boolean
  readonly hasBodyExpr: boolean
  /** A streamed body (multipart / file) occupies the slot after the body. */
  readonly hasUpload?: boolean
  /** The client's middleware — always led by its `throwHttpErrors` status check — is the LAST arg. */
  readonly hasMiddleware?: boolean
  /** The request deadline in milliseconds. */
  readonly timeoutMs?: number
}

/** The request a call site calls (an endpoint, or a `const` alias of one), or `undefined` when it calls something else. */
function endpointCalled(site: Parameters<CallExprRecognizer>[0], ctx: Parameters<CallExprRecognizer>[1]): string | undefined {
  const facts = httpFacts(ctx)
  if (facts.endpoints.size === 0 || site.construct === true) return undefined
  const name = identifierCallee(site.node as AnyNode)
  if (name === undefined || !mayBeEndpoint(name, facts.endpoints, callRoles(ctx).aliases)) return undefined

  // A closer binding of the name (a callback's parameter, a local) is not the endpoint: the call is that binding's.
  return ctx.requests.has(name) ? name : undefined
}

/** Recognize an endpoint call in an expression position the scan classified. */
export const recognizeEndpointCall: CallExprRecognizer = (site, ctx) => {
  const name = endpointCalled(site, ctx)
  if (name === undefined) return undefined
  const role = callRoles(ctx).roles.get(site.node)
  if (role === undefined) return undefined
  if (role === 'value') {
    return ctx.unsupported(
      site.node,
      `using the value of \`await ${name}(…)\``,
      `the value is the decoded JSON response, and this call names no type to decode it into natively. Declare the request with a type — \`const m = useMutation<Reply>(${name}.mutation())\` — and read \`await m.mutateAsync(…)\` or \`m.data()\`; awaiting \`${name}(…)\` as a statement (its result unused) lowers as it is`,
    )
  }
  // The request is built when the call RUNS, so every runtime value — path params, query, body, headers — is
  // read at the moment the web reads it.
  const resolved = ctx.requests.resolve(name, site.args[0], {
    allowRuntimeParams: true,
    streaming: false,
    runtimeValues: true,
    // The send runs through the client's `use: [...]` and its `throwHttpErrors` check, so a non-2xx rejects with the
    // web's `HttpError` and a client with middleware lowers instead of staying web.
    middleware: true,
  })
  // Dropped, the call would leave a statement that sends nothing on iOS/Android while the web sends the request.
  if (resolved === null) return ctx.fail(`\`${name}(…)\` cannot build its request on iOS/Android, and without it the call would do nothing there:`)
  const args: ExprIR[] = []
  if (resolved.urlExpr !== undefined) args.push(resolved.urlExpr)
  if (resolved.bodyExpr !== undefined) args.push(resolved.bodyExpr)
  if (resolved.upload !== undefined) args.push(resolved.upload)
  const headerExprNames = Object.keys(resolved.headerExprs ?? {})
  for (const h of headerExprNames) args.push((resolved.headerExprs as Record<string, ExprIR>)[h] as ExprIR)
  if (resolved.middleware !== undefined) args.push(resolved.middleware)
  const payload: CallPayload = {
    role,
    method: resolved.method,
    ...(resolved.urlExpr === undefined ? { url: resolved.url } : {}),
    ...(resolved.headers !== undefined ? { headers: resolved.headers } : {}),
    ...(resolved.body !== undefined ? { body: resolved.body } : {}),
    headerExprNames,
    hasUrlExpr: resolved.urlExpr !== undefined,
    hasBodyExpr: resolved.bodyExpr !== undefined,
    ...(resolved.upload !== undefined ? { hasUpload: true } : {}),
    ...(resolved.middleware !== undefined ? { hasMiddleware: true } : {}),
    ...(resolved.timeoutMs !== undefined ? { timeoutMs: resolved.timeoutMs } : {}),
  }

  return { type: HTTP_CALL_TYPE, payload: payload as never, args }
}

/** The request parts of a call node, the URL rendered by `url`. */
function partsOf(e: ExtExprIR, url: (literal: string | undefined, expr: ExprIR | undefined) => string): HttpRequestParts {
  const p = e.payload as unknown as CallPayload
  let i = 0
  const urlExpr = p.hasUrlExpr ? e.args[i++] : undefined
  const bodyExpr = p.hasBodyExpr ? e.args[i++] : undefined
  const upload = p.hasUpload === true ? e.args[i++] : undefined
  const headerExprs: Record<string, ExprIR> = {}
  for (const h of p.headerExprNames) headerExprs[h] = e.args[i++] as ExprIR

  return {
    method: p.method,
    url: url(p.url, urlExpr),
    headers: p.headers,
    ...(p.headerExprNames.length > 0 ? { headerExprs } : {}),
    body: p.body,
    bodyExpr,
    upload,
    timeoutMs: p.timeoutMs,
  }
}

const WHERE = 'An awaited endpoint call:'

/** The middleware expression a call carries (always its last arg), when it has one. */
const middlewareOf = (e: ExtExprIR): ExprIR | undefined =>
  (e.payload as unknown as CallPayload).hasMiddleware === true ? e.args[e.args.length - 1] : undefined

export const endpointCallExpr: ExprEmitter = {
  // The core writes `try await` around it and wraps the enclosing Task / coroutine (see the file header).
  throws: true,
  swift(e, ctx) {
    const parts = partsOf(e, (literal, expr) => (expr !== undefined ? ctx.expr(expr, 0) : swiftStr(literal ?? '')))
    const request = `PyreonHttpRequest(${swiftHttpRequestArgs(parts, ctx, WHERE)})`
    const mw = middlewareOf(e)
    const tail = mw !== undefined ? `, middleware: ${ctx.expr(mw, 0)}` : ''
    if ((e.payload as unknown as CallPayload).role === 'awaited') return `PyreonHttp.call(${request}${tail})`
    // Not awaited on the web: the request is sent and the handler moves on; a rejection is unhandled. The request
    // is built HERE, as an argument — a `Task { … }` body runs after the handler returns and would read later state.
    return `PyreonHttp.fire(${request}${tail})`
  },
  kotlin(e, ctx) {
    const parts = partsOf(e, (literal, expr) => (expr !== undefined ? ctx.expr(expr, 0) : kotlinStr(literal ?? '')))
    // The request is BUILT on the calling thread — reading the component's state where the web reads it, at the
    // call — and only the blocking send moves to the IO dispatcher.
    const request = `PyreonHttpRequest(${kotlinHttpRequestArgs(parts, ctx, WHERE)})`
    const mw = middlewareOf(e)
    const tail = mw !== undefined ? `, middleware = ${ctx.expr(mw, 0)}` : ''
    const send = `withContext(Dispatchers.IO) { PyreonHttp.call(__request, fallback = PyreonHttpOkHttp${tail}) }`
    if ((e.payload as unknown as CallPayload).role === 'awaited') return `${request}.let { __request -> ${send} }`
    // Fire-and-forget: built before the launch, sent inside it, a failure reported rather than crashing the app.
    return `${request}.let { __request -> ${ctx.coroutineScope()}.launch { try { ${send} } catch (e: Throwable) { if (e is kotlin.coroutines.cancellation.CancellationException) throw e; System.err.println("[Pyreon] Unhandled error in an endpoint call: $e") } } }`
  },
}
