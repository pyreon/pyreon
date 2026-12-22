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
 * `state`, a fresh plain snapshot of its top-level fields, and `[SSR]`,
 * whether that state may go into the page (`false`: never sent). An entry
 * without `[SSR]` predates this contract (see the legacy store path below).
 */
interface TransferableEntry {
  readonly state: Record<string, unknown>
  readonly [SSR]?: boolean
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
 * What {@link Written} records for a field whose value is `undefined`: no
 * JSON text is `undefined`, so it never equals a real value's JSON.
 */
const UNDEFINED_JSON = 'undefined'

/**
 * The fields of `registry`'s entries that the page does not carry yet, as
 * `{ [id]: { [field]: value } }`, or `undefined` for nothing new. A field
 * that became `undefined` (JSON has no such value) is sent as its path in
 * `u`, beside an entry object in the result. The rows to record once the
 * script is written go into `rows`. An entry whose state cannot be serialized
 * (a BigInt, a cycle, a throwing `toJSON`) is reported with its id and left
 * out; every other entry is still sent.
 */
function changes(
  registry: Map<string, unknown>,
  written: Written,
  rows: Row[],
  u: string[][],
): Record<string, Record<string, unknown>> | undefined {
  let out: Record<string, Record<string, unknown>> | undefined
  for (const [id, raw] of registry) {
    const entry = raw as TransferableEntry
    if (entry[SSR] !== true) continue
    const known = written.get(id)
    const own: Row[] = []
    const gone: string[][] = []
    let delta: Record<string, unknown> | undefined
    try {
      const state = entry.state
      for (const field of Object.keys(state)) {
        const value = state[field]
        const last = known?.get(field)
        // Cheap dirty check, for primitives only: the same primitive as last
        // written. An object or array is always compared by its JSON — a
        // value mutated in place (`items().push(x); items.trigger()`) keeps
        // its identity but not its content.
        if (last !== undefined && (typeof value !== 'object' || value === null) && Object.is(last.value, value)) continue
        const json = value === undefined ? UNDEFINED_JSON : JSON.stringify(value)
        // A function / symbol: not JSON, never sent.
        if (json === undefined || last?.json === json) continue
        delta ??= Object.create(null) as Record<string, unknown>
        if (value === undefined) gone.push([id, field])
        else delta[field] = value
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
    u.push(...gone)
  }

  return out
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
      const u: string[][] = []
      const v = changes(registry, seen, rows, u)
      if (v === undefined) continue
      try {
        values.push(stringifyLoaderDataForScript(u.length > 0 ? { k: name, v, u } : { k: name, v }))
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

// ─── A client navigation's data answer (#5164) ──────────────────────────────
//
// zero's `/_pyreon/data` runs only the page's server loaders; its answer
// carries the state they WROTE, for the router to push onto the browser's
// queue when the navigation commits. The page in the browser already holds
// state the visitor may have changed, so the starting point is not "what the
// page carries" but "what the loaders wrote": every top-level field a loader
// wrote during this request is sent, whatever its value (a logout setting
// `user` back to its `setup()` null must reach a browser that holds a user,
// and so must a write of `undefined`), and a field nobody wrote is not sent,
// so what the visitor did to it is kept.
//
// A write is seen by wrapping the field signal's write methods. The wrappers
// live only while a request tracks the signal: each request releases what it
// wrapped when it ends, and the last one restores the signal's own methods,
// so a signal shared across requests (a module-level signal a `setup()`
// returns) never stays patched. A write counts for the request it runs in
// (the active request registry), never for another one tracking the same
// signal at the same time.

/** A store's top-level field signal, as the store reads and writes it (`set` + `peek`). */
interface FieldSignal {
  (): unknown
  set(value: unknown): void
  update(fn: (value: unknown) => unknown): void
  trigger(): void
  peek(): unknown
}

/** An entry of a tracked registry, as {@link trackEntry} reads its fields. */
interface StoreLikeEntry extends TransferableEntry {
  readonly store?: Record<string, unknown>
}

/** Where a field signal's writes count in one request: its field name and its entry's written set. */
interface WriteTarget {
  readonly field: string
  readonly written: Set<string>
}

/** One request's tracking: per field signal of its entries, the targets its writes count into. */
type Targets = Map<object, WriteTarget[]>

/** Per tracked request registry, its tracking. Removed when the request releases it. */
const tracking = new WeakMap<Map<string, unknown>, Targets>()

/** Per tracked entry, the top-level fields written since tracking began. */
const writtenFields = new WeakMap<object, Set<string>>()

const WRITE_METHODS = ['set', 'update', 'trigger'] as const

/**
 * Per wrapped signal, its own write-method descriptors from before the wrap
 * (`undefined`: it had none, the method came from its prototype) and how many
 * requests track it now. Removed, with the methods restored, by the last
 * request's release.
 */
const wrapped = new WeakMap<object, { users: number; readonly saved: Array<PropertyDescriptor | undefined> }>()

function isFieldSignal(value: unknown): value is FieldSignal {
  return (
    typeof value === 'function' &&
    typeof (value as Partial<FieldSignal>).set === 'function' &&
    typeof (value as Partial<FieldSignal>).peek === 'function'
  )
}

/** Count a write to `sig` into the targets of the request it runs in. */
function recordWrite(sig: object): void {
  for (const [name, resolver] of TRANSFER_REGISTRIES) {
    const registry = activeRegistry(name, resolver)
    const targets = registry === undefined ? undefined : tracking.get(registry)?.get(sig)
    if (targets !== undefined) for (const target of targets) target.written.add(target.field)
  }
}

/** Wrap `sig`'s write methods, or count one more request on wrappers already there. */
function wrapSignal(sig: FieldSignal): void {
  const known = wrapped.get(sig)
  if (known !== undefined) {
    known.users++
    return
  }
  const own = sig as unknown as Record<string, unknown>
  const saved = WRITE_METHODS.map((method) => Object.getOwnPropertyDescriptor(sig, method))
  for (const method of WRITE_METHODS) {
    const original = own[method] as (...args: unknown[]) => unknown
    // An own property on this signal only: the shared signal prototype is
    // never touched.
    Object.defineProperty(sig, method, {
      configurable: true,
      writable: true,
      value(this: unknown, ...args: unknown[]): unknown {
        recordWrite(sig)

        return original.apply(this, args)
      },
    })
  }
  wrapped.set(sig, { users: 1, saved })
}

/** One request is done with `sig`: the last one restores its own write methods. */
function unwrapSignal(sig: object): void {
  const known = wrapped.get(sig)
  if (known === undefined || --known.users > 0) return
  wrapped.delete(sig)
  WRITE_METHODS.forEach((method, i) => {
    const descriptor = known.saved[i]
    if (descriptor === undefined) delete (sig as unknown as Record<string, unknown>)[method]
    else Object.defineProperty(sig, method, descriptor)
  })
}

/** Count every write to `entry`'s field signals (a `set` to the same value included) into its written set. */
function trackEntry(entry: unknown, targets: Targets): void {
  const e = entry as StoreLikeEntry
  if (typeof e !== 'object' || e === null || e[SSR] !== true || e.store === undefined) return
  const written = new Set<string>()
  writtenFields.set(e, written)
  for (const field of Object.keys(e.store)) {
    const sig = e.store[field]
    if (!isFieldSignal(sig)) continue
    let list = targets.get(sig)
    if (list === undefined) {
      list = []
      targets.set(sig, list)
      wrapSignal(sig)
    }
    list.push({ field, written })
  }
}

/**
 * Start recording which store fields the active request writes, for
 * {@link navigationTransfer}. Call it inside the request's context, before its
 * server loaders run (zero's data endpoint), and call the function it returns
 * when the request is done, however it ends: it removes every wrapper this
 * request installed (a signal another request still tracks keeps its wrapper
 * until that one is done too).
 *
 * Only the request's own registry is tracked (a `setStoreRegistryProvider`
 * map is not); a store created later in the request is tracked from its
 * creation, so what its `setup()` sets is not a write (a `setup()` that reads
 * the session sends those values on the next full page load, not on a
 * navigation).
 */
export function trackNavigationWrites(): () => void {
  const releases: Array<() => void> = []
  const requestRegistry = (globalThis as RegistryHost).__PYREON_REQUEST_REGISTRY__
  if (typeof requestRegistry === 'function') {
    for (const [name, resolver] of TRANSFER_REGISTRIES) {
      const registry = activeRegistry(name, resolver)
      if (registry === undefined || registry !== (requestRegistry as (n: string) => unknown)(name)) continue
      const targets: Targets = new Map()
      tracking.set(registry, targets)
      for (const entry of registry.values()) trackEntry(entry, targets)
      const ownSet = Object.getOwnPropertyDescriptor(registry, 'set')
      const set = registry.set
      // This request's map only; restored with the rest on release.
      registry.set = function (this: Map<string, unknown>, id: string, entry: unknown) {
        trackEntry(entry, targets)

        return set.call(this, id, entry)
      }
      releases.push(() => {
        if (ownSet === undefined) delete (registry as { set?: unknown }).set
        else Object.defineProperty(registry, 'set', ownSet)
        tracking.delete(registry)
        for (const sig of targets.keys()) unwrapSignal(sig)
      })
    }
  }
  let released = false

  return () => {
    if (released) return
    released = true
    for (const release of releases) release()
  }
}

/** A navigation answer's transfer entry: `u` lists the `[id, field]` paths whose value is `undefined`. */
interface NavigationEntry {
  k: string
  v: Record<string, Record<string, unknown>>
  u?: string[][]
}

/**
 * The transfer entries for a CLIENT NAVIGATION's data answer: per registry,
 * the fields its entries' writes touched since {@link trackNavigationWrites},
 * with their current values, as `[{ k, v, u? }]`, or `undefined` for nothing.
 * A field written to `undefined` goes into `u` (JSON cannot carry it); a
 * function or symbol is not JSON and is not sent, as on a page. `ssr: false`
 * entries are never sent; an entry whose state cannot be serialized is
 * reported with its id and left out.
 */
export function navigationTransfer(): NavigationEntry[] | undefined {
  let out: NavigationEntry[] | undefined
  for (const [name, resolver] of TRANSFER_REGISTRIES) {
    const registry = activeRegistry(name, resolver)
    if (registry === undefined) continue
    let v: Record<string, Record<string, unknown>> | undefined
    const u: string[][] = []
    for (const [id, raw] of registry) {
      const written = writtenFields.get(raw as object)
      if (written === undefined || written.size === 0 || (raw as TransferableEntry)[SSR] !== true) continue
      let delta: Record<string, unknown> | undefined
      const gone: string[][] = []
      try {
        const state = (raw as TransferableEntry).state
        for (const field of written) {
          const value = state[field]
          if (value !== undefined && JSON.stringify(value) === undefined) continue
          delta ??= Object.create(null) as Record<string, unknown>
          if (value === undefined) gone.push([id, field])
          else delta[field] = value
        }
      } catch (err) {
        console.error(
          `[Pyreon] Store "${id}" holds state that is not JSON-serializable, so it was left out of the navigation's data answer. ` +
            'Keep store state JSON-safe (convert on write), or declare the store with { ssr: false }.',
          err,
        )
        continue
      }
      if (delta === undefined) continue
      v ??= Object.create(null) as Record<string, Record<string, unknown>>
      v[id] = delta
      u.push(...gone)
    }
    if (v !== undefined) (out ??= []).push(u.length > 0 ? { k: name, v, u } : { k: name, v })
  }

  return out
}
