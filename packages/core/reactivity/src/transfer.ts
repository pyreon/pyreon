/**
 * The browser side of the server-to-browser state channel ("transfer"): how
 * per-request server state (`@pyreon/store` today) reaches a live page,
 * including the scripts a streamed page writes after hydration started.
 *
 * - **Server.** `@pyreon/server`'s page writer walks the request's registries
 *   itself (the package that owns the state ships no producer) and writes, at
 *   every point it can write a script, `self.__PYREON_TRANSFER__.push({ k, v })`
 *   with what changed since its previous write.
 * - **A client navigation.** zero's data endpoint answers the entries the
 *   page's server loaders produced (only the fields they changed), and the
 *   router hands them over with {@link _deliverTransfer}.
 * - **Browser.** The package that owns the state consumes its key when its
 *   module loads ({@link _consumeTransfer}): it applies what is queued (state
 *   written before a lazily loaded store module existed included), then each
 *   entry a later script pushes. The client entries call nothing, so an app
 *   without that package carries none of this. An applied entry is marked
 *   (`d`), so no entry is applied twice, and entries apply in page order.
 *
 * Internal protocol: exported from `@pyreon/reactivity/internal`, because the
 * packages that consume (store; query next) already depend on
 * `@pyreon/reactivity`.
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

/** Apply one entry's value. */
type Apply = (value: unknown) => void

function isEntry(value: unknown): value is TransferEntry {
  return typeof value === 'object' && value !== null && typeof (value as { k?: unknown }).k === 'string'
}

/** Apply `entry` once; a throw is reported and never stops the page's script or another entry. */
function deliver(key: string, apply: Apply, entry: unknown): void {
  if (!isEntry(entry) || entry.k !== key || entry.d) return
  entry.d = 1
  try {
    apply(entry.v)
  } catch (err) {
    console.error(`[Pyreon] Applying the server's "${key}" state in the browser failed:`, err)
  }
}

/** Consumers per key, kept on the queue itself so two copies of this module share them. */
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
  const g = globalThis as Record<string, unknown>
  if (!Array.isArray(g[TRANSFER_GLOBAL])) g[TRANSFER_GLOBAL] = []
  const queue = g[TRANSFER_GLOBAL] as TransferQueue
  for (const entry of queue) deliver(key, apply, entry)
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

/**
 * Browser: hand over entries that arrived after the page loaded (the data
 * endpoint's answer to a client navigation). They go through the same queue
 * as the page's scripts: applied now when their key's package is consuming,
 * else when it loads. Applied entries are then dropped from the queue, so a
 * long session of navigations does not grow it.
 */
export function _deliverTransfer(entries: readonly unknown[]): void {
  if (isServer || entries.length === 0) return
  const g = globalThis as Record<string, unknown>
  if (!Array.isArray(g[TRANSFER_GLOBAL])) g[TRANSFER_GLOBAL] = []
  const queue = g[TRANSFER_GLOBAL] as TransferQueue
  queue.push(...entries)
  let kept = 0
  for (const entry of queue) {
    if (!isEntry(entry) || entry.d !== 1) queue[kept++] = entry
  }
  queue.length = kept
}
