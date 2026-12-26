// The Swift half of the `@pyreon/query` lowering: the `@State` containers and the `.task` harnesses
// that drive them. Every harness is a pure function of the declaration's payload.

import { swiftHttpRequestArgs, swiftSendLines, type EmitContext, type ExtDecl } from '@pyreon/native-compiler/plugin-api'
import type { QueryPayload, StreamPayload } from './types'

const query = (d: ExtDecl): QueryPayload => d.payload as unknown as QueryPayload
const stream = (d: ExtDecl): StreamPayload => d.payload as unknown as StreamPayload

/**
 * `const q = useQuery<T>(() => ({ queryKey, queryFn, staleTime }))` → a `@State` `PyreonQuery<T>`
 * seeded with the cache key + staleSeconds (staleTime ms → seconds). The isStale-guarded `.task`
 * harness is appended on the body.
 */
export function queryDeclSwift(d: ExtDecl, ctx: EmitContext): string {
  const p = query(d)
  const staleSeconds = p.staleMillis / 1000
  // A runtime-key / templated-URL / direct-value query constructs KEYLESS: SwiftUI's @State default
  // can't reference other properties (props/signals), so the real key is computed + applied in the
  // `.task` harness via setKey.
  const key =
    p.queryKeyExpr !== undefined || p.urlExpr !== undefined || p.valueExpr !== undefined
      ? '""'
      : ctx.stringLiteral(p.queryKey)

  return `@State private var ${ctx.ident(d.name)} = PyreonQuery<${ctx.typeText(p.type)}>(queryKey: ${key}, staleSeconds: ${staleSeconds})`
}

/** `const s = useStream(…)` → an `@State` `PyreonStream`; the `.task(id:)` harness that runs it is appended on the stable-identity body host. */
export function streamDeclSwift(d: ExtDecl, ctx: EmitContext): string {
  const p = stream(d)
  return `@State private var ${ctx.ident(d.name)} = PyreonStream<${ctx.typeText(p.itemType)}>(maxEvents: ${p.maxEvents})`
}

/**
 * useQuery: a `.task` per decl that hands the query the request it builds (`run`). The query KEEPS
 * that request, so `q.refetch()` re-runs it later — from a tap, long after the task returned — and
 * fetches it now only when the cache is stale (a fresh hit serves the hydrated value). A background
 * refresh flips only isFetching, never isPending, so already-shown data never blanks.
 */
export function queryLifecycleSwift(decl: ExtDecl, ctx: EmitContext): readonly string[] {
  const d = query(decl)
  const lines: string[] = []
  const name = ctx.ident(decl.name)
  // Runtime queries (a key/URL built from a prop/signal, or a direct-value fetcher) key the harness
  // on the computed key string via `.task(id:)`, so a key change re-keys the cache (`setKey`) + re-runs
  // the fetch — matching the web's reactive queryKey. Static literal queries keep `.task {}`.
  const runtimeQuery = d.queryKeyExpr !== undefined || d.urlExpr !== undefined || d.valueExpr !== undefined
  // `enabled` joins the task's identity, so the harness re-runs when it flips (the web reads it tracked), and gates
  // the request: a disabled query does not fetch.
  const enabled = d.enabled !== undefined ? ctx.expr(d.enabled, 0) : undefined
  const keyExpr = d.queryKeyExpr !== undefined ? ctx.expr(d.queryKeyExpr, 0) : ctx.stringLiteral(d.queryKey)
  lines.push(...swiftTaskHeader(name, keyExpr, runtimeQuery, enabled))
  const runStart = lines.length
  // The request closure: everything it reads (a URL param, a header token, a body) is read each time it RUNS, so a
  // refetch sends current values. A failure is the runtime's to record (`error`), so the closure just throws.
  lines.push(`  await ${name}.run {`)
  if (d.valueExpr !== undefined) {
    // A DIRECT-VALUE queryFn (`() => <expr>`): the computed value. No network, no decode.
    lines.push(`    return ${ctx.expr(d.valueExpr, 0)}`)
  } else {
    const swiftUrl = d.urlExpr !== undefined ? ctx.expr(d.urlExpr, 0) : ctx.stringLiteral(d.url as string)
    if (d.method || d.headers || d.headerExprs || d.body !== undefined || d.bodyExpr !== undefined || d.upload !== undefined || d.middleware !== undefined || d.timeoutMs !== undefined) {
      // A request with a VERB, headers, or a body routes through PyreonHttp — exactly like useFetch's
      // method/headers path.
      const args = swiftHttpRequestArgs(
        { method: d.method, url: swiftUrl, headers: d.headers, headerExprs: d.headerExprs, body: d.body, bodyExpr: d.bodyExpr, upload: d.upload, timeoutMs: d.timeoutMs },
        ctx,
        `Declaration ${decl.name}: useQuery queryFn fetch`,
      )
      // The client's `use: [...]`, when present, is applied around the request with the web's onion semantics.
      for (const line of swiftSendLines(args, d.middleware !== undefined ? ctx.expr(d.middleware, 0) : undefined)) lines.push(`    ${line}`)
      if (d.undefinedData !== undefined) {
        // The web's fetcher resolves `undefined` for this answer, and TanStack FAILS the query with this error.
        const test = d.undefinedData.when === 'empty' ? '__response.isNoContent' : '__response.status == 204'
        lines.push(`    if ${test} {`)
        lines.push(`      throw PyreonQueryDataUndefined(queryHash: ${ctx.expr(d.undefinedData.queryHash, 0)})`)
        lines.push(`    }`)
      }
      lines.push(`    return try __response.decode(${ctx.typeText(d.type)}.self)`)
    } else {
      lines.push(`    let (bytes, _) = try await URLSession.shared.data(from: URL(string: ${swiftUrl})!)`)
      lines.push(`    return try PyreonJSON.decode(${ctx.typeText(d.type)}.self, from: bytes)`)
    }
  }
  lines.push(`  }`)
  if (enabled !== undefined) gateOnEnabled(lines, runStart, `  if ${enabled} {`)
  lines.push(`}`)

  return lines
}

/** Wrap the request block (from `start` on) in the `enabled` guard, re-indented one level. */
function gateOnEnabled(lines: string[], start: number, open: string): void {
  for (let j = start; j < lines.length; j++) lines[j] = `  ${lines[j]}`
  lines.splice(start, 0, open)
  lines.push(`  }`)
}

/** The `.task(id:)` modifier that runs one `useStream` decl: KEYED on the request URL plus the restart tick, so a runtime `:param` or `restart()` re-keys it. */
export function streamLifecycleSwift(decl: ExtDecl, ctx: EmitContext): readonly string[] {
  const d = stream(decl)
  const name = ctx.ident(decl.name)
  const url = d.urlExpr !== undefined ? ctx.expr(d.urlExpr, 0) : ctx.stringLiteral(d.url)
  const req = [`method: ${ctx.stringLiteral(d.method)}`, `url: ${url}`]
  if (d.headers) {
    req.push(
      `headers: [${Object.entries(d.headers)
        .map(([k, v]) => `${ctx.stringLiteral(k)}: ${ctx.stringLiteral(v)}`)
        .join(', ')}]`,
    )
  }
  // A runtime body is serialized per run; it is ALSO in the key, so a change re-opens the stream —
  // the web's tracked-source semantic.
  const bodyJson = d.requestBodyExpr !== undefined ? ctx.expr(d.requestBodyExpr, 0) : undefined
  if (d.requestBody !== undefined) req.push(`body: Data(${ctx.stringLiteral(d.requestBody)}.utf8)`)
  else if (bodyJson !== undefined) req.push(`body: Data(${bodyJson}.utf8)`)
  const request = `PyreonStreamRequest(${req.join(', ')})`
  const data = ctx.typeText(d.dataType)
  const enabled = d.enabled !== undefined ? ctx.expr(d.enabled, 0) : undefined
  // Only the parts that exist join the key, so a plain stream's emit is unchanged.
  const key = [`\\(${url})`, `\\(${name}.restartTick)`]
  if (enabled !== undefined) key.push(`\\(${enabled})`)
  if (bodyJson !== undefined) key.push(`\\(${bodyJson})`)
  let onEvent = ''
  if (d.onEvent !== undefined) {
    // The event parameter is typed for inference exactly as the stream's item, so `ev.data.field`
    // reads resolve like `s.latest()?.data.field`.
    const body = ctx.statements(d.onEvent.body, 10, new Map([[d.onEvent.param, d.itemType]]), { callback: true }).join('; ')
    onEvent = `, onEvent: { ${d.onEvent.param === '_' ? '_' : ctx.ident(d.onEvent.param)} in ${body} }`
  }
  const out = [`.task(id: "${key.join('#')}") {`]
  const pad = enabled !== undefined ? '    ' : '  '
  if (enabled !== undefined) out.push(`  if ${enabled} {`)
  if (d.format === 'sse') {
    const opts: string[] = []
    if (d.events) opts.push(`events: [${d.events.map((e) => ctx.stringLiteral(e)).join(', ')}]`)
    if (d.lastEventId !== undefined) opts.push(`lastEventId: ${ctx.stringLiteral(d.lastEventId)}`)
    opts.push(
      d.reconnect === null
        ? 'reconnect: nil'
        : `reconnect: PyreonStreamReconnect(attempts: ${d.reconnect.attempts}, delay: ${d.reconnect.delay}, maxDelay: ${d.reconnect.maxDelay}, onEnd: ${d.reconnect.onEnd})`,
    )
    const decode = d.sseText ? 'PyreonStreamDecode.sseText()' : `PyreonStreamDecode.sseJSON(${data}.self)`
    const accept = d.accept !== undefined ? `, accept: ${ctx.stringLiteral(d.accept)}` : ''
    out.push(`${pad}await ${name}.runSse(${request}, options: PyreonSseOptions(${opts.join(', ')})${accept}${onEvent}, decode: ${decode})`)
  } else {
    const accept = d.accept !== undefined ? `, accept: ${ctx.stringLiteral(d.accept)}` : ''
    out.push(`${pad}await ${name}.runNdjson(${request}${accept}${onEvent}, decode: PyreonStreamDecode.ndjson(${data}.self))`)
  }
  if (enabled !== undefined) {
    // The web's disabled branch: stop, read `idle`, keep what was received.
    out.push(`  } else {`)
    out.push(`    ${name}.idle()`)
    out.push(`  }`)
  }
  out.push(`}`)

  return out
}

/** The harness's opening: `.task(id:)` keyed on the runtime key and/or `enabled` (which a change re-runs), else `.task`. */
function swiftTaskHeader(name: string, keyExpr: string, runtimeQuery: boolean, enabled: string | undefined): string[] {
  if (!runtimeQuery && enabled === undefined) return [`.task {`]
  const id = enabled === undefined ? keyExpr : `"\\(${keyExpr})|\\(${enabled})"`

  return runtimeQuery ? [`.task(id: ${id}) {`, `  ${name}.setKey(${keyExpr})`] : [`.task(id: ${id}) {`]
}
