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
 * A key's producer in one request. The page writer calls `collect` at each
 * point it can write a script, then `sent` once that value is in the page (it
 * is not called when the value could not be written). `collect` returns the
 * JSON-safe state that changed since the last value that was SENT, or
 * `undefined` for nothing new.
 */
export interface TransferProducer {
  collect: () => unknown
  sent?: () => void
}

/** What {@link _collectTransfer} hands the page writer. */
export interface CollectedTransfer extends TransferEntry {
  /** Call once the entry is written into the page. */
  readonly sent: () => void
}

/** The registry name `@pyreon/runtime-server` keeps per request for producers. */
const REGISTRY_NAME = 'pyreon:transfer'

/** The page-global queue every transfer script pushes onto. */
export const TRANSFER_GLOBAL = '__PYREON_TRANSFER__'

interface Registration {
  create: () => TransferProducer
  producer: TransferProducer
}

function requestProducers(): Map<string, Registration> | undefined {
  const resolve: unknown = (globalThis as { __PYREON_REQUEST_REGISTRY__?: unknown }).__PYREON_REQUEST_REGISTRY__

  return typeof resolve === 'function'
    ? (resolve as (name: string) => Map<string, Registration> | undefined)(REGISTRY_NAME)
    : undefined
}

/**
 * Server: register the producer for `key` in the active request, created by
 * `create` the first time `key` is provided in that request. Returns `true`
 * when this call registered it; `false` outside a request, or when `key`
 * already has a producer (a later call with the same `create` keeps the first
 * producer, so its record of what it already sent survives; a different
 * `create` is a key collision between two packages, reported in development).
 *
 * "Outside a request" is the only condition: a server with a `document`
 * (happy-dom, a DOM polyfill) still renders requests.
 */
export function _provideTransfer(key: string, create: () => TransferProducer): boolean {
  const producers = requestProducers()
  if (producers === undefined) return false
  const existing = producers.get(key)
  if (existing !== undefined) {
    if (existing.create !== create && process.env.NODE_ENV !== 'production') {
      console.error(
        `[Pyreon] Two producers claim the "${key}" transfer key in one request; the first one is kept and the ` +
          'second is never sent. Give each package its own key.',
      )
    }

    return false
  }
  producers.set(key, { create, producer: create() })

  return true
}

/** Server: whether the active request has a producer for `key`. */
export function _hasTransfer(key: string): boolean {
  return requestProducers()?.has(key) === true
}

/**
 * Server: run every producer of the active request and return the entries
 * that have something to send, in registration order. A producer that throws
 * is reported and skipped; the page still renders. Empty outside a request.
 */
export function _collectTransfer(): CollectedTransfer[] {
  const producers = requestProducers()
  if (producers === undefined || producers.size === 0) return []
  const out: CollectedTransfer[] = []
  for (const [k, { producer }] of producers) {
    try {
      const v = producer.collect()
      if (v !== undefined) out.push({ k, v, sent: () => producer.sent?.() })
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

/** Call one listener; a throw is reported and never stops the page's script or another listener. */
function deliver(fn: Listener, entry: TransferEntry): void {
  try {
    fn(entry.v)
  } catch (err) {
    console.error(`[Pyreon] Applying the server's "${entry.k}" state in the browser failed:`, err)
  }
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
  for (const entry of queue) if (isEntry(entry) && entry.k === key) deliver(apply, entry)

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
        if (forKey !== undefined) for (const fn of [...forKey]) deliver(fn, entry)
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
