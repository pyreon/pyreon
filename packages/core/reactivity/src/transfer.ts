/**
 * The server-to-browser state channel ("transfer"): how per-request server
 * state (`@pyreon/store`, `@pyreon/query`) reaches a live page, including the
 * scripts a streamed page writes after hydration started.
 *
 * - **Server.** The package that owns the state registers one producer when its
 *   module loads ({@link _provideTransfer}). `@pyreon/server`'s page writer
 *   asks every registered producer, at every point it can write a script, and
 *   writes `self.__PYREON_TRANSFER__.push({ k, v })` with what changed since
 *   its previous write. It imports none of those packages.
 * - **Browser.** The package that owns the state consumes its key when its
 *   module loads ({@link _consumeTransfer}): it applies what is queued (state
 *   written before a lazily loaded store module existed included), then each
 *   entry a later script pushes. The client entries call nothing, so an app
 *   without that package carries none of this. An applied entry is marked
 *   (`d`) and lets go of its value, so no entry is applied twice, none keeps
 *   its payload in memory, and entries apply in page order.
 *
 * Internal protocol: exported from `@pyreon/reactivity/internal`, because the
 * packages that use it (store, query) already depend on `@pyreon/reactivity`.
 */
import { isServer } from './environment'

/** One key's state, as it travels in the page. `d` marks an entry already applied. */
export interface TransferEntry {
  readonly k: string
  v: unknown
  d?: 1
}

/** The page-global queue every transfer script pushes onto. */
export const TRANSFER_GLOBAL = '__PYREON_TRANSFER__'

/** The page a producer is asked for state for, at one point the writer can write a script. */
export interface TransferPage {
  /**
   * `true` only at the page's LAST write, and only for a page that rendered
   * whole: it answers 200, and no boundary showed a fallback, failed or timed
   * out. State that may only go out with a page the visitor was allowed to see
   * in full (query data) is produced here and nowhere else.
   */
  readonly complete: boolean
  /** The loader data the page carries, by route path (`null`: none, e.g. an islands-only page). */
  readonly loaderData: Readonly<Record<string, unknown>> | null
}

/** The key under which an entry says whether its state may go into the page (a store's `ssr` option). */
export const TRANSFER_SSR: unique symbol = Symbol.for('pyreon.ssr')

/** One entry of a producer: a fresh plain snapshot of its top-level fields. */
export interface TransferPart {
  /** Only `true` is sent: an entry that says nothing, or `false`, never is. */
  readonly [TRANSFER_SSR]?: boolean
  /** Read once per write. A field whose JSON the page already carries is not sent again. */
  readonly state: Record<string, unknown>
  /** Appended to the producer's key, for a consumer of its own (`query:admin`). */
  readonly channel?: string | undefined
  /** The value setup gave each field (a store's). A field with JSX that still holds it is not sent: the browser's setup creates it. */
  _initial?(): Record<string, unknown>
}

/**
 * The entries the ACTIVE request holds now, by id. Registered once per
 * process, so it must never close over a request: the writer calls it inside
 * the request's render context and it resolves that request's state itself.
 * With no active request it returns `undefined` or nothing, NEVER a
 * process-wide default: every visitor would be sent that.
 */
export type TransferProducer = (page: TransferPage) => Iterable<readonly [id: string, part: TransferPart]> | undefined

/**
 * On `globalThis`, as every registry shared between separately bundled
 * packages is: a server bundle can hold two copies of this module, and the
 * writer must see what both registered. A symbol, because a package also
 * registers in a browser (below), where markup can claim a string name.
 */
const PRODUCERS: unique symbol = Symbol.for('pyreon.transfer.producers')

/**
 * Register the producer of `key`'s state, once, when the package that owns the
 * state loads. The list holds functions only, one per package; registering a
 * key again replaces it (a dev server re-evaluating the module, a module
 * loaded twice), so it cannot grow.
 *
 * Never behind `isServer`: a server with a `document` polyfill renders requests
 * too. In a browser nobody asks, and the entry is one function.
 */
export function _provideTransfer(key: string, produce: TransferProducer): void {
  _transferProducers().set(key, produce)
}

/** Server: every registered producer, for the page writer. */
export function _transferProducers(): Map<string, TransferProducer> {
  return ((globalThis as { [PRODUCERS]?: Map<string, TransferProducer> })[PRODUCERS] ??= new Map())
}

/** Apply one entry's value. */
type Apply = (value: unknown) => void

function isEntry(value: unknown): value is TransferEntry {
  return typeof value === 'object' && value !== null && typeof (value as { k?: unknown }).k === 'string'
}

/** Apply `entry` once. */
function deliver(key: string, apply: Apply, entry: unknown): void {
  if (!isEntry(entry) || entry.k !== key || entry.d) return
  const value = entry.v
  entry.d = 1
  // The queue lives as long as the page: an applied entry keeps no payload.
  entry.v = undefined
  apply(value)
}

/**
 * Consumers per key, kept on the queue itself so two copies of this module
 * share them. None of them throws (see {@link _consumeTransfer}).
 */
const LIVE = Symbol.for('pyreon.transfer.live')

interface TransferQueue extends Array<unknown> {
  [LIVE]?: Map<string, Apply>
}

/**
 * Browser: apply every entry for `key` that is queued and not yet applied, in
 * page order, then each one a later script pushes. Only an array is the queue:
 * markup with `id="__PYREON_TRANSFER__"` makes the global an element (named
 * access on Window), which is replaced by an empty queue. Does nothing on the
 * server.
 */
export function _consumeTransfer(key: string, apply: Apply): void {
  if (isServer) return
  // A throw is reported here, once for every way an entry arrives: it must not
  // stop the page's script, another entry, or the action that delivered it.
  const safe: Apply = (value) => {
    try {
      apply(value)
    } catch (err) {
      console.error(
        process.env.NODE_ENV !== 'production'
          ? `[Pyreon] Applying the server's "${key}" state in the browser failed:`
          : `[Pyreon] transfer "${key}":`,
        err,
      )
    }
  }
  const g = globalThis as Record<string, unknown>
  if (!Array.isArray(g[TRANSFER_GLOBAL])) g[TRANSFER_GLOBAL] = []
  const queue = g[TRANSFER_GLOBAL] as TransferQueue
  for (const entry of queue) deliver(key, safe, entry)
  let live = queue[LIVE]
  if (live === undefined) {
    const byKey = new Map<string, Apply>()
    live = byKey
    queue[LIVE] = byKey
    // Later scripts call `push` on this same array: apply each entry live.
    queue.push = (...entries: unknown[]): number => {
      const length = Array.prototype.push.apply(queue, entries)
      for (const entry of entries) {
        const fn = isEntry(entry) ? byKey.get(entry.k) : undefined
        if (fn !== undefined) deliver((entry as TransferEntry).k, fn, entry)
      }

      return length
    }
  }
  live.set(key, safe)
}

/**
 * Browser: hand `value`, which arrived outside the page's scripts (in a server
 * action's answer), to `key`'s consumer. The caller names the key itself and
 * never takes it from the answer: otherwise an answer could write any
 * package's state. Nothing is queued: with no consumer for the key, the
 * package that owns the state is not loaded, and there is nothing here to
 * bring up to date.
 *
 * Every app with a server action carries this function, so it stays a lookup:
 * what guards and reports lives in {@link _consumeTransfer}, which only apps
 * with a consumer load.
 */
export function _deliverTransfer(key: string, value: unknown): void {
  const queue = (globalThis as Record<string, unknown>)[TRANSFER_GLOBAL] as TransferQueue | undefined
  queue?.[LIVE]?.get(key)?.(value)
}

/**
 * @internal The user this document was rendered for signed out: drop the
 * entries nobody applied yet, and ignore the ones a page that is still
 * streaming pushes from now on (they are all that user's).
 */
export function _sealTransfer(): void {
  const g = globalThis as Record<string, unknown>
  const queue: TransferQueue = []
  // The consumers stay: what an action answers from now on is the next user's.
  queue[LIVE] = (g[TRANSFER_GLOBAL] as TransferQueue | undefined)?.[LIVE] ?? new Map()
  queue.push = () => 0
  g[TRANSFER_GLOBAL] = queue
}
