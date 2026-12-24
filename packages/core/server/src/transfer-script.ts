/**
 * The page writer of the server-to-browser state channel: one inline script
 * with the state of the active request that the page does not carry yet.
 *
 * `renderPage` writes it once, after the render. The stream branch writes it
 * at every point `renderToStream` lets it write (`interleave`: after the shell,
 * after each Suspense swap, at the end), each time with only what changed.
 *
 * It asks every producer registered with `@pyreon/reactivity/internal`'s
 * `_provideTransfer` (a package registers one when it loads: `@pyreon/store`,
 * `@pyreon/query`) for the active request's entries, and never imports one of
 * those packages. ONE rule for all of them, so a producer that also loads in a
 * browser stays a function that returns its entries: the writer diffs per
 * top-level field against what it already wrote, serializes, and reports an
 * entry it cannot serialize. The browser side is `_consumeTransfer`, which
 * each package calls itself.
 *
 * The values go through `stringifyLoaderDataForScript`, the serializer for
 * loader data: `</script>`, `<!--`, U+2028/9 and `__proto__` keys are neutral.
 */
import { _jsxPath, _withoutJsx } from '@pyreon/core/internal'
import { stringifyLoaderDataForScript } from '@pyreon/router'
import {
  _transferProducers,
  TRANSFER_GLOBAL,
  TRANSFER_SSR,
  type TransferPage,
  type TransferPart,
  type TransferProducer,
} from '@pyreon/reactivity/internal'

// Named access on Window can make the global an element (markup with that
// id): only an array is the queue.
const QUEUE = `(self.${TRANSFER_GLOBAL}=Array.isArray(self.${TRANSFER_GLOBAL})?self.${TRANSFER_GLOBAL}:[])`
// The script removes itself once it ran, without declaring a global: a streamed
// one lands inside the app container, where hydration must never meet it (as
// the streamed head's scripts do), and on every page the document would keep a
// second copy of the payload as the script's text.
const SELF_REMOVE = ';document.currentScript&&document.currentScript.remove()'

/**
 * Whether the page's store state may be sent: its route chain was approved
 * (the condition under which `serializeLoaderData` writes loader data). A
 * chain a guard refused rendered nothing of the page, so what its guards and
 * middleware wrote is never sent. A guard's not-found page (#5114) is an
 * approved chain, rendered only when nothing ran before the denial but the
 * steps of its own layouts: it sends what its own layouts' steps and the denying step wrote.
 */
export function routeChainApproved(router: object): boolean {
  return (router as { _initialGate?: () => boolean })._initialGate?.() !== true
}

interface StoreBridgeHost {
  __PYREON_REQUEST_REGISTRY__?: unknown
  /** The bridge an `@pyreon/store` from before `_provideTransfer` reads its state through. */
  __PYREON_DEHYDRATE_STORES__?: unknown
}

/** What the page carries per entry and field: the value last written and its JSON. */
type Written = Map<string, Map<string, { value: unknown; json: string }>>

interface Row {
  id: string
  field: string
  value: unknown
  json: string
}

type Parts = Map<string, TransferPart>

/**
 * What `produce` holds for the active request, by the key its consumer reads
 * (`query`, `query:admin`). Only an entry that says `[TRANSFER_SSR]: true` is
 * taken. A producer that throws is reported and sends nothing at this point;
 * the page and the other producers go on.
 */
function collect(key: string, produce: TransferProducer, page: TransferPage): Map<string, Parts> {
  const out = new Map<string, Parts>()
  try {
    for (const [id, part] of produce(page) ?? []) {
      if (part[TRANSFER_SSR] !== true) continue
      const channel = typeof part.channel === 'string' ? `${key}:${part.channel}` : key
      let parts = out.get(channel)
      if (parts === undefined) {
        parts = new Map()
        out.set(channel, parts)
      }
      parts.set(id, part)
    }
  } catch (err) {
    console.error(`[Pyreon] The "${key}" state was left out of the page: collecting it failed.`, err)
    out.clear()
  }

  return out
}

/**
 * Cheap dirty check, for primitives only: the same primitive as last written.
 * An object or array is always compared by its JSON: a value mutated in place
 * (`items().push(x); items.trigger()`) keeps its identity but not its content.
 */
function samePrimitive(last: { value: unknown } | undefined, value: unknown): boolean {
  return last !== undefined && (typeof value !== 'object' || value === null) && Object.is(last.value, value)
}

/**
 * The fields of `parts` that the page does not carry yet, as
 * `{ [id]: { [field]: value } }`, or `undefined` for nothing new. The rows to
 * record once the script is written go into `rows`. An entry whose state
 * cannot be serialized (a BigInt, a cycle, a throwing `toJSON`) is reported
 * with its id and left out; every other entry is still sent.
 *
 * JSON cannot carry JSX. A field with JSX that still holds the value its setup
 * gave it is left out: the same setup creates that JSX in the browser. Once the
 * field was written it is sent, with `null` for the JSX, as in the props of an
 * island.
 */
function changes(
  key: string,
  parts: Parts,
  written: Written,
  rows: Row[],
): Record<string, Record<string, unknown>> | undefined {
  let out: Record<string, Record<string, unknown>> | undefined
  for (const [id, entry] of parts) {
    const known = written.get(id)
    const own: Row[] = []
    let delta: Record<string, unknown> | undefined
    try {
      const state = entry.state
      for (const field of Object.keys(state)) {
        const value = state[field]
        const last = known?.get(field)
        if (samePrimitive(last, value)) continue
        const [json, sent, jsx] = _withoutJsx(value)
        // `undefined` / a function: not JSON, never sent.
        if (json === undefined || last?.json === json) continue
        const fromSetup = jsx && last === undefined && entry._initial?.()[field] === value
        if (process.env.NODE_ENV !== 'production' && jsx) warnJsxState(id, field, value as object, fromSetup)
        if (fromSetup) continue
        delta ??= Object.create(null) as Record<string, unknown>
        delta[field] = sent
        own.push({ id, field, value, json })
      }
    } catch (err) {
      console.error(
        `[Pyreon] ${key[0]!.toUpperCase()}${key.slice(1)} "${id}" holds state that is not JSON-serializable, so it was ` +
          'left out of the page. Keep it JSON-safe (convert on write), or keep it on the server: { ssr: false } on a ' +
          'store, { transfer: false } on a query.',
        err,
      )
      continue
    }
    if (delta === undefined) continue
    out ??= Object.create(null) as Record<string, Record<string, unknown>>
    out[id] = delta
    rows.push(...own)
  }

  return out
}

/** Development: the fields already reported, by the value they held, so a stream reports each once. */
const reported = /* @__PURE__ */ new WeakMap<object, Set<string>>()

/** Development: report the JSX in a field, and what the browser has there instead. */
function warnJsxState(id: string, field: string, value: object, fromSetup: boolean): void {
  const name = `${id}.${field}`
  const names = reported.get(value) ?? new Set()
  if (names.has(name)) return
  reported.set(value, names.add(name))
  const at = _jsxPath({ [field]: value })
  const what =
    at === undefined ? `"${field}" holds JSX` : at === field ? `"${at}" is JSX` : `"${at}" (and possibly other places) is JSX`
  // oxlint-disable-next-line no-console
  console.warn(
    `[Pyreon] Store "${id}": ${what}, which JSON cannot carry, so ` +
      (fromSetup
        ? `"${field}" was left out of the page and the browser keeps the value the store's own setup gives it.`
        : 'the browser gets `null` there.') +
      ' Keep data in the store and create the JSX where it is rendered.',
  )
}

/** Record `rows` as what the page now carries. */
function record(written: Written, rows: Row[]): void {
  for (const row of rows) {
    let fields = written.get(row.id)
    if (fields === undefined) {
      fields = new Map()
      written.set(row.id, fields)
    }
    fields.set(row.field, { value: row.value, json: row.json })
  }
}

/**
 * A writer for one page: each call returns the transfer script for the
 * active request at that point, or `''` when nothing is new. Call it inside
 * the request's render context, once for a string render, at every
 * interleave point of a stream, with what is known about the page then.
 *
 * The rule, per top-level FIELD of each entry: a field is sent when its JSON
 * differs from what the page already carries for it (the first write sends
 * every field). What was written is recorded only once the script holds it,
 * so a value that could not be written is offered again at the next point.
 *
 * @param nonceAttr ` nonce="…"` (already sanitized) or `''`
 */
export function createTransferWriter(nonceAttr: string): (page: TransferPage) => string {
  const written = new Map<string, Written>()
  let legacy = ''

  return (page) => {
    const values: string[] = []
    const statements: string[] = []
    const producers = _transferProducers()
    for (const [key, produce] of producers) {
      for (const [channel, parts] of collect(key, produce, page)) {
        let seen = written.get(channel)
        if (seen === undefined) {
          seen = new Map()
          written.set(channel, seen)
        }
        const rows: Row[] = []
        const v = changes(key, parts, seen, rows)
        if (v === undefined) continue
        try {
          values.push(stringifyLoaderDataForScript({ k: channel, v }))
          record(seen, rows)
        } catch (err) {
          console.error(`[Pyreon] The "${channel}" state was left out of the page: it is not JSON-serializable.`, err)
        }
      }
    }
    if (values.length > 0) statements.push(`${QUEUE}.push(${values.join(',')})`)
    if (!producers.has('store')) {
      const json = legacyStoreState()
      if (json !== '' && json !== legacy) {
        legacy = json
        statements.push(`window.__PYREON_STORE_STATE__=${json}`)
      }
    }
    if (statements.length === 0) return ''

    return `<script${nonceAttr}>${statements.join(';')}${SELF_REMOVE}</script>`
  }
}

/**
 * Mixed versions: an `@pyreon/store` from before `_provideTransfer` registers
 * no producer. When the active request holds stores of such a version, its
 * whole snapshot goes out the old way (`window.__PYREON_STORE_STATE__`, again
 * whenever it changed), which that version's client reads. As script JSON, or
 * `''`.
 */
function legacyStoreState(): string {
  const { __PYREON_REQUEST_REGISTRY__: resolve, __PYREON_DEHYDRATE_STORES__: bridge } = globalThis as StoreBridgeHost
  if (typeof bridge !== 'function' || typeof resolve !== 'function') return ''
  const stores = (resolve as (name: string) => Map<string, unknown> | undefined)('store')
  if (stores === undefined || stores.size === 0) return ''
  try {
    const state: unknown = bridge()

    return state && typeof state === 'object' && Object.keys(state).length > 0 ? stringifyLoaderDataForScript(state) : ''
  } catch (err) {
    console.error('[Pyreon] The "store" state was left out of the page: it is not JSON-serializable.', err)

    return ''
  }
}
