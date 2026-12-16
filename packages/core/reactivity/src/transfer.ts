/**
 * The server-to-browser state channel ("transfer"): how a package that holds
 * per-request state on the server (`@pyreon/store` today) gets it into the
 * browser without `@pyreon/server` depending on that package, and without the
 * package depending on the server.
 *
 * - **Server.** A package registers a producer for the ACTIVE request with
 *   {@link _provideTransfer}. The page writer (`@pyreon/server`) calls
 *   {@link _collectTransfer} wherever it can write a script — once at the end
 *   of a string render; after the shell, after each streamed Suspense swap and
 *   at the end of a stream — and writes each entry as
 *   `(self.__PYREON_TRANSFER__ ||= []).push({ k, v })`. A producer returns what
 *   changed since its previous call (or `undefined`), so a value first written
 *   inside a late boundary goes out with that boundary's swap.
 * - **Browser.** {@link _consumeTransfer} applies every entry already queued
 *   for its key, then each later push (a script parsed after the consumer's
 *   module ran).
 *
 * Producers live in the request's own registry (`__PYREON_REQUEST_REGISTRY__`,
 * published by `@pyreon/runtime-server`) and are dropped with it, so a page
 * can only ever carry the request's own state. Outside a request, and in a
 * browser, `_provideTransfer` does nothing.
 *
 * Internal protocol: exported from `@pyreon/reactivity/internal`, because the
 * packages that produce and consume (store; query next) already depend on
 * `@pyreon/reactivity` and nothing else they share.
 */
import { isServer } from './environment'

/** One key's state, as it travels in the page. */
export interface TransferEntry {
  readonly k: string
  readonly v: unknown
}

/**
 * Called by the page writer at each point it can write a script. Returns the
 * JSON-safe state that changed since its previous call, or `undefined` for
 * nothing new.
 */
export type TransferProducer = () => unknown

/** The registry name `@pyreon/runtime-server` keeps per request for producers. */
const REGISTRY_NAME = 'pyreon:transfer'

/** The page-global queue every transfer script pushes onto. */
export const TRANSFER_GLOBAL = '__PYREON_TRANSFER__'

function requestProducers(): Map<string, unknown> | undefined {
  const resolve: unknown = (globalThis as { __PYREON_REQUEST_REGISTRY__?: unknown }).__PYREON_REQUEST_REGISTRY__

  return typeof resolve === 'function'
    ? (resolve as (name: string) => Map<string, unknown> | undefined)(REGISTRY_NAME)
    : undefined
}

/**
 * Server: register the producer for `key` in the active request, created by
 * `create` the first time `key` is provided in that request (later calls keep
 * the first producer, so its record of what it already sent survives). Does
 * nothing in a browser or outside a request.
 */
export function _provideTransfer(key: string, create: () => TransferProducer): void {
  if (!isServer) return
  const producers = requestProducers()
  if (producers === undefined || producers.has(key)) return
  producers.set(key, create())
}

/**
 * Server: run every producer of the active request and return the entries
 * that have something to send, in registration order. A producer that throws
 * is reported and skipped; the page still renders. Empty outside a request.
 */
export function _collectTransfer(): TransferEntry[] {
  const producers = requestProducers()
  if (producers === undefined || producers.size === 0) return []
  const out: TransferEntry[] = []
  for (const [k, produce] of producers) {
    try {
      const v = (produce as TransferProducer)()
      if (v !== undefined) out.push({ k, v })
    } catch (err) {
      console.error(`[Pyreon] The "${k}" state could not be prepared for the browser and was left out of the page:`, err)
    }
  }

  return out
}

type Listener = (value: unknown) => void

/** Listeners per key, kept on the queue itself so two copies of this module share them. */
const LISTENERS = Symbol.for('pyreon.transfer.listeners')

interface TransferQueue extends Array<unknown> {
  [LISTENERS]?: Map<string, Set<Listener>>
}

function isEntry(value: unknown): value is TransferEntry {
  return typeof value === 'object' && value !== null && typeof (value as { k?: unknown }).k === 'string'
}

/**
 * The page's queue, created when no script wrote one. Anything else under the
 * name (markup with `id="__PYREON_TRANSFER__"` makes the global that element,
 * through named access on Window) is replaced by an empty queue.
 */
function pageQueue(): TransferQueue {
  const g = globalThis as Record<string, unknown>
  const current = g[TRANSFER_GLOBAL]
  if (Array.isArray(current)) return current as TransferQueue
  const queue: TransferQueue = []
  g[TRANSFER_GLOBAL] = queue

  return queue
}

/**
 * Browser: call `apply` with every value already queued for `key`, in page
 * order, then with each one pushed later. Returns the unsubscribe. Entries stay
 * in the queue (another consumer of the same key, a client constructed later,
 * still reads them); they are the page's own server state, bounded by what the
 * server wrote. Does nothing on the server.
 */
export function _consumeTransfer(key: string, apply: Listener): () => void {
  if (isServer) return () => {}
  const queue = pageQueue()
  for (const entry of queue) if (isEntry(entry) && entry.k === key) apply(entry.v)

  let listeners = queue[LISTENERS]
  if (listeners === undefined) {
    const byKey = new Map<string, Set<Listener>>()
    listeners = byKey
    queue[LISTENERS] = byKey
    // Later scripts call `push` on this same array: deliver each entry live.
    queue.push = (...entries: unknown[]): number => {
      const length = Array.prototype.push.apply(queue, entries)
      for (const entry of entries) {
        if (!isEntry(entry)) continue
        const forKey = byKey.get(entry.k)
        if (forKey !== undefined) for (const fn of [...forKey]) fn(entry.v)
      }

      return length
    }
  }
  let forKey = listeners.get(key)
  if (forKey === undefined) {
    forKey = new Set()
    listeners.set(key, forKey)
  }
  forKey.add(apply)
  const own = forKey

  return () => {
    own.delete(apply)
  }
}
