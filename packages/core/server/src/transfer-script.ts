/**
 * The page writer of the server-to-browser state channel: one inline script
 * with the state of the active request that the page does not carry yet.
 *
 * `renderPage` writes it once, after the render. The stream branch writes it
 * at every point `renderToStream` lets it write (`interleave`: after the shell,
 * after each Suspense swap, at the end), each time with only what changed.
 *
 * The writer does ALL of the server's work, so the packages that own the
 * state ship none of it to the browser: it walks the request's registries
 * (`__PYREON_REQUEST_REGISTRY__`, published by `@pyreon/runtime-server`),
 * reads each entry through a structural contract ({@link TransferableEntry}),
 * diffs per top-level field against what it already wrote, serializes, and
 * reports an entry it cannot serialize. The browser side is
 * `@pyreon/reactivity/internal`'s `_consumeTransfer`, which the store calls when its module loads.
 *
 * The values go through `stringifyLoaderDataForScript`, the serializer for
 * loader data: `</script>`, `<!--`, U+2028/9 and `__proto__` keys are neutral.
 */
import { _jsxPath, _withoutJsx } from '@pyreon/core/internal'
import { stringifyLoaderDataForScript } from '@pyreon/router'
import { TRANSFER_GLOBAL } from '@pyreon/reactivity/internal'

// Named access on Window can make the global an element (markup with that
// id): only an array is the queue.
const QUEUE = `(self.${TRANSFER_GLOBAL}=Array.isArray(self.${TRANSFER_GLOBAL})?self.${TRANSFER_GLOBAL}:[])`
// A streamed script lands inside the app container: it removes itself so
// hydration never meets it (as the streamed head's scripts do), without
// declaring a global.
const SELF_REMOVE = ';document.currentScript&&document.currentScript.remove()'

/** The key an entry declares its `ssr` option under (`@pyreon/store`'s `SSR`). */
const SSR = Symbol.for('pyreon.ssr')

/**
 * What the writer needs from an entry of a request registry it sends: its
 * `state`, a fresh plain snapshot of its top-level fields, `[SSR]`, whether
 * that state may go into the page (`false`: never sent), and `_initial()`, the
 * value its setup gave each field. An entry without `[SSR]` predates this
 * contract (see the legacy store path below).
 */
interface TransferableEntry {
  readonly state: Record<string, unknown>
  readonly [SSR]?: boolean
  _initial?(): Record<string, unknown>
}

/**
 * The registries whose entries follow {@link TransferableEntry}, as
 * `[transfer key, the global its package publishes the active registry on]`.
 * The package's own resolver gives the map a store access would use (a
 * `setRegistryProvider` map first, then the request's); without it (an older
 * package) the request registry of the same name. `@pyreon/store` today;
 * another package joins by publishing its registry the same way.
 */
const TRANSFER_REGISTRIES: ReadonlyArray<readonly [key: string, resolver: string]> = [['store', '__PYREON_STORE_REGISTRY__']]

/**
 * Whether the page's route chain was approved — the condition under which
 * `serializeLoaderData` writes loader data, and the one under which the
 * transfer is written: a chain a guard refused rendered nothing of the page,
 * so what its guards and middleware wrote is never sent.
 */
export function routeChainApproved(router: object): boolean {
  return (router as { _initialGate?: () => boolean })._initialGate?.() !== true
}

interface RegistryHost {
  __PYREON_REQUEST_REGISTRY__?: unknown
  /** The store bridge an `@pyreon/store` from before the transfer channel reads its state through. */
  __PYREON_DEHYDRATE_STORES__?: unknown
}

/** The registry `name`'s entries live in now: its package's resolver, else the active request's, else `undefined`. */
function activeRegistry(name: string, resolver: string): Map<string, unknown> | undefined {
  const own = (globalThis as Record<string, unknown>)[resolver]
  if (typeof own === 'function') return (own as () => Map<string, unknown>)()
  const resolve = (globalThis as RegistryHost).__PYREON_REQUEST_REGISTRY__

  return typeof resolve === 'function' ? (resolve as (n: string) => Map<string, unknown> | undefined)(name) : undefined
}

/** What the page carries per entry and field: the value last written and its JSON. */
type Written = Map<string, Map<string, { value: unknown; json: string }>>

interface Row {
  id: string
  field: string
  value: unknown
  json: string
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
 * The fields of `registry`'s entries that the page does not carry yet, as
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
function changes(registry: Map<string, unknown>, written: Written, rows: Row[]): Record<string, Record<string, unknown>> | undefined {
  let out: Record<string, Record<string, unknown>> | undefined
  for (const [id, raw] of registry) {
    const entry = raw as TransferableEntry
    if (entry[SSR] !== true) continue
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
        `[Pyreon] Store "${id}" holds state that is not JSON-serializable, so it was left out of the page. ` +
          'Keep store state JSON-safe (convert on write), or declare the store with { ssr: false }.',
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

/** Whether `entry` follows the contract (an `@pyreon/store` from before it does not). */
function declaresSsr(entry: unknown): boolean {
  return typeof entry === 'object' && entry !== null && SSR in entry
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
 * interleave point of a stream.
 *
 * The rule, per top-level FIELD of each entry: a field is sent when its JSON
 * differs from what the page already carries for it (the first write sends
 * every field). What was written is recorded only once the script holds it,
 * so a value that could not be written is offered again at the next point.
 *
 * Mixed versions: when the request's store registry holds an entry from an
 * `@pyreon/store` older than the contract (no `[SSR]`), its state is written
 * the old way, through that version's `__PYREON_DEHYDRATE_STORES__`
 * (`window.__PYREON_STORE_STATE__`, the whole snapshot, again whenever it
 * changed), which that version's client reads.
 *
 * @param nonceAttr ` nonce="…"` (already sanitized) or `''`
 * @param streamed the scripts are written into the streamed app markup
 */
export function createTransferWriter(nonceAttr: string, streamed: boolean): () => string {
  const written = new Map<string, Written>()
  let legacy = ''

  return () => {
    const statements: string[] = []
    const values: string[] = []
    for (const [name, resolver] of TRANSFER_REGISTRIES) {
      const registry = activeRegistry(name, resolver)
      if (registry === undefined || registry.size === 0) continue
      if (name === 'store' && !Array.from(registry.values()).every(declaresSsr)) {
        const json = legacyStoreState()
        if (json !== '' && json !== legacy) {
          legacy = json
          statements.push(`window.__PYREON_STORE_STATE__=${json}`)
        }
        continue
      }
      let seen = written.get(name)
      if (seen === undefined) {
        seen = new Map()
        written.set(name, seen)
      }
      const rows: Row[] = []
      const v = changes(registry, seen, rows)
      if (v === undefined) continue
      try {
        values.push(stringifyLoaderDataForScript({ k: name, v }))
        record(seen, rows)
      } catch (err) {
        console.error(`[Pyreon] The "${name}" state was left out of the page: it is not JSON-serializable.`, err)
      }
    }
    if (values.length > 0) statements.unshift(`${QUEUE}.push(${values.join(',')})`)
    if (statements.length === 0) return ''

    return `<script${nonceAttr}>${statements.join(';')}${streamed ? SELF_REMOVE : ''}</script>`
  }
}

/** The whole store snapshot from a pre-contract `@pyreon/store`'s bridge, as script JSON, or `''`. */
function legacyStoreState(): string {
  const bridge = (globalThis as RegistryHost).__PYREON_DEHYDRATE_STORES__
  if (typeof bridge !== 'function') return ''
  try {
    const state: unknown = bridge()

    return state && typeof state === 'object' && Object.keys(state).length > 0 ? stringifyLoaderDataForScript(state) : ''
  } catch (err) {
    console.error('[Pyreon] The "store" state was left out of the page: it is not JSON-serializable.', err)

    return ''
  }
}
