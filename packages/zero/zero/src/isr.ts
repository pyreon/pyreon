import { SizedMap } from '@pyreon/sized-map'
import { PREVIEW_COOKIE } from './preview'
import { readCookie } from './utils/signed-cookie'
import type { ISRConfig } from './types'
import { checkCacheOptions, type ConfigCode, consoleWarn, ISR_HANDLER_ONLY } from './config-code'
import { ISLAND_EXPIRES_HEADER, islandSignaturesExpiring } from './server-island-token'
import { _grantSharedCache, hasCspNonce, sharedWindow } from './page-cache-control'
import { DEFAULT_REVALIDATE, NEVER_STALE_SHARED_WINDOW, validateIsrConfig } from './isr-config'
import { claimResponseHooks } from './response-hooks'
import { _awaitRender, _detachedRunner, _openHandlerScope, _privateResponse, _requestPerVisitor, _withHandlerScope } from '@pyreon/runtime-server/internal'
import type { CacheFront } from '@pyreon/server/internal'
import { _renderForStore, _withServerParts, withResponseHooks } from '@pyreon/server/internal'
import { reportPageCache, watchForPageCache } from './hidden-cache'
import { backgroundFront, saysGone, storedHeaders } from './isr-gate'
import { overtakeEarlier, type RenderTicket } from './render-ticket'
import { createMemoryStore, type ISRCacheEntry, type ISRStore } from './isr-store'
import { hasSearch, ownKeyProblem, type PageAddress, pageAddress, pagesUnder, spellingsOf, urlOfPage } from './page-address'
import { HIDDEN_CACHE_PROBLEM, HIDDEN_MIDDLEWARE_PROBLEM, secondCacheProblem } from './page-cache-problem'
import type { PageWindow } from './route-revalidate'
import { pageKeeper, type ZeroServerParts, zeroServerParts } from './server-parts'
import { _carryPlatformProperties } from './visitor-request'

export { _isrTagIndexSize, createMemoryStore, type ISRCacheEntry, type ISRStore } from './isr-store'

// Dev-mode counter sink — see packages/internals/perf-harness for contract.
// Zero cost in prod (gate folds to `false`, optional-chain short-circuits).
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

/**
 * How many keys of failed deletes a handler remembers, oldest out first. Past
 * it, only `revalidateNow(page)` and `revalidateAll()` reach the forgotten page.
 */
const UNDELETED_MAX = 10_000

/** The statuses of an answer that may have no body, not even an empty one. */
const BODILESS = [204, 205, 304]

/** Is the body compressed? Then it is no text, and only a visitor who accepts that encoding can read it. */
const isEncoded = ({ headers }: Response): boolean => (headers.get('content-encoding') ?? 'identity') !== 'identity'

/** For a visitor who left while they waited for the page: nothing is rendered for them. */
const answerNobody = (): Response => new Response(null, { status: 499, headers: { 'cache-control': 'no-store' } })

const COMPRESSED =
  'The function in createISRHandler() returns compressed pages: they are handed on and not stored. '
  + 'Give it the handler itself, whose middleware runs in front of the cache, or compress in front of createISRHandler().'

const UNKNOWN =
  'The function in createISRHandler() answered without giving its Request to the handler, so the cache cannot tell whether the page '
  + 'is the same for everyone: it is handed on and not stored. Pass on the Request the function gets.'

/** Once per process: every page of such an app is behind the same middleware. */
let hasReportedMiddleware = false

/** @internal Test reset. */
export function _resetHiddenMiddlewareReport(): void {
  hasReportedMiddleware = false
}

/** How many pages a purge deletes at the same time. */
const PURGE_PARALLEL = 16

const CANNOT_DELETE
  = '[Pyreon ISR] The page is stored, and the store has no `delete`: it stays until it is rendered again. Give the store a `delete`.'

const noAddress = (page: string): string =>
  `[Pyreon ISR] revalidateNow() takes the address of a page as a visitor opens it, like "/orders?page=2". It got ${JSON.stringify(page)}.`

/** Run `work` for every key, at most `PURGE_PARALLEL` at a time. `work` must not reject. */
async function forEachKey(keys: ReadonlySet<string>, work: (key: string) => Promise<void>): Promise<void> {
  // The workers share one iterator, so each key is taken once.
  const rest = keys.values()
  await Promise.all(
    Array.from({ length: Math.min(PURGE_PARALLEL, keys.size) }, async () => {
      for (const key of rest) await work(key)
    }),
  )
}

// Test-only size probe (leak lock): the renders a cache tracks. A WeakMap
// keyed by a purge of the cache, which every server around it has too, so the
// probe never keeps the cache alive.
const _renderProbes = new WeakMap<PagePurges['revalidateNow'], () => number>()

/** @internal Test-only: number of renders in progress that the cache of `server` tracks. */
export function _isrRendersInProgress(server: PagePurges): number {
  return _renderProbes.get(server.revalidateNow)?.() ?? -1
}

// Internal alias for the default-shape entry — keeps function bodies tidy
// while staying source-compatible with the public `ISRCacheEntry` export.
type CacheEntry = ISRCacheEntry

/**
 * What a background render gives the cache: the page, `'never'` when the stored
 * one has to go (the page is gone, or no render of it can be stored), `null`
 * when it says nothing about the page.
 */
type NewPage = Omit<CacheEntry, 'timestamp'> | 'never' | null

/**
 * ISR handler with stale-while-revalidate semantics.
 *
 * Wraps an SSR handler and caches responses per URL path. Serves stale
 * content immediately while revalidating in the background. The cache
 * backing is **pluggable** via `config.store` (default:
 * `createMemoryStore({ maxEntries: 1000 })`) — pass a custom `ISRStore`
 * implementation backed by Redis / Vercel KV / Cloudflare KV / Upstash
 * etc. to share state across horizontally-scaled instances. Without an
 * external store, each instance has its own per-process cache (which
 * is fine for single-instance deploys; behaviour-identical to the
 * pre-pluggable-store implementation).
 *
 * Default in-memory store: bounded by `config.maxEntries` (default
 * `1000`) with insertion-order LRU eviction. Without the cap, unbounded
 * URL spaces like `/user/:id` would grow cache memory without limit
 * over the server's lifetime — a real leak in long-running deployments.
 * `config.maxEntries` is ignored when a custom `config.store` is supplied
 * (the custom store owns its own eviction policy).
 */
/**
 * `headers` (a rendered response's) plus `x-isr-cache: status`, as a
 * `Headers`: every `Set-Cookie` value kept. A plain-object copy kept only
 * the last one (a session and a locale cookie on one page lost one).
 */
function withCacheStatus(headers: Headers, status: 'BYPASS' | 'MISS'): Headers {
  const out = new Headers(headers)
  out.set('x-isr-cache', status)

  return out
}

/** `response` as it is, with the word that the cache had no part in it. */
const passedOn = (response: Response): Response =>
  new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: withCacheStatus(response.headers, 'BYPASS'),
  })

/**
 * The purges of a page cache, for a webhook, a CMS or an admin page that knows
 * when a page changed. They are on every server of `createServer` and on a
 * `createISRHandler`. On a server without stored pages they find nothing.
 */
export interface PagePurges {
  /**
   * Drop one stored page: give its address as a visitor opens it, with the
   * `base` and the query (`/orders?page=2`). It is found the way it was stored,
   * so on a route with a `search` every other spelling of the address drops it
   * too. The pages of the path with another query stay.
   *
   * With a `cacheKey` function, give a key it returns. Every page under that
   * key goes, also those with a query, and those another server or an earlier
   * run put into the same store.
   *
   * The next request for the page will MISS and re-render fresh. Returns
   * `{ dropped: true }` if a page was found and deleted, `{ dropped: false }`
   * if there was none, and a `problem` when a page is stored but cannot be
   * dropped, or when no page can have what you gave.
   *
   * Useful for webhook-driven invalidation: a CMS notifies that a post
   * was updated, the webhook handler calls `server.revalidateNow('/posts/123')`,
   * and the very next visitor gets the fresh content — no stale window.
   *
   * Covers a render of the page that is in progress too: once the promise
   * resolves, its page is not in the store, and a new request renders its own
   * page instead of waiting for that one. Two limits: a store write that takes
   * longer than `revalidateTimeoutMs` is removed when it lands, not before the
   * promise resolves, and a store without `delete` keeps what it has. This
   * holds for the instance the method is called on; another instance that
   * shares the store can still finish a render it started earlier.
   *
   * Rejects when the store cannot delete the page. The handler remembers its
   * key (up to 10,000 of them), and every later purge of any kind on this
   * instance tries it again, without rejecting when only that one fails again.
   *
   * Idempotent. Safe to call against keys that don't exist (returns
   * `dropped: false` cleanly).
   */
  revalidateNow(page: string): Promise<{ dropped: boolean; problem?: string }>
  /**
   * Drop ALL cached entries, every render in progress included (as
   * `revalidateNow` does for one key). Useful for "purge cache" admin actions
   * or deploy-completion hooks that want a clean slate.
   *
   * The default in-memory store supports this via repeated `delete`
   * calls under the hood; custom stores that omit `delete` (Redis with
   * TTL-only, etc.) throw a clear error pointing at the missing method
   * so the caller knows their store implementation can't honor the call.
   */
  revalidateAll(): Promise<void>
  /**
   * Phase 6 — drop every cached entry carrying `tag` (recorded via
   * `config.tagsForRequest` at cache-set time). The webhook-ergonomic
   * unit: "the posts collection changed" → `revalidateTag('posts')`
   * drops every page that rendered posts, without enumerating paths. A page
   * whose render is in progress counts when `tagsForRequest` gives its request
   * the tag, or fails, or does not answer within `revalidateTimeoutMs`.
   * Returns the number of entries dropped, and a `problem` when the store has
   * no `delete` and so keeps them. Tries every page, then rejects when
   * the store could not delete one of them, or one an earlier purge left.
   * Throws a clear error when the configured store doesn't implement
   * `keysByTag`/`setTags`.
   */
  revalidateTag(tag: string): Promise<{ dropped: number; problem?: string }>
}

/** What {@link createISRHandler} returns: a request handler with the purges of its cache. */
export interface ISRHandler extends PagePurges {
  (req: Request): Promise<Response>
}

/** @internal Only the purges of `cache`, without the function itself. */
export const _purgesOf = ({ revalidateNow, revalidateTag, revalidateAll }: PagePurges): PagePurges => ({
  revalidateNow,
  revalidateTag,
  revalidateAll,
})

/** The functions of the app's `zero({...})`, by name (see `config-code.ts`). */
declare const __ZERO_CONFIG_CODE__: ConfigCode | undefined

/**
 * A page cache around `handler`: a `createHandler` of `@pyreon/server`, or a
 * function of your own (a widget, a feed). A server of `createServer` keeps
 * pages itself, so it is refused here: its cache takes the same options from
 * `createServer({ config: { isr } })`.
 */
export function createISRHandler(
  handler: (req: Request) => Promise<Response>,
  config: ISRConfig,
): ISRHandler {
  const keeper = pageKeeper(handler)
  if (keeper !== undefined) throw new Error(secondCacheProblem(keeper, Object.keys(config)))
  // A `createHandler` runs its middleware IN FRONT of this cache, in the
  // request's handler scope, so the per-visitor rule and the middleware
  // headers hold here exactly as in `mode: 'isr'` (#5072).
  // The response hooks are claimed outside it, so they run on a HIT too.
  const { front, unhandled } = zeroServerParts(handler) ?? {}
  if (typeof __ZERO_CONFIG_CODE__ !== 'undefined') {
    // A cache around anything else (a widget, a feed) may well do without the rules of the app's pages.
    const goesOn = front === undefined ? { warn: consoleWarn, more: ISR_HANDLER_ONLY } : undefined
    checkCacheOptions(__ZERO_CONFIG_CODE__, config, 'createISRHandler', goesOn)
  }
  const cache = _createISRHandler(handler, config, front)
  const purges = _purgesOf(cache)
  const serve = front === undefined ? cache : _withHandlerScope(withResponseHooks(front.wrap(cache)))
  const parts: ZeroServerParts = { purges, ...(unhandled ? { unhandled } : {}) }

  return _withServerParts(Object.assign(serve, purges), parts)
}

/**
 * @internal The one page cache, of `createServer`'s ISR modes and of
 * `createISRHandler`. `windowOf`: how long the page of a URL is fresh, when not
 * every page has the window of `config`. `front`: the middleware phase that sits
 * in FRONT of it (zero's pipeline gate, or a `createHandler`'s own). Only then is a page stored without the headers
 * its request's middleware set: the front applies each later request's own on
 * top of a cached response (#5012). Without one, nothing would put them back
 * on a cached response, so the page is stored with every header (a cached
 * page would otherwise lose its security headers).
 */
export function _createISRHandler(
  handler: (req: Request) => Promise<Response>,
  config: ISRConfig,
  front: CacheFront | undefined,
  windowOf: (url: URL) => PageWindow = () => config.revalidate ?? DEFAULT_REVALIDATE,
): ISRHandler {
  validateIsrConfig(config)
  // What this cache vouches for, per request, for zero's page cache policy
  // (`page-cache-control.ts` decides on the final response): a page it
  // served fresh or stored, for the time left of its window. Never under a
  // `cacheKey` FUNCTION: a CDN keys by URL and cannot keep apart what the
  // function keeps apart.
  // Only with `isr.sharedCache` (opt-in: a CDN answers without running the
  // gates). A never-stale entry (`false`) is shared for a FIXED window from
  // now (the app's positive `revalidate`, else NEVER_STALE_SHARED_WINDOW), so
  // the CDN bound stays `window + staleWhileRevalidate` however old it is.
  const grant = (req: Request, ttl: PageWindow, storedAt: number, headers: Record<string, string> | undefined): void => {
    if (config.sharedCache === undefined || typeof config.cacheKey === 'function') return
    const islandExpires = Number(headers?.[ISLAND_EXPIRES_HEADER] ?? 0)
    const neverStale = ttl === false
    const appWindow = typeof config.revalidate === 'number' && config.revalidate > 0 ? config.revalidate : NEVER_STALE_SHARED_WINDOW
    const window = sharedWindow({
      ttl: neverStale ? appWindow : ttl,
      age: neverStale ? 0 : (Date.now() - storedAt) / 1000,
      swr: config.sharedCache.staleWhileRevalidate ?? 0,
      ...(islandExpires > 0 ? { islandExpiresAt: islandExpires, storedAt } : {}),
    })
    if (window !== null) _grantSharedCache(req, window)
  }
  // Pluggable backing store. Default keeps the prior in-memory LRU
  // behaviour byte-identical (same `maxEntries` default, same Map +
  // delete+re-insert LRU bump) so existing callers see no behavioural
  // change.
  const store: ISRStore<CacheEntry>
    = config.store
      ?? createMemoryStore<CacheEntry>(
        config.maxEntries !== undefined ? { maxEntries: config.maxEntries } : {},
      )
  let hidesCache = false
  /** `handler` is a function that calls a server with its own page cache: pages are served, and a purge says why it cannot work. */
  const onHiddenCache = (): void => {
    if (hidesCache) return
    hidesCache = true
    // oxlint-disable-next-line no-console
    console.error(HIDDEN_CACHE_PROBLEM)
  }
  /** Middleware of the app ran inside a render: in production too, as the app loses its cache. */
  const reportHiddenMiddleware = (): void => {
    // A second cache is the bigger problem, and its text says what to do with the function too.
    if (hidesCache || hasReportedMiddleware) return
    hasReportedMiddleware = true
    // oxlint-disable-next-line no-console
    console.warn(HIDDEN_MIDDLEWARE_PROBLEM)
  }
  const refuseHiddenCache = (): void => {
    if (hidesCache) throw new Error(HIDDEN_CACHE_PROBLEM)
  }
  // Background revalidation runs in the async context of THIS call (server
  // start), never in the triggering visitor's: a revalidation started from a
  // request otherwise inherits every AsyncLocalStorage store of it (its
  // request scope, a tracing span, a foreign per-request store) (#5012).
  const runDetached = _detachedRunner()
  const behindFront = backgroundFront(front)

  /**
   * Renders in progress, in the order they started. Every render, a cold miss
   * or a background revalidation, holds a ticket for exactly as long as it
   * runs. A purge covers the renders in progress by making their tickets
   * obsolete, and an obsolete ticket leaves nothing in the store: `savePage` is
   * the only place that writes a page.
   */
  const renders = new Set<RenderTicket>()
  /**
   * Keys of old pages that are still in the store because the store failed a
   * purge. Every later purge tries them again: a page stored without its tags
   * is found by nothing else. Each failure has a symbol of its own.
   */
  const undeleted = new SizedMap<string, symbol>({ maxEntries: UNDELETED_MAX })
  /** The background revalidation in progress per key: at most one starts at a time. */
  const revalidating = new Map<string, RenderTicket>()

  const beginRender = (address: PageAddress, request: Request, hasOlderPage = false): RenderTicket => {
    const ticket: RenderTicket = {
      key: address.key,
      address,
      startedAt: Date.now(),
      request,
      current: true,
      hasOlderPage,
      write: undefined,
      end: undefined,
      landed: undefined,
    }
    renders.add(ticket)

    return ticket
  }
  const endRender = (ticket: RenderTicket): void => {
    renders.delete(ticket)
    ticket.end?.()
  }
  /** Nobody waits for this render, and it may never settle: its page is not stored. One that is being stored is kept for a purge. */
  const abandonRender = (ticket: RenderTicket): void => {
    if (ticket.write) return
    ticket.current = false
    endRender(ticket)
  }

  /**
   * A render for the visitor whose request it has, and for nobody else. Past
   * `revalidateTimeoutMs` after they left it counts as over: a page that hangs
   * would keep their request for good.
   */
  async function renderForVisitor(
    req: Request,
    address: PageAddress,
    render: (ticket: RenderTicket) => Promise<Response>,
  ): Promise<Response> {
    const ticket = beginRender(address, req)
    let timer: ReturnType<typeof setTimeout> | undefined
    const onLeft = (): void => {
      timer = setTimeout(abandonRender, REVALIDATE_TIMEOUT_MS, ticket)
    }
    if (req.signal?.aborted) onLeft()
    else req.signal?.addEventListener('abort', onLeft, { once: true })
    try {
      return await render(ticket)
    } finally {
      clearTimeout(timer)
      req.signal?.removeEventListener('abort', onLeft)
      endRender(ticket)
    }
  }

  /**
   * Make the renders in progress (of `keys`, or all) obsolete, and stop new
   * requests from waiting for them. Synchronous, so nothing can start between
   * the two. Returns the renders that already started to write the store.
   */
  const overtakeRenders = (keys?: ReadonlySet<string>): RenderTicket[] => {
    const writing: RenderTicket[] = []
    for (const ticket of renders) {
      if (keys !== undefined && !keys.has(ticket.key)) continue
      ticket.current = false
      if (ticket.write) writing.push(ticket)
    }
    for (const key of keys ?? [...inflight.keys(), ...revalidating.keys()]) {
      inflight.delete(key)
      revalidating.delete(key)
    }

    return writing
  }

  /**
   * Store a rendered page, unless its ticket is obsolete. `true` when the page
   * is in the store: a purge can arrive during any of these steps. Never
   * rejects: a store that fails costs the cache entry, not the visitor's page.
   */
  async function savePage(ticket: RenderTicket, page: CacheEntry): Promise<boolean> {
    if (!ticket.current || !hasRoom(ticket.address)) return false
    // A render that started earlier and finishes later (it outlived its
    // timeout) has older data: it must not replace this page. One that is
    // already writing is left alone, or overlapping renders of one page would
    // keep taking each other's result out of a slow store.
    overtakeEarlier(renders, ticket, false)
    ticket.write = writePage(ticket, page)
    try {
      await ticket.write
    } catch (err) {
      // oxlint-disable-next-line no-console
      console.error(`[Pyreon ISR] The store failed while saving ${ticket.key}; the page is not cached:`, err)

      return false
    }

    return ticket.current
  }

  async function writePage(ticket: RenderTicket, page: CacheEntry): Promise<void> {
    const { key, address, startedAt } = ticket
    try {
      // Counted before, so that it takes the place of another page, and after:
      // other pages may have taken its place while the store was writing.
      countQueryPage(address)
      await replacing(key, () => store.set(key, address.own === null ? page : { ...page, startedAt }))
      await recordTags(ticket)
    } finally {
      countQueryPage(address)
      // Purged while the store was writing: take the page out again. The key
      // may hold the page of a later render by now. Deleting that one costs a
      // render and never brings older data back.
      if (!ticket.current) await deletePage(key)
    }
  }

  /** Run `operation`, after which the store does not have the old page of `key`, and forget the key. */
  async function replacing(key: string, operation: () => Promise<void> | void): Promise<void> {
    const failure = undeleted.get(key)
    await operation()
    // A delete that failed in the meantime may be about a page that landed later.
    if (undeleted.get(key) === failure) undeleted.delete(key)
  }

  let hasWarnedUndeleted = false
  /** Keep the key of a page the store failed to delete, for the next purge. */
  const rememberUndeleted = (key: string): void => {
    undeleted.set(key, Symbol())
    if (hasWarnedUndeleted || undeleted.size < UNDELETED_MAX) return
    hasWarnedUndeleted = true
    // oxlint-disable-next-line no-console
    console.error(
      `[Pyreon ISR] The store failed to delete ${UNDELETED_MAX} pages, the most this handler remembers to try again. `
        + 'From now on it forgets the oldest ones, and only `revalidateNow(page)` and `revalidateAll()` remove those. '
        + 'Check why `delete` of the ISR store fails.',
    )
  }

  /** Take the page of `key` out of the store with `operation`, and remember the key when the store fails. */
  async function deletePage(
    key: string,
    operation: () => Promise<void> | void = () => store.delete?.(key),
  ): Promise<void> {
    try {
      await replacing(key, operation)
    } catch (err) {
      rememberUndeleted(key)
      throw err
    }
  }

  /**
   * The page of `ticket` is gone, or cannot be stored any more: the stored one
   * goes (a store without `delete` keeps it), and no render that started
   * earlier puts it back, also none whose page is being written. (One of
   * another server on the same store can, for one window.) Nothing remembers
   * the key: a page that comes back is stored again.
   */
  async function dropPage(ticket: RenderTicket): Promise<void> {
    if (!ticket.current) return
    overtakeEarlier(renders, ticket, true)
    if (ticket.hasOlderPage) await deletePage(ticket.key)
  }

  /** The result of `work`, or `undefined` when it fails or takes longer than `revalidateTimeoutMs`. */
  async function bounded<T>(work: Promise<T>): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        work,
        new Promise<undefined>((resolve) => {
          timer = setTimeout(() => resolve(undefined), REVALIDATE_TIMEOUT_MS)
        }),
      ])
    } catch {
      return undefined
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * Wait until the store writes a purge overtook are over, all together. Each
   * is waited for once: one write a store never answers holds back the purges
   * that overtake it for at most `revalidateTimeoutMs`, not each of them.
   */
  const writesOver = (writing: RenderTicket[]): Promise<unknown> =>
    Promise.all(writing.map((ticket) => (ticket.landed ??= bounded(ticket.write as Promise<void>))))

  interface Purged {
    /** Keys of the pages that were in the store and are not any more. */
    dropped: ReadonlySet<string>
    /** Keys of the pages that stay, because the store has no `delete`. */
    kept: ReadonlySet<string>
    /** The store's error per key whose page it could not delete. */
    failed: ReadonlyMap<string, unknown>
  }

  /**
   * Purge `keys`, the renders of them in progress, and what an earlier purge
   * could not delete. Tries every key, whichever of them fail, and never
   * rejects: the caller knows which failures concern it.
   */
  async function purge(keys: ReadonlySet<string>): Promise<Purged> {
    const all = new Set([...keys, ...undeleted.keys()])
    // Before touching the store: a render that is still running then finds its
    // ticket obsolete whenever it finishes, and a request arriving from here on
    // starts its own render.
    const writing = overtakeRenders(all)
    const found = new Set<string>()
    const failed = new Map<string, unknown>()
    const attempt = async (key: string, operation?: () => Promise<void>): Promise<void> => {
      try {
        await deletePage(key, operation)
        failed.delete(key)
      } catch (err) {
        failed.set(key, err)
      }
    }
    await forEachKey(all, (key) =>
      attempt(key, async () => {
        // The store's `delete` does not say whether anything existed, so ask
        // first. A store without `delete` drops nothing: the entry stays until
        // a revalidation replaces it or the store evicts it.
        if ((await store.get(key)) === undefined) return
        found.add(key)
        await store.delete?.(key)
      }),
    )
    if (writing.length > 0) {
      // Such a write may have landed after the delete. It takes its own page
      // out, but only this delete can tell the caller that the store failed.
      await writesOver(writing)
      await forEachKey(new Set(writing.map((ticket) => ticket.key)), (key) => attempt(key))
    }

    const gone = new Set([...found].filter((key) => !failed.has(key)))

    return store.delete ? { dropped: gone, kept: new Set(), failed } : { dropped: new Set(), kept: gone, failed }
  }

  /** Empty the store; what earlier purges could not delete is gone with the rest. */
  async function clearStore(clear: NonNullable<ISRStore['clear']>): Promise<void> {
    const failures = [...undeleted]
    await clear.call(store)
    for (const [key, failure] of failures) if (undeleted.get(key) === failure) undeleted.delete(key)
  }

  // Bounded background-revalidation timeout. Without it, a handler that
  // hangs forever leaves its key permanently in `revalidating` (the
  // `finally` that clears it never runs), so EVERY later request for
  // that key short-circuits the `revalidating.has(key)` guard and the
  // entry stays stale for the rest of the process lifetime — it can
  // never recover. 30s default matches the Suspense streaming timeout;
  // overridable via ISRConfig.revalidateTimeoutMs.
  const REVALIDATE_TIMEOUT_MS = Math.max(1, config.revalidateTimeoutMs ?? 30_000)

  // PR-S4: extended cacheability check — was previously
  // `2xx + no Set-Cookie` only. The old check missed RFC 7234 directives
  // that explicitly signal a response is not safe to cache, AND missed
  // headers that prove per-user content (Authorization, Vary: Cookie
  // without an explicit cacheKey). Caching ANY of these and replaying
  // them to other users via a default `cacheKey: url.pathname` leaks
  // private data across user sessions.
  //
  // PR-S6 (fail-safe default): the PR-S4 disqualifiers all keyed on
  // RESPONSE signals — but a loader that READS the request's Cookie /
  // Authorization and renders per-user HTML can return a plain
  // `200 text/html` with no Set-Cookie and no Vary. PR-S4 judged that
  // cacheable and stored it under the URL alone → one user's personalized
  // page served to the next visitor. The confidentiality hazard is the
  // REQUEST arriving with credentials, not any response header. So under
  // the default key we now ALSO refuse when the request carried
  // credentials, UNLESS the response explicitly opts in with
  // `Cache-Control: public`. A truly-public page either carries no
  // request credentials, sets `Cache-Control: public`, or supplies a
  // `cacheKey` — all three keep caching. This mirrors the shared-HTTP-
  // cache rule that a credentialed request is private absent an explicit
  // public marker (RFC 7234 §3.5).
  //
  // Disqualifiers (any one trips → not cacheable):
  //   1. Non-2xx status (transient errors / redirects)
  //   2. Set-Cookie present (per-user session state)
  //   3. Cache-Control: private | no-store | no-cache (RFC 7234)
  //   4. Authorization response header (auth-gated content)
  // Under the DEFAULT/`'path-only'` key (no custom cacheKey), additionally:
  //   5. Vary: Cookie | Authorization | * (response varies per-user)
  //   6. Request arrived WITH Cookie/Authorization AND response is not
  //      `Cache-Control: public` (per-user render under a shared key)
  //
  // `hasCacheKey` is set at handler-init time (config.cacheKey is a
  // FUNCTION). When the user supplied a cacheKey function they've taken
  // ownership of keying, so the request-credential + Vary refusals are
  // skipped. That never stores a per-visitor render: a render that read
  // the visitor is marked and dropped before `isCacheable` runs (#5132). The `'path-only'` shorthand is NOT a custom
  // key (it varies by nothing user-specific), so it stays subject to
  // both refusals exactly like the default.
  const hasCacheKey = typeof config.cacheKey === 'function'
  let hasWarnedCredentials = false

  function isCacheable(res: Response, req: Request): boolean {
    if (res.status < 200 || res.status >= 300) return false
    if (res.headers.has('set-cookie') || isEncoded(res)) return false
    // ISR caches PAGE renders. An API route, the data endpoint or a fragment
    // answering a GET is not one — and caching it replayed JSON to every
    // visitor (and, before the content type was preserved, as text/html,
    // which turned an echoing JSON API into stored XSS).
    const ct = res.headers.get('content-type')?.toLowerCase() ?? ''
    if (!ct.startsWith('text/html')) return false
    // A CSP nonce must be unique per response. Caching the page would replay
    // one nonce to every visitor, and anyone who can read it can use it.
    // Enforcing or report-only: a per-response nonce in a shared page is wrong either way.
    if (hasCspNonce(res.headers)) return false

    // Cache-Control directives — case-insensitive directive matching.
    // The Vary spec uses comma-separated tokens; same for Cache-Control.
    const cc = res.headers.get('cache-control')?.toLowerCase() ?? ''
    if (cc.includes('private') || cc.includes('no-store') || cc.includes('no-cache')) {
      return false
    }

    // Authorization response header — present only when an auth challenge
    // OR auth-bearing token is being communicated. Either way, per-user.
    if (res.headers.has('authorization')) return false

    if (!hasCacheKey) {
      // Explicit public opt-in — a whole-token `public` directive in
      // Cache-Control set by the PAGE (its render), the developer's
      // affirmation that this content is the same for everyone; it lifts the
      // request-credential refusal below (and only that — Set-Cookie /
      // private / no-store above already returned). A `public` that a
      // MIDDLEWARE set (the front recorded its name) never does: a generic
      // middleware does not know what the page rendered from the visitor's
      // cookie, and honouring it stored Alice's page for everyone.
      const setByMiddleware = front?.middlewareHeaders(req)?.has('cache-control') === true
      const isExplicitlyPublic =
        !setByMiddleware &&
        cc
          .split(',')
          .map((t) => t.trim())
          .includes('public')

      // Vary: Cookie / Vary: Authorization → response varies per-user.
      // A `cacheKey` function takes ownership of keying; otherwise sharing
      // across users via the URL-only key is a leak.
      const vary = res.headers.get('vary')?.toLowerCase() ?? ''
      // Match whole tokens to avoid false-positives on field names like
      // `Vary: Accept-Cookie-Format` (hypothetical but defensive).
      const varyTokens = vary.split(',').map((t) => t.trim())
      if (varyTokens.includes('cookie') || varyTokens.includes('authorization') || varyTokens.includes('*')) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            '[Pyreon ISR] Response has `Vary: Cookie` (or Authorization / *) ' +
              'but no `cacheKey` is configured — refusing to cache to prevent ' +
              'cross-user data leak. A page that varies by visitor is not cached ' +
              'under any key (serve it with mode: "ssr"); drop the Vary header if the ' +
              'page is the same for everyone.',
          )
        }

        return false
      }

      // Any other varying request header (Origin, Accept-Language, …) is not
      // part of the key either, so one requester's variant — a CORS
      // `Access-Control-Allow-Origin`, a language — would be replayed to all.
      // Accept-Encoding is the harmless exception: the handler's body is
      // uncompressed, and compression happens downstream per request.
      if (varyTokens.some((t) => t !== '' && t !== 'accept-encoding')) return false

      // PR-S6 fail-safe: the request itself carried credentials and the
      // developer did not mark the response public. This is exactly the
      // shape that leaks Alice's rendered-under-her-cookie HTML to an
      // anonymous visitor via the URL-only key, and it's invisible to the
      // response-header checks above (a plain 200 text/html). Refuse.
      const reqHasCredentials = req.headers.has('cookie') || req.headers.has('authorization')
      if (reqHasCredentials && !isExplicitlyPublic) {
        // In PRODUCTION too, once per handler: a real request was refused, a
        // live misconfiguration the operator must see.
        if (!hasWarnedCredentials) {
          hasWarnedCredentials = true
          // oxlint-disable-next-line no-console
          console.warn(
            '[Pyreon ISR] A request arrived with a Cookie/Authorization header and no '
            + '`cacheKey` function is configured — refusing to cache it. The URL-only default '
            + 'key would otherwise serve this per-user render to other visitors '
            + '(a cross-user data leak); such visitors get a fresh render (anonymous ones '
            + 'still share the cached page). A page whose render reads the visitor is never '
            + 'cached under any key; if the page is the same for every visitor, a `cacheKey` '
            + 'function lifts this refusal. A `Cache-Control: public` set by middleware does '
            + 'not lift this. See https://docs.pyreon.com/zero#isr-handler-runtime.',
          )
        }

        return false
      }
    }

    return true
  }
  // Which page an address gets, and what of the address that page is rendered
  // from (`page-address.ts`). The key never covers the visitor: a render that
  // reads the visitor through a first-party channel (a loader's `ctx.request`,
  // `currentRequest()`, `useCookie`, `ctx.locals`) is marked per-visitor and
  // never stored, under ANY key (#5132); a credentialed request is refused
  // under the default key as a backstop. Gate in route middleware instead.
  // `'path-only'` deliberately does NOT count as a custom key for the
  // auth-safety checks above: it varies by NOTHING user-specific.
  const addressOf = pageAddress(config.cacheKey, front?.pages)
  const ownKeysHaveSeveralPages = hasCacheKey && hasSearch(front?.pages?.routes ?? [])

  /**
   * The stored page of `address`. One of several under an own key counts only
   * when its render began after the last purge of that key: that purge may have
   * run on a server that did not know this page or its render.
   */
  async function storedPage({ key, own }: PageAddress): Promise<CacheEntry | undefined> {
    const entry = await store.get(key)
    if (!entry || own === null) return entry
    const purged = await store.get(pagesUnder(own))

    return purged && purged.timestamp >= (entry.startedAt ?? entry.timestamp) ? undefined : entry
  }

  // An address with a query can be invented, so the pages of such addresses
  // take at most a fifth of `maxEntries`, the least used out first: they never
  // push the other pages out. Every page with a query that this process writes
  // or serves is counted. One that another process, or an earlier run, left in
  // a shared store is counted once it is served: only a lifetime in the store
  // itself removes the others.
  const maxQueryPages = Math.max(1, Math.floor((config.maxEntries ?? 1000) / 5))
  const queryPages = new SizedMap<string, true>({ maxEntries: maxQueryPages, lru: true })
  /** The page of an address is being written, or was served from the store. */
  const countQueryPage = ({ key, query }: PageAddress): void => {
    if (query === '') return
    const oldest = queryPages.size >= maxQueryPages && !queryPages.has(key) ? queryPages.keys().next().value : undefined
    queryPages.set(key, true)
    // A store that fails to delete it: the next purge tries again (`undeleted`).
    if (oldest !== undefined) deletePage(oldest).catch(() => {})
  }
  /** Not without a `delete` in the store once the pages with a query are at their limit: nothing could take one out. */
  const hasRoom = ({ key, query }: PageAddress): boolean =>
    query === '' || store.delete !== undefined || queryPages.has(key) || queryPages.size < maxQueryPages

  // One-time dev warning when the default cacheKey is in effect. Mirrors
  // the M2.4 adapter env-var warning pattern: warn ONCE per handler
  // instance so a busy production CMS doesn't spam logs. The warning
  // fires regardless of whether the handler ever sees an auth-bearing
  // request — the goal is to teach the trade-offs at developer time,
  // not at runtime.
  // Bare inline `process.env.NODE_ENV` gate — folds to dead code under
  // every modern bundler's define replacement, so the warning string +
  // WeakSet membership check tree-shake to zero bytes in production.
  // Every dev gate in this file is now this bare inline shape (the local
  // `__DEV__` const alias it replaced is the documented anti-pattern).
  // See .agents/rules/anti-patterns.md → "Local `__DEV__` const alias".
  if (
    process.env.NODE_ENV !== 'production'
    && config.cacheKey === undefined
  ) {
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon ISR] No `cacheKey` configured — using default '
      + '`url.pathname + url.search`. Two caveats:\n'
      + '  1. AUTH-UNSAFE to cache per user: a page whose render reads the visitor '
      + '(a loader reading ctx.request, currentRequest(), useCookie, ctx.locals) is never '
      + 'stored under any key, and a credentialed request is not cached. Gate on the '
      + 'visitor in route middleware so the page itself stays the same for everyone.\n'
      + '  2. HIGH-CARDINALITY query params (utm_*, fbclid) cause cache '
      + 'explosion. Declare what a page reads (`export const search` in its route file): the other '
      + "parameters then make no page of their own. Or use `cacheKey: 'path-only'` "
      + 'if your routes ignore query strings.\n'
      + 'See https://docs.pyreon.com/zero#isr-handler-runtime for details.',
    )
  }

  /**
   * Phase 6 — run a tagging step (the user's `tagsForRequest`, the store's
   * `setTags`). A failure is swallowed with a dev warning — tagging must never
   * take down caching.
   */
  async function tagging<T>(step: () => T | Promise<T>): Promise<T | undefined> {
    try {
      return await step()
    } catch (err) {
      if (process.env.NODE_ENV !== 'production') {
        // oxlint-disable-next-line no-console
        console.warn('[Pyreon] isr.tagsForRequest threw — entry cached untagged:', err)
      }

      return undefined
    }
  }

  /** Record the stored page's tags (both the miss path and revalidations). */
  async function recordTags(ticket: RenderTicket): Promise<void> {
    if (!config.tagsForRequest || !store.setTags) return
    const tags = await tagging(() => config.tagsForRequest?.(ticket.request))
    if (!Array.isArray(tags) || tags.length === 0 || !ticket.current) return
    await tagging(() => store.setTags?.(ticket.key, tags))
  }

  /**
   * The URL a page is rendered from. Behind a `front` it is the one that was
   * asked for: middleware sees it, and the stored query goes beside the request
   * (`_renderForStore`). A handler without a `front` may be a function that
   * copies the request, and a copy loses that: here the URL has the query.
   */
  const renderedUrl = (href: string, { shared, query }: PageAddress): string => {
    if (!shared || front !== undefined) return href
    const url = new URL(href)
    url.search = query

    return url.href
  }

  /** The headers of a request this cache makes: a page is stored as text, so nobody is asked to compress it. */
  const headersForStore = (from: Headers): Headers => {
    const headers = new Headers(from)
    headers.delete('accept-encoding')

    return headers
  }

  /** May the handler compress what it answers to `req`? Behind a `front` the compression runs after this cache. */
  const mayCompress = (req: Request): boolean => front === undefined && req.headers.has('accept-encoding')

  /** The request that renders the page of `address` for the store, made from a visitor's. */
  const requestForStore = (req: Request, address: PageAddress): Request => {
    const href = renderedUrl(req.url, address)
    const same = href === req.url && !mayCompress(req)
    const forStore = same ? req : new Request(href, { headers: headersForStore(req.headers), signal: req.signal })
    if (!same) _carryPlatformProperties(forStore, req)
    if (address.shared) _renderForStore(forStore, address.query)

    return forStore
  }

  // `address` is the ORIGINAL request's: what varied the entry (a `cacheKey`
  // that reads a header, the query) varies its new render the same way.
  async function revalidate(url: URL, originalReq: Request, address: PageAddress) {
    const { key } = address
    if (revalidating.has(key)) return
    const ticket = beginRender(address, originalReq, true)
    revalidating.set(key, ticket)

    // Hold the timer id outside try/Promise.race so the finally block
    // can `clearTimeout` it on the SUCCESS path. Pre-fix the rejection
    // setTimeout was left pending until REVALIDATE_TIMEOUT_MS (default
    // 30s) every time `handler(req)` won the race — i.e. every
    // successful revalidation. Under sustained traffic this accumulates
    // hundreds of pending timer closures + rejection callbacks before
    // they self-clear.
    let timeoutId: ReturnType<typeof setTimeout> | undefined
    // PR-S5: per-revalidation AbortController. The timeout now ABORTS the
    // inner handler instead of just rejecting the Promise.race — without
    // this, a hung handler kept running after the race rejected, holding
    // request resources + memory indefinitely.
    const controller = new AbortController()
    try {
      // Default: forward the original request shape (headers + method)
      // so the re-render sees the same auth context as the user's read.
      // Opt-in `revalidateRequest` hook lets auth-gated callers scope
      // the revalidation explicitly — e.g. return `null` to remove an
      // authenticated entry (the next live request renders a new one), or
      // return an anonymous Request for non-personalized entries.
      let req: Request
      if (typeof config.revalidateRequest === 'function') {
        const custom = config.revalidateRequest(originalReq)
        if (custom === null) {
          // PR-S5: when the user opts to skip revalidation for this
          // entry, DELETE the stale entry so the next live request hits
          // a fresh MISS rather than serving stale content forever.
          // Pre-fix the entry stayed stale indefinitely — every subsequent
          // request triggered revalidate → null → bail → stale served
          // again, an infinite-stale loop.
          await store.delete?.(key)
          return
        }
        // PR-S5: re-construct with the abort signal — the user's custom
        // Request doesn't carry our controller's signal otherwise.
        req = new Request(renderedUrl(custom.url, address), {
          method: custom.method,
          headers: headersForStore(custom.headers),
          body: custom.body,
          signal: controller.signal,
        })
      } else {
        req = new Request(renderedUrl(url.href, address), {
          method: 'GET',
          headers: headersForStore(originalReq.headers),
          signal: controller.signal,
        })
        // What the runtime attached (the socket address, Cloudflare's `cf`): the re-render runs the app and
        // route middleware again (`behindFront`), and an IP allow-list or a
        // rate limiter keys on it — without it the revalidation was refused
        // (or counted against no one) and the stale entry never refreshed.
        _carryPlatformProperties(req, originalReq)
      }
      if (address.shared) _renderForStore(req, address.query)
      // A request the server builds for itself: its response goes to the
      // cache, never to a client, so no handler runs its response hooks (a
      // compressing hook would cache an encoded body).
      claimResponseHooks(req)
      // Bound the revalidation, its response body included, so a hung render
      // can't pin `key` in `revalidating` forever. PR-S5: abort the inner
      // handler via the AbortController so its loaders / DB queries actually
      // stop. A render that finishes after the timeout is not stored.
      const page = await Promise.race([
        behindFront(req, () => rerender(req, originalReq, ticket)),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => {
            controller.abort()
            reject(new Error('[Pyreon ISR] revalidation timeout'))
          }, REVALIDATE_TIMEOUT_MS)
        }),
      ])
      // The page is gone, or cannot be stored any more (a guard was added): no
      // render can replace the entry, so it goes, instead of being served stale
      // forever.
      if (page === 'never') await dropPage(ticket)
      else if (page !== null) await savePage(ticket, { ...page, timestamp: Date.now() })
    } catch (err) {
      // An operator must be able to see a page that can no longer be
      // re-rendered: it keeps serving stale content indefinitely otherwise.
      // oxlint-disable-next-line no-console
      console.error(`[Pyreon ISR] Revalidation of ${key} failed; serving the stale entry:`, err)
      // Revalidation failed / timed out — stale cache entry remains valid,
      // UNLESS the user opted into expire-on-timeout: then a TIMED-OUT
      // entry is dropped so the next request is a fresh miss instead of
      // serving stale forever (see ISRConfig.expireOnTimeout trade-off).
      // After a purge the entry, if any, is a later render's: not ours to drop.
      if (
        config.expireOnTimeout === true
        && ticket.current
        && err instanceof Error
        && err.message.includes('revalidation timeout')
      ) {
        try {
          await store.delete?.(key)
        } catch {
          /* best-effort — a failing delete keeps the stale entry */
        }
      }
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId)
        // Leak-class I diagnostic — emit one per cleared timer. Healthy
        // count = revalidation-attempts (every attempt should clear its
        // timer in finally). A LOWER count than revalidations means
        // clearTimeout failed to fire — the orphan-timer leak is back.
        if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('isr.revalidate.timerClear')
      }
      endRender(ticket)
      // By identity: after a purge a newer revalidation may hold the key.
      if (revalidating.get(key) === ticket) revalidating.delete(key)
    }
  }

  /**
   * The page a background render of `req` gives the cache. `null` keeps the
   * current entry; `'never'` removes it: the page is gone, or no render can
   * replace it.
   */
  async function rerender(req: Request, originalReq: Request, ticket: RenderTicket): Promise<NewPage> {
    // Its own handler scope (the inner handler joins it), so the render's
    // per-visitor mark is read here: a marked render is never stored,
    // whatever its headers or `responseFilter` say (#5012).
    const { response, unstorable, unstorableNow, neverNow, isGone, perVisitorNow } = await renderInScope(req, ticket, req.signal)
    if (neverNow() || isGone()) {
      // Nobody reads it: its render ends here.
      response.body?.cancel().catch(() => {})

      // A busy answer (429, 503, a redirect) that no handler gave says nothing about the page.
      return isGone() || perVisitorNow() || response.ok ? 'never' : null
    }
    // Never overwrite a good stale entry with a bad re-render
    // (5xx) or poison it with a Set-Cookie response.
    // PR-S4: also disqualify per RFC 7234 cache directives + apply
    // responseFilter as the final-say override. Filter runs BEFORE
    // body consumption so the user can re-construct a Response.
    const res = unstorable ? null : filtered(response)
    if (res === null || !isCacheable(res, originalReq)) return null
    const html = await res.text()

    // Marked while its body streamed: never stored either.
    if (neverNow()) return 'never'

    return unstorableNow() ? null : { html, headers: storedHeaders(res, req, front) }
  }

  /** The answer with a stored page; one older than its window is rendered again in the background. */
  function answerStored(req: Request, url: URL, address: PageAddress, entry: CacheEntry, ttl: PageWindow): Response {
    countQueryPage(address)
    const age = Date.now() - entry.timestamp
    const isStale = ttl !== false && age > ttl * 1000
    if (isStale) runDetached(() => revalidate(url, req, address))
    else grant(req, ttl, entry.timestamp, entry.headers)

    return new Response(entry.html, {
      status: 200,
      headers: {
        // The STORED content type wins; the default only covers entries a
        // custom store saved without one.
        'content-type': 'text/html; charset=utf-8',
        ...entry.headers,
        'x-isr-cache': isStale ? 'STALE' : 'HIT',
        'x-isr-age': String(Math.round(age / 1000)),
      },
    })
  }

  const fetch = async (req: Request): Promise<Response> => {
    // Only cache GET requests
    if (req.method !== 'GET') {
      return handler(req)
    }

    // Never served from the cache, never stored, never shared with coalesced
    // requests:
    // - Preview / draft mode: a visitor holding the preview cookie must see a
    //   FRESH render. Decided on cookie PRESENCE (verification is
    //   previewMiddleware's job): a forged cookie buys nothing an attacker could
    //   not already get by varying the query string under the default key.
    // - A per-visitor request: its middleware put visitor data in `ctx.locals`,
    //   which the page receives (#5012). Decided from the request's mark, never
    //   from a header.
    if (readCookie(req, PREVIEW_COOKIE) !== null || _requestPerVisitor()) return passedOn(await handler(req))

    const url = new URL(req.url)
    const found = addressOf(req, url)
    const known = found instanceof Promise ? await found : found
    const address = known && hasRoom(known) ? known : null
    // The store's `get` is responsible for any LRU bookkeeping — the
    // default in-memory store does delete + re-insert so hot paths
    // survive eviction. External stores (Redis/KV) rely on their own
    // TTL/eviction policy and typically just read directly.
    const entry = address ? await storedPage(address) : undefined

    const ttl = windowOf(url)
    // `revalidate = 0` (a route's export or the app's `isr.revalidate`), a
    // guarded page, or an address that has no stored page: never cached,
    // rendered every request.
    if (ttl === 0 || !address) return passedOn(await handler(req))

    // From here on, this cache answers for the page.
    reportPageCache(url.pathname)
    // An entry whose server-island signatures are past half their lifetime
    // is re-rendered instead of served: its visitors' fragment requests would
    // otherwise be refused once the signatures expire (an ISR entry can be
    // served stale for as long as nobody revalidates it).
    if (entry && !islandSignaturesExpiring(entry.headers, entry.timestamp)) return answerStored(req, url, address, entry, ttl)

    // Cache miss — render. Only cache (and only normalize to a 200
    // text/html response) when the render is actually cacheable; a
    // transient error / redirect / Set-Cookie response is passed
    // through verbatim with its ORIGINAL status + headers and is NOT
    // stored, so it can't be replayed as a 200 to later visitors.
    const together = coalescable(req)
    // A visitor whose page is not shared gets it at their own query, and compressed when they asked for that.
    if (!together && ((address.shared && address.query !== url.search) || mayCompress(req))) return renderOwn(req, url, address)

    return together ? renderTogether(req, url, address, ttl) : renderMiss(req, url, address)
  }

  /**
   * Concurrent cold misses for one key render ONCE (a deploy, a purge, a
   * `revalidateAll` otherwise sends every waiting request to the origin at
   * the same time). Followers reuse the leader's result only when it was
   * cacheable — a shared result is by construction the same for everyone —
   * and only when the request carries no credentials under the default
   * key, the same rule that decides whether a render may be shared at all.
   */
  async function renderTogether(req: Request, url: URL, address: PageAddress, ttl: PageWindow): Promise<Response> {
    const { key } = address
    const pending = inflight.get(key)
    if (pending) {
      const shared = await pending
      if (shared !== null && shared !== 'left') {
        // Shared only when the leader's render was actually stored (an
        // invalidation landing mid-render skips the store).
        if (shared.stored) grant(req, ttl, shared.storedAt, shared.headers)
        return new Response(shared.html, {
          status: 200,
          headers: { ...shared.headers, 'x-isr-cache': 'MISS' },
        })
      }
      if (req.signal?.aborted) return answerNobody()

      // The leader's render ended with its visitor: one of those who waited renders the page for the others.
      // Any other that was not shareable: render our own.
      return shared === 'left' ? fetch(req) : renderMiss(req, url, address)
    }

    return leadRender(req, url, address)
  }

  /** Render the page of `key` for this visitor and for all who ask for it until it is there. */
  async function leadRender(req: Request, url: URL, address: PageAddress): Promise<Response> {
    const { key } = address
    let settle!: (v: MissSnapshot | 'left' | null) => void
    const promise = new Promise<MissSnapshot | 'left' | null>((r) => {
      settle = r
    })
    inflight.set(key, promise)
    // Followers wait at most `revalidateTimeoutMs`, like a background
    // revalidation. Past it the key is released: waiting followers get
    // `null` and render for themselves, and new requests stop joining a
    // render that may never settle (they used to wait on it forever). The
    // leader's own request keeps awaiting its render, as uncached SSR would.
    const release = (): void => {
      if (inflight.get(key) === promise) inflight.delete(key)
    }
    // The render is for all who ask for the page, so it goes on when its
    // visitor leaves. Past the limit nobody else waits for it: then it ends
    // when its visitor is gone, or a page that hangs would be held for good.
    const ending = new AbortController()
    const lead: LeadRender = { ticket: beginRender(address, req), signal: ending.signal, shared: null, isCut: true }
    let isOverdue = false
    const endUnwanted = (): void => {
      if (!isOverdue || !req.signal?.aborted) return
      ending.abort()
      abandonRender(lead.ticket)
    }
    const timer = setTimeout(() => {
      isOverdue = true
      release()
      settle(null)
      endUnwanted()
    }, REVALIDATE_TIMEOUT_MS)
    req.signal?.addEventListener('abort', endUnwanted, { once: true })
    try {
      return await renderMissWith(requestForStore(req, address), url, lead.ticket, lead)
    } finally {
      endRender(lead.ticket)
      // Cleared on BOTH settle paths (leak classes F and I): a thrown
      // render must not strand followers or pin the key, and the timer
      // never outlives the render. `release` checks identity, so a render
      // settling after its timeout never evicts a NEWER leader.
      clearTimeout(timer)
      req.signal?.removeEventListener('abort', endUnwanted)
      release()
      settle(lead.shared ?? (lead.isCut && req.signal?.aborted ? 'left' : null))
    }
  }

  /** Whether `req` may share a render with others. */
  const coalescable = ({ headers }: Request): boolean => hasCacheKey || !(headers.has('cookie') || headers.has('authorization'))

  type MissSnapshot = { html: string; headers: Record<string, string>; storedAt: number; stored: boolean }
  const inflight = new Map<string, Promise<MissSnapshot | 'left' | null>>()

  /** A render for all who ask for the page, not only for the visitor whose request it has. */
  interface LeadRender {
    readonly ticket: RenderTicket
    /** Ends the render, in place of the signal of that request. */
    readonly signal: AbortSignal
    /** The page, for those who wait. */
    shared: MissSnapshot | null
    /** It failed, or its page is not whole. */
    isCut: boolean
  }

  /**
   * The page of a visitor with credentials, rendered from the request they
   * sent. It is not the page of the key, so it is not stored; when the page says
   * that it is the same for everyone (`public`), the store gets its own render.
   */
  const renderOwn = (req: Request, url: URL, address: PageAddress): Promise<Response> =>
    renderForVisitor(req, address, async (ticket) => {
      const { response, unstorable } = await renderInScope(req, ticket, undefined)
      if (!unstorable && isCacheable(response, req)) runDetached(() => revalidate(url, req, address))

      return passedOn(response)
    })

  /** The page of `address` for one visitor, stored when it is the same for everyone. */
  const renderMiss = (req: Request, url: URL, address: PageAddress): Promise<Response> =>
    renderForVisitor(req, address, (ticket) => renderMissWith(requestForStore(req, address), url, ticket, undefined))

  interface Rendered {
    response: Response
    unstorable: boolean
    unstorableNow: () => boolean
    /** No render of this page can be stored: it is per visitor, or behind middleware the cache cannot run, or compressed, or nobody can say. */
    neverNow: () => boolean
    /** The answer says that there is no such page any more (`saysGone`). */
    isGone: () => boolean
    perVisitorNow: () => boolean
    /** The page is not whole: a part of it failed or was late, or its render was aborted. */
    partialNow: () => boolean
  }

  // Is there a page handler in here? Known for the handler itself, else once
  // the function around it called it. Then a page is stored only when a handler
  // answered for it. Any other function (a feed, a widget) decides itself what
  // may be stored.
  let hasHandler = front !== undefined
  let hasReported = false

  /**
   * Render `req` in its request's handler scope (joined when zero's
   * `createServer` opened it; else opened here), so the render's per-visitor
   * mark is read from the mark itself, never from a header (#5012).
   */
  async function renderInScope(req: Request, ticket: RenderTicket, signal: AbortSignal | undefined): Promise<Rendered> {
    const scope = _openHandlerScope(req)
    // A function around a page handler can queue its requests or copy them, so
    // the scope alone cannot say what the render read (`_awaitRender`).
    const awaited = _awaitRender(req, front === undefined, () => {
      hasHandler = true
    }, signal)
    ticket.end = awaited.end
    if (awaited.request !== req) _carryPlatformProperties(awaited.request, req)
    try {
      const render = (): Promise<Response> | Response => handler(awaited.request)
      const response = await scope.run(() => (front === undefined ? watchForPageCache(req.url, onHiddenCache, render) : render()))

      // Never stored: a per-visitor render (#5012), or a page that was not
      // rendered to its end, which answers 200 but is not the page (#5185).
      // `unstorableNow` reads the mark again later: a STREAMED page renders
      // while its body is read, so a component that reads the visitor's
      // request (`useCookie`, `currentRequest()`) or a boundary that fails
      // late marks it only then (#5068).
      const perVisitorNow = (): boolean => scope.perVisitor || [...awaited.marks].some((mark) => mark.perVisitor)
      // Nobody can say when no handler got the request, or one got a request
      // that is not from here: the page may be that one's.
      const unknownNow = (): boolean => awaited.calledOther || (hasHandler && awaited.marks.size === 0)
      const neverNow = (): boolean => perVisitorNow() || awaited.ranMiddleware || unknownNow() || isEncoded(response)
      const isGone = (): boolean => !neverNow() && saysGone(response, front !== undefined || awaited.marks.size > 0)
      const partialNow = (): boolean => scope.showedFallback || [...awaited.marks].some((mark) => mark.showedFallback)
      const unstorableNow = (): boolean => neverNow() || partialNow()
      if (awaited.ranMiddleware) reportHiddenMiddleware()
      else if (process.env.NODE_ENV !== 'production' && !hasReported && !perVisitorNow() && neverNow()) {
        hasReported = true
        // oxlint-disable-next-line no-console
        console.warn(`[Pyreon ISR] ${unknownNow() ? UNKNOWN : COMPRESSED}`)
      }

      return { response, unstorable: unstorableNow(), unstorableNow, neverNow, isGone, perVisitorNow, partialNow }
    } finally {
      scope.release()
    }
  }

  /** `config.responseFilter` applied (`null`: do not cache). */
  function filtered(res: Response): Response | null {
    return config.responseFilter ? (config.responseFilter(res) ?? null) : res
  }

  async function renderMissWith(
    req: Request,
    url: URL,
    ticket: RenderTicket,
    lead: LeadRender | undefined,
  ): Promise<Response> {
    const { response: rawRes, unstorable, unstorableNow, isGone, perVisitorNow, partialNow } = await renderInScope(req, ticket, lead?.signal)
    // Only a visitor whose page the others would get decides that it is gone for them.
    // A store that fails to delete does not cost the visitor their answer: the next purge tries again.
    if (coalescable(req) && isGone()) await dropPage(ticket).catch(() => {})
    const bypass = (res: Response, body: BodyInit): Response => {
      const { status, statusText } = res
      const answer = new Response(BODILESS.includes(status) ? null : body, { status, statusText, headers: withCacheStatus(res.headers, 'BYPASS') })

      // Known only now for a page that streamed: no cache behind this one keeps it either.
      const perVisitor = perVisitorNow()
      const partial = partialNow()
      if (lead) lead.isCut = partial

      return perVisitor || partial ? _privateResponse(answer, perVisitor ? 'locals' : null, partial) : answer
    }

    // PR-S4: apply responseFilter BEFORE consuming the body so the user
    // can re-construct a Response with `res.body` (otherwise the body
    // stream is locked once res.text() runs). Filter returning null →
    // skip cache entirely; non-null result becomes the response we
    // cache + serve.
    // Marked during the render (the page received visitor data): never
    // stored or shared, whatever `responseFilter` or the headers say (#5012).
    const res = unstorable ? null : filtered(rawRes)
    // Its bytes, not its text: it may be compressed.
    if (res === null) return bypass(rawRes, await rawRes.arrayBuffer())

    const html = await res.text()

    // `unstorableNow()`: a streamed page marks its request while its body
    // renders, after `unstorable` above was read.
    if (unstorableNow() || !isCacheable(res, req)) return bypass(res, html)

    // Stored (and shared with coalesced requests) WITHOUT the headers this
    // request's middleware set: those belong to this visitor, and the gate
    // applies each later request's own on top of a cached response (#5012).
    const stored = storedHeaders(res, req, front)
    const storedAt = Date.now()
    const saved = await savePage(ticket, { html, headers: stored, timestamp: storedAt })
    if (saved) grant(req, windowOf(url), storedAt, stored)
    if (lead) lead.shared = { html, headers: stored, storedAt, stored: saved }

    return new Response(html, {
      status: 200,
      headers: withCacheStatus(res.headers, 'MISS'),
    })
  }

  // Attach the imperative invalidation methods. The result is a
  // callable (still works with `Bun.serve({ fetch: handler })`) plus
  // `.revalidateNow(page)` and `.revalidateAll()` for webhook-driven
  // cache busting.
  const isrHandler = fetch as ISRHandler

  isrHandler.revalidateTag = async (tag: string) => {
    refuseHiddenCache()
    if (!store.keysByTag || !store.setTags) {
      throw new Error(
        '[Pyreon] revalidateTag requires a store with setTags/keysByTag — the shipped createMemoryStore and createFsStore implement them; your custom store does not.',
      )
    }
    // Taken before the first await: a render that starts later has the new data.
    const inProgress = [...renders]
    const stored = new Set(await store.keysByTag(tag))
    // The store learns a page's tags only once the page is stored. A request
    // whose tags cannot be read, or not in time, counts as tagged: that costs a
    // render, the opposite would keep an old page.
    const hasTag = async (request: Request): Promise<boolean> => {
      const tags = await config.tagsForRequest?.(request)

      return Array.isArray(tags) && tags.includes(tag)
    }
    const purgeInProgress = async (): Promise<Purged> => {
      const tagged = new Set<string>()
      await Promise.all(
        inProgress.map(async ({ key, request }) => {
          if (!stored.has(key) && ((await bounded(hasTag(request))) ?? true)) tagged.add(key)
        }),
      )

      return purge(tagged)
    }
    const purges = await Promise.all([purge(stored), purgeInProgress()])
    // Every page was tried. One left in the store, also one of an earlier
    // purge, may carry the tag, so the caller has to know.
    const errors = purges.flatMap(({ failed }) => [...failed.values()])
    if (errors.length > 0) throw errors[0]

    const count = new Set(purges.flatMap(({ dropped }) => [...dropped])).size

    return purges.some(({ kept }) => kept.size > 0) ? { dropped: count, problem: CANNOT_DELETE } : { dropped: count }
  }

  /** Purge `keys`, the pages a caller asked for: a failure with one of them is theirs, the log has the others. */
  async function purgeAsked(keys: ReadonlySet<string>): Promise<Purged> {
    const purged = await purge(keys)
    // A page an earlier purge left behind stays remembered when it fails again.
    const others = [...purged.failed].filter(([key]) => !keys.has(key))
    if (others.length > 0) {
      // oxlint-disable-next-line no-console
      console.error(
        `[Pyreon ISR] The store still cannot delete ${others.length} page(s) of earlier purges; the next purge tries again. First error:`,
        others[0]?.[1],
      )
    }
    for (const key of keys) if (purged.failed.has(key)) throw purged.failed.get(key)

    return purged
  }

  const answerFor = (keys: readonly string[], { dropped, kept }: Purged): { dropped: boolean; problem?: string } =>
    keys.some((key) => kept.has(key)) ? { dropped: false, problem: CANNOT_DELETE } : { dropped: keys.some((key) => dropped.has(key)) }

  /**
   * Why a purge of `own` that found nothing did nothing: it is an address, and
   * the page of that address is stored under another key. `undefined` when no
   * such page is there: `own` may be a key whose page is not stored just now.
   */
  async function notAKey(own: string): Promise<string | undefined> {
    const url = urlOfPage(own)
    if (!url || typeof config.cacheKey !== 'function') return undefined
    try {
      // Awaited, so that a promise that rejects ends here.
      const key: unknown = await config.cacheKey(new Request(url))
      if (typeof key !== 'string' || key === own) return undefined
      if (knownPagesUnder(key).length === 0 && !(await store.get(key))) return undefined

      return `No page is stored under the key ${JSON.stringify(own)}: the page of this address is stored under ${JSON.stringify(key)}. `
        + 'With a `cacheKey` function, `revalidateNow` takes a key it returns. Give that key, or tag the pages (`isr.tagsForRequest`) and call `revalidateTag`.'
    } catch {
      // The key needs more of a request than its address, or the store fails.
      return undefined
    }
  }

  /** The pages under the app's `own` key that this server used or is rendering. */
  const knownPagesUnder = (own: string): string[] =>
    [...queryPages.keys(), ...[...renders].map(({ key }) => key)].filter((key) => key.startsWith(pagesUnder(own)))

  /** Purge what the app calls `own`: a key of its `cacheKey`. */
  async function purgeOwn(own: string): Promise<{ dropped: boolean; problem?: string }> {
    const problem = ownKeyProblem(own)
    if (problem) return { dropped: false, problem }
    const answer = await purgeOwnKey(own)
    const mistake = answer.dropped || answer.problem !== undefined ? undefined : await notAKey(own)

    return mistake === undefined ? answer : { ...answer, problem: mistake }
  }

  /** Purge every page under the app's `own` key. */
  async function purgeOwnKey(own: string): Promise<{ dropped: boolean; problem?: string }> {
    if (!ownKeysHaveSeveralPages) return answerFor([own], await purgeAsked(new Set([own])))

    // This server does not know the pages that another one, or an earlier run,
    // put into the store, and a store cannot list them. So the time of the
    // purge is stored as well, and older pages do not count (`storedPage`).
    const mark = async (): Promise<void> => store.set(pagesUnder(own), { html: '', headers: {}, timestamp: Date.now() })
    const known = knownPagesUnder(own)
    const [purged, marked] = await Promise.allSettled([purgeAsked(new Set([own, ...known])), mark()])
    if (purged.status === 'rejected') throw purged.reason
    if (marked.status === 'rejected') throw marked.reason
    const { dropped, kept } = purged.value

    // The mark ends the pages with a query in a store without `delete` too.
    return known.some((key) => dropped.has(key) || kept.has(key))
      ? { ...answerFor([own], purged.value), dropped: true }
      : answerFor([own], purged.value)
  }

  isrHandler.revalidateNow = async (page: string) => {
    refuseHiddenCache()
    if (hasCacheKey) return purgeOwn(page)
    const url = urlOfPage(page)
    if (!url) return { dropped: false, problem: noAddress(page) }
    const found = await Promise.all(spellingsOf(url).map((at) => addressOf(new Request(at), at)))
    // `null`: the page of this address is never stored (its `search` refuses it).
    const keys = found.flatMap((address) => (address ? [address.key] : []))

    return answerFor(keys, await purgeAsked(new Set(keys)))
  }
  _renderProbes.set(isrHandler.revalidateNow, () => renders.size)

  isrHandler.revalidateAll = async () => {
    refuseHiddenCache()
    if (!store.clear) {
      throw new Error(
        '[Pyreon ISR] revalidateAll() called against a store that does not implement `clear()`. The default in-memory store supports this; external stores (Redis/KV/etc.) must opt in by implementing `ISRStore.clear()`.',
      )
    }
    const writing = overtakeRenders()
    await clearStore(store.clear)
    if (writing.length > 0) {
      // A write that was already on its way may have landed after the clear, in
      // a store without `delete` for good.
      await writesOver(writing)
      await clearStore(store.clear)
    }
  }

  return isrHandler
}
