/**
 * The browser side of the server-to-browser state channel ("transfer"): how
 * per-request server state (`@pyreon/store` today) reaches a live page,
 * including the scripts a streamed page writes after hydration started.
 *
 * - **Server.** `@pyreon/server`'s page writer walks the request's registries
 *   itself (the package that owns the state ships no producer) and writes, at
 *   every point it can write a script, `self.__PYREON_TRANSFER__.push({ k, v })`
 *   with what changed since its previous write (and `u`, the paths of the
 *   values that became `undefined`).
 * - **A client navigation.** zero's data endpoint answers the entries the
 *   page's server loaders wrote, and the router pushes them onto the same
 *   queue when it commits the navigation.
 * - **Browser.** The package that owns the state consumes its key when its
 *   module loads ({@link _consumeTransfer}): it applies what is queued (state
 *   written before a lazily loaded store module existed included), then each
 *   entry a later script or navigation pushes. The client entries call
 *   nothing, so an app without that package carries none of this. An applied
 *   entry leaves the queue (and is marked `d`, so no copy of this module
 *   applies it twice); only entries no package consumes yet stay, in order,
 *   for the one that will. Entries apply in page order.
 *
 * Internal protocol: exported from `@pyreon/reactivity/internal`, because the
 * packages that consume (store; query next) already depend on
 * `@pyreon/reactivity`.
 */
import { isServer } from './environment'

/**
 * One key's state, as it travels in the page. `u` lists the paths inside `v`
 * whose value is `undefined`, which JSON cannot carry (a server write of
 * `undefined` must still reach the browser). `d` marks an entry already applied.
 */
export interface TransferEntry {
  readonly k: string
  readonly v: unknown
  readonly u?: ReadonlyArray<ReadonlyArray<string>>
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
    if (Array.isArray(entry.u)) for (const path of entry.u) setUndefined(entry.v, path)
    apply(entry.v)
  } catch (err) {
    console.error(`[Pyreon] Applying the server's "${key}" state in the browser failed:`, err)
  }
}

/** A plain object, as JSON parses one (or one with no prototype). */
function isPlain(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && (Object.getPrototypeOf(value) ?? Object.prototype) === Object.prototype
}

/**
 * Write `undefined` at `path` inside `value`: each step an own data field of
 * a plain object (the last one may be missing), never `__proto__`. Any other
 * path (into an array, through a missing field, onto an accessor) writes
 * nothing, so one bad path never drops the entry.
 */
function setUndefined(value: unknown, path: unknown): void {
  if (!Array.isArray(path)) return
  let target = value
  path.forEach((key: unknown, i) => {
    const last = i === path.length - 1
    if (
      !isPlain(target) ||
      typeof key !== 'string' ||
      key === '__proto__' ||
      (Object.hasOwn(target, key) ? !('value' in Object.getOwnPropertyDescriptor(target, key)!) : !last)
    ) {
      target = undefined
    } else if (last) target[key] = undefined
    else target = target[key]
  })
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
  // What was applied leaves the queue: a long session of navigations must
  // not grow it.
  let kept = 0
  for (const entry of queue) if (!isEntry(entry) || entry.d !== 1) queue[kept++] = entry
  queue.length = kept
  let live = queue[LIVE]
  if (live === undefined) {
    const byKey = new Map<string, Apply>()
    live = byKey
    queue[LIVE] = byKey
    // Later scripts and navigations call `push` on this same array: an entry
    // whose key is consumed is applied at once and not kept; any other waits
    // in the queue for its consumer.
    queue.push = (...entries: unknown[]): number => {
      for (const entry of entries) {
        const fn = isEntry(entry) ? byKey.get(entry.k) : undefined
        if (fn === undefined) Array.prototype.push.call(queue, entry)
        else deliver((entry as TransferEntry).k, fn, entry)
      }

      return queue.length
    }
  }
  live.set(key, apply)
}
