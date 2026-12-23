// The Kotlin half of the `@pyreon/query` lowering: the `remember`ed containers and the
// `LaunchedEffect` / `DisposableEffect` harnesses that drive them.

import { kotlinHttpRequestArgs, kotlinSendLines, type EmitContext, type ExtDecl, type KotlinEmitContext } from '@pyreon/native-compiler/plugin-api'
import type { QueryPayload, StreamPayload } from './types'

const query = (d: ExtDecl): QueryPayload => d.payload as unknown as QueryPayload
const stream = (d: ExtDecl): StreamPayload => d.payload as unknown as StreamPayload

/** `const q = useQuery<T>(…)` → a remembered `PyreonQuery<T>` seeded with the cache key + staleMillis. The isStale-guarded `LaunchedEffect` harness is emitted with the component's effects. */
export function queryDeclKotlin(d: ExtDecl, ctx: EmitContext): string {
  const p = query(d)
  // A runtime-key / templated-URL / direct-value query constructs KEYLESS to mirror the Swift @State
  // constraint; the real key is applied in the LaunchedEffect harness via setKey (symmetric emit
  // across both targets).
  const key =
    p.queryKeyExpr !== undefined || p.urlExpr !== undefined || p.valueExpr !== undefined
      ? '""'
      : ctx.stringLiteral(p.queryKey)

  return `val ${ctx.ident(d.name)} = remember { PyreonQuery<${ctx.typeText(p.type)}>(queryKey = ${key}, staleMillis = ${p.staleMillis}L) }`
}

/**
 * `const s = useStream(…)` → a remembered `PyreonStream`; the `DisposableEffect` that starts and
 * stops it is emitted with the harnesses. `main = PyreonStreamMain` puts every state write and
 * `onEvent` call on the main looper, where the web runs the whole hook — the loop itself reads on
 * its own thread, and without this `onEvent` ran there.
 */
export function streamDeclKotlin(d: ExtDecl, ctx: EmitContext): string {
  const p = stream(d)
  return `val ${ctx.ident(d.name)} = remember { PyreonStream<${ctx.typeText(p.itemType)}>(maxEvents = ${p.maxEvents}L, main = PyreonStreamMain) }`
}

/**
 * useQuery: a `LaunchedEffect` per decl that hands the query the request it builds (`run`), with a
 * launcher on the composable's `rememberCoroutineScope()`. The query KEEPS both, so `q.refetch()`
 * re-runs the request later on that scope — cancelled when the composable leaves — and fetches it
 * now only when the cache is stale (a fresh hit serves the hydrated value). A background refresh of
 * already-cached data flips only isFetching, never isPending, so the UI never blanks.
 */
export function queryLifecycleKotlin(decl: ExtDecl, ctx: KotlinEmitContext): readonly string[] {
  const d = query(decl)
  const lines: string[] = []
  const name = ctx.ident(decl.name)
  // Runtime queries key the `LaunchedEffect` on the computed key string, so a key change (new
  // prop/signal) re-keys the cache (`setKey`) + re-runs the fetch — matching the web's reactive
  // queryKey. Static queries use `Unit`.
  const runtimeQuery = d.queryKeyExpr !== undefined || d.urlExpr !== undefined || d.valueExpr !== undefined
  // `enabled` is a second effect key (the harness re-runs when it flips) and gates the request.
  const enabled = d.enabled !== undefined ? ctx.expr(d.enabled, 0) : undefined
  const keyExpr = d.queryKeyExpr !== undefined ? ctx.expr(d.queryKeyExpr, 0) : ctx.stringLiteral(d.queryKey)
  lines.push(...kotlinEffectHeader(name, keyExpr, runtimeQuery, enabled))
  const runStart = lines.length
  // The request lambda: everything it reads (a URL param, a header token, a body) is read each time it RUNS, so a
  // refetch sends current values. A failure is the runtime's to record (`error`), so the lambda just throws.
  lines.push(`  ${name}.run(launch = { __refetch -> ${ctx.coroutineScope()}.launch { __refetch() } }) {`)
  if (d.valueExpr !== undefined) {
    // A DIRECT-VALUE queryFn (`() => <expr>`): the computed value. No network, no decode.
    lines.push(`    ${ctx.expr(d.valueExpr, 0)}`)
  } else {
    const kotlinUrl = d.urlExpr !== undefined ? ctx.expr(d.urlExpr, 0) : ctx.stringLiteral(d.url as string)
    if (d.method || d.headers || d.headerExprs || d.body !== undefined || d.bodyExpr !== undefined || d.upload !== undefined || d.middleware !== undefined || d.timeoutMs !== undefined) {
      // Mirrors the Swift PyreonHttp branch: a request with a VERB, headers, or a body goes through
      // PyreonHttp (readText() can express none of them).
      const args = kotlinHttpRequestArgs(
        { method: d.method, url: kotlinUrl, headers: d.headers, headerExprs: d.headerExprs, body: d.body, bodyExpr: d.bodyExpr, upload: d.upload, timeoutMs: d.timeoutMs },
        ctx,
        `Declaration ${decl.name}: useQuery queryFn fetch`,
      )
      // The client's `use: [...]`, when present, is applied around the request with the web's onion semantics.
      for (const line of kotlinSendLines(args, d.middleware !== undefined ? ctx.expr(d.middleware, 0) : undefined)) lines.push(`    ${line}`)
      if (d.undefinedData !== undefined) {
        // The web's fetcher resolves `undefined` for this answer, and TanStack FAILS the query with this error.
        const test = d.undefinedData.when === 'empty' ? '__response.isNoContent' : '__response.status == 204'
        lines.push(`    if (${test}) throw PyreonQueryDataUndefined(${ctx.expr(d.undefinedData.queryHash, 0)})`)
      }
      lines.push(`    PyreonJson.decode<${ctx.typeText(d.type)}>(__response.body)`)
    } else {
      // A bare `fetch(url)` queryFn: the web's `fetch` resolves whatever the status, and `r.json()` reads the body — so,
      // like the Swift twin's URLSession read, the body is decoded without a status check. (`URL.readText()` threw on a
      // 4xx / 5xx, so Android failed a query iOS and the web resolved.)
      lines.push(`    val body = withContext(Dispatchers.IO) { PyreonHttp.send(PyreonHttpRequest(url = ${kotlinUrl}), fallback = PyreonHttpOkHttp) }.body`)
      lines.push(`    PyreonJson.decode<${ctx.typeText(d.type)}>(body)`)
    }
  }
  lines.push(`  }`)
  if (enabled !== undefined) gateOnEnabled(lines, runStart, `  if (${enabled}) {`)
  lines.push(`}`)

  return lines
}

/** Wrap the request block (from `start` on) in the `enabled` guard, re-indented one level. */
function gateOnEnabled(lines: string[], start: number, open: string): void {
  for (let j = start; j < lines.length; j++) lines[j] = `  ${lines[j]}`
  lines.splice(start, 0, open)
  lines.push(`  }`)
}

/** The `DisposableEffect` that runs one `useStream` decl, KEYED on the request URL plus the restart tick; `onDispose` closes the connection. */
export function streamLifecycleKotlin(decl: ExtDecl, ctx: EmitContext): readonly string[] {
  const d = stream(decl)
  const name = ctx.ident(decl.name)
  const url = d.urlExpr !== undefined ? ctx.expr(d.urlExpr, 0) : ctx.stringLiteral(d.url)
  const req = [`method = ${ctx.stringLiteral(d.method)}`, `url = ${url}`]
  if (d.headers) {
    req.push(
      `headers = mapOf(${Object.entries(d.headers)
        .map(([k, v]) => `${ctx.stringLiteral(k)} to ${ctx.stringLiteral(v)}`)
        .join(', ')})`,
    )
  }
  // A runtime body is serialized per run; it is ALSO in the key, so a change re-opens the stream —
  // the web's tracked-source semantic.
  const bodyJson = d.requestBodyExpr !== undefined ? ctx.expr(d.requestBodyExpr, 0) : undefined
  if (d.requestBody !== undefined) req.push(`body = ${ctx.stringLiteral(d.requestBody)}`)
  else if (bodyJson !== undefined) req.push(`body = ${bodyJson}`)
  const request = `PyreonStreamRequest(${req.join(', ')})`
  const data = ctx.typeText(d.dataType)
  const enabled = d.enabled !== undefined ? ctx.expr(d.enabled, 0) : undefined
  // Only the parts that exist join the key, so a plain stream's emit is unchanged.
  const key = [`\${${url}}`, `\${${name}.restartTick.value}`]
  if (enabled !== undefined) key.push(`\${${enabled}}`)
  if (bodyJson !== undefined) key.push(`\${${bodyJson}}`)
  const onEvent =
    d.onEvent !== undefined
      ? `, onEvent = { ${d.onEvent.param === '_' ? '_' : ctx.ident(d.onEvent.param)} -> ${ctx.statements(d.onEvent.body, 6, undefined, { callback: true }).join('; ')} }`
      : ''
  const out = [`DisposableEffect("${key.join('#')}") {`]
  const pad = enabled !== undefined ? '    ' : '  '
  if (enabled !== undefined) out.push(`  if (${enabled}) {`)
  if (d.format === 'sse') {
    const opts: string[] = []
    if (d.events) opts.push(`events = listOf(${d.events.map((e) => ctx.stringLiteral(e)).join(', ')})`)
    if (d.lastEventId !== undefined) opts.push(`lastEventId = ${ctx.stringLiteral(d.lastEventId)}`)
    opts.push(
      d.reconnect === null
        ? 'reconnect = null'
        : `reconnect = PyreonStreamReconnect(attempts = ${d.reconnect.attempts}L, delay = ${d.reconnect.delay}L, maxDelay = ${d.reconnect.maxDelay}L, onEnd = ${d.reconnect.onEnd})`,
    )
    const payload = d.sseText ? 'm.data' : `PyreonJson.decode<${data}>(m.data)`
    out.push(
      `${pad}${name}.startSse(${request}, PyreonSseOptions(${opts.join(', ')})${d.accept !== undefined ? `, accept = ${ctx.stringLiteral(d.accept)}` : ''}${onEvent}) { m -> PyreonSseEvent(m.type, ${payload}, m.id) }`,
    )
  } else {
    const accept = d.accept !== undefined ? `, accept = ${ctx.stringLiteral(d.accept)}` : ''
    out.push(`${pad}${name}.startNdjson(${request}${accept}${onEvent}) { line -> PyreonJson.decode<${data}>(line) }`)
  }
  if (enabled !== undefined) {
    // The web's disabled branch: stop, read `idle`, keep what was received.
    out.push(`  } else {`)
    out.push(`    ${name}.idle()`)
    out.push(`  }`)
  }
  out.push(`  onDispose { ${name}.stop() }`)
  out.push(`}`)

  return out
}

/** The harness's opening: `LaunchedEffect` keyed on the runtime key (else `Unit`) plus `enabled` when present. */
function kotlinEffectHeader(name: string, keyExpr: string, runtimeQuery: boolean, enabled: string | undefined): string[] {
  const keys = [runtimeQuery ? keyExpr : 'Unit', ...(enabled !== undefined ? [enabled] : [])]
  const open = `LaunchedEffect(${keys.join(', ')}) {`

  return runtimeQuery ? [open, `  ${name}.setKey(${keyExpr})`] : [open]
}
