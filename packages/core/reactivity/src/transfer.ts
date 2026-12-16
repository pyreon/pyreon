/**
 * The browser side of the server-to-browser state channel ("transfer"): how
 * per-request server state (`@pyreon/store` today) reaches a live page,
 * including the scripts a streamed page writes after hydration started.
 *
 * - **Server.** `@pyreon/server`'s page writer walks the request's registries
 *   itself (the package that owns the state ships no producer) and writes, at
 *   every point it can write a script, `self.__PYREON_TRANSFER__.push({ k, v })`
 *   with what changed since its previous write.
 * - **Browser.** Each entry is applied ONCE, by whoever gets to it first:
 *   - the package that owns the state drains what is queued when its module
 *     loads ({@link _drainTransfer}), so state written before a lazily loaded
 *     store module existed still seeds it;
 *   - the client entry that hydrates (`startClient`, `hydrateIslands`)
 *     forwards every queued and later entry to the package's bridge
 *     ({@link _bridgeTransfer}); an entry whose package is not loaded yet
 *     stays queued for that package's drain.
 *
 *   An applied entry is marked (`d`), so the two never apply it twice, and
 *   entries are applied in page order.
 *
 * Internal protocol: exported from `@pyreon/reactivity/internal`, because the
 * packages that consume (store; query next) and the client entries already
 * depend on `@pyreon/reactivity`.
 */
import { isServer } from './environment'

/** One key's state, as it travels in the page. `d` marks an entry already applied. */
export interface TransferEntry {
  readonly k: string
  readonly v: unknown
  d?: 1
}

/** The page-global queue every transfer script pushes onto. */
export const TRANSFER_GLOBAL = '__PYREON_TRANSFER__'

/** Apply one entry's value; `false` leaves the entry queued for a later consumer. */
type Apply = (value: unknown) => boolean | void

function isEntry(value: unknown): value is TransferEntry {
  return typeof value === 'object' && value !== null && typeof (value as { k?: unknown }).k === 'string'
}

/** Apply `entry` once; a throw is reported and never stops the page's script or another entry. */
function deliver(key: string, apply: Apply, entry: unknown): void {
  if (!isEntry(entry) || entry.k !== key || entry.d) return
  try {
    if (apply(entry.v) !== false) entry.d = 1
  } catch (err) {
    entry.d = 1
    console.error(`[Pyreon] Applying the server's "${key}" state in the browser failed:`, err)
  }
}

/**
 * Apply every entry for `key` that is queued and not yet applied, in page
 * order. Only an array is the queue: markup with `id="__PYREON_TRANSFER__"`
 * makes the global an element (named access on Window), which is ignored.
 */
export function _drainTransfer(key: string, apply: Apply): void {
  const queue = (globalThis as Record<string, unknown>)[TRANSFER_GLOBAL]
  if (Array.isArray(queue)) for (const entry of queue) deliver(key, apply, entry)
}

/** Keys with a live forwarder, kept on the queue itself so two copies of this module share them. */
const LIVE = Symbol.for('pyreon.transfer.live')

interface TransferQueue extends Array<unknown> {
  [LIVE]?: Map<string, Apply>
}

/**
 * Browser, for a client entry: forward every entry for `key` — queued now
 * and pushed later by a streamed script — to the function on
 * `globalThis[bridge]` (`__PYREON_HYDRATE_STORES__` for stores), once that
 * package has loaded. Until then an entry stays queued for the package's own
 * {@link _drainTransfer}. Idempotent per key; does nothing on the server.
 */
export function _bridgeTransfer(key: string, bridge: string): void {
  if (isServer) return
  const g = globalThis as Record<string, unknown>
  const apply: Apply = (value) => {
    const fn = g[bridge]
    if (typeof fn !== 'function') return false
    ;(fn as (value: unknown) => void)(value)
  }
  if (!Array.isArray(g[TRANSFER_GLOBAL])) g[TRANSFER_GLOBAL] = []
  const queue = g[TRANSFER_GLOBAL] as TransferQueue
  _drainTransfer(key, apply)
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
  live.set(key, apply)
}
