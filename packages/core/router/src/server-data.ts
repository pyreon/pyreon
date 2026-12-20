/**
 * The client side of zero's single-fetch server loaders, as a VALUE the app
 * passes in: `createRouter({ serverData: serverData() })`, or on a route record
 * (zero's generated routes module puts it on every record with a server
 * loader). An app with no server loaders never imports it, so its bundle does
 * not carry the data-endpoint client, the page-answer fallback or the reload
 * belt (the `routerTabs()` pattern, #4702).
 *
 * On a client navigation to a chain with `hasServerLoader` records it fetches
 * `<base>/_pyreon/data?path=<page>` ONCE and applies the answer:
 *
 *   { data: { [matchedIndex]: value } }   → loader data
 *   { redirect: { to, status } }          → a client navigation
 *   { notFound: true }                    → the not-found state
 *   transfer: [{ k, v }] (beside data or notFound) → server state (a store
 *                                           the loaders wrote), applied when the navigation commits
 *   { document: true }                    → load the page as a document (#5084)
 *   403 / 404 without `document`          → cancelled (the server's guards refused)
 *
 * A revalidate of the route on screen reads the answer differently (#5130):
 * an answer without data that REFUSES it (403/404, a guard or middleware
 * failure, a `document` envelope, an HTML page or a redirected fetch) drops
 * the data on screen — the page reloads, else the route shows its error
 * state; a server FAILURE (the loader failed, `failed: 'loader'`; a 5xx page
 * from a proxy; the network) keeps it and rejects (`refuseShownData`).
 *
 * An answer `fetch` reached through a redirect, or one that is not JSON (a
 * proxy's login page, an SPA fallback), is never parsed as data: it too loads
 * the page as a document. `documentNavigation` is the one funnel for that, and
 * refuses what would loop or leave the origin.
 */
import { batch, isClient } from '@pyreon/reactivity'
import { setLoaderData } from './loader-data-store'
import { resolveRoute } from './match'
import { encodeQueryKeys } from './query-keys'
import { classifyRedirectTarget } from './redirect'
import { reloadOnce } from './router'
import type { ResolvedRoute, RouteRecord, RouterInstance } from './types'

/** What a navigation step tells the router to do next. */
export type ServerDataOutcome = { action: 'continue' } | { action: 'cancel' } | { action: 'redirect'; target: string }

/** @internal What the router hands the server-data client. */
export interface ServerDataHost {
  router: RouterInstance
  /** `<base>/_pyreon/data` (or `createRouter({ dataEndpoint })`). */
  endpoint: string
  base: string
  mode: 'hash' | 'history' | 'memory'
  routes: RouteRecord[]
  /** The router's trailing-slash policy applied to a path. */
  normalize: (path: string) => string
  /** A browser pathname without the router base. */
  stripBase: (pathname: string) => string
  /**
   * The path the router has COMMITTED (what this document shows). Not the
   * location: on Back/Forward the browser has already moved the URL to the
   * target while the document still shows the previous page.
   */
  shownPath: () => string
  /** Whether navigation generation `gen` is still the current one. */
  isCurrent: (gen: number) => boolean
}

/** The server-loader data client a router uses (see {@link serverData}). */
export interface ServerData {
  /** @internal */
  readonly _fetch: (host: ServerDataHost, request: ServerDataRequest) => Promise<ServerDataOutcome>
}

/** @internal One navigation's data request. */
export interface ServerDataRequest {
  /** The chain's records whose data comes from the endpoint. */
  records: RouteRecord[]
  to: ResolvedRoute
  /** The navigation generation (a newer navigation cancels this one). */
  gen: number
  ac: AbortController
  /**
   * The page as the address bar has it: path + query AS WRITTEN (repeated
   * keys, a bare flag, the spelling), without the fragment. The server
   * loader must see what a full page load of the URL gives it (#5095).
   */
  href: string
  /** The route the server's guards see as `from` (path + query as written), or `null` for START. */
  from: string | null
  /** A `revalidate()` of the route on screen (see `refuseShownData`). */
  revalidate: boolean
}

/** What the data endpoint answers. */
interface DataPayload {
  // Keyed by MATCHED-CHAIN INDEX (a layout and its index page share a path):
  // the endpoint resolves the same path to the same chain.
  data?: Record<string, unknown>
  redirect?: { to: string; status?: number }
  notFound?: boolean
  // The state the server loaders wrote (a store), as a page's transfer
  // scripts carry it (#5164).
  transfer?: unknown[]
  // Server middleware refused or answered the data request with a page.
  document?: boolean
  // Which step of the endpoint failed (a 500): `loader` after the guards
  // approved, `guard` or `preparation` before.
  failed?: string
}

const isDataAnswer = (res: Response): boolean =>
  !res.redirected && (res.headers.get('content-type') ?? '').includes('json')

/** The server's guards refused the navigation (403: a guard returned false; 404: a guard's `notFound()`). */
const isGuardDenial = (res: Response): boolean => res.status === 403 || res.status === 404

/** The JSON payload; an unparseable error response names its status. */
async function readDataPayload(res: Response): Promise<DataPayload> {
  try {
    return ((await res.json()) ?? {}) as DataPayload
  } catch (err) {
    // A guard denial needs no body: it cancels.
    if (isGuardDenial(res)) return {}
    if (!res.ok) throw httpError(res, err)
    throw err
  }
}

const httpError = (res: Response, cause?: unknown): Error =>
  new Error(`[Pyreon Router] data endpoint returned HTTP ${res.status}`, { cause })

/**
 * A revalidate of the route on screen that the server answered without its
 * data AND without a server failure: its guards or middleware refused it
 * (after a logout, say), or something in front answered with a page. The
 * data on screen is no longer vouched for (#5130), so it is not kept: the
 * page reloads and the server answers it as on a full page load (the sign-in
 * page, its 403). Never over a navigation in flight (that one decides what
 * shows next), and once per URL per minute (the reloaded app may revalidate
 * straight away and be refused again): otherwise the route shows its error
 * state, reported, until data comes back or a navigation commits.
 */
function refuseShownData(host: ServerDataHost, href: string, status: number): ServerDataOutcome {
  const { router } = host
  if (host.mode === 'history' && router._loadingSignal.peek() === 0 && reloadOnce(host.shownPath())) return { action: 'cancel' }
  const error = new Error(
    `[Pyreon Router] revalidate() of "${href}": the server answered HTTP ${status} without the route's data (its guards or middleware refused it, or a page answered instead), so the data on screen is no longer shown.`,
  )
  if (process.env.NODE_ENV !== 'production') {
    // Constant format string: the path is an argument, never part of the format.
    // oxlint-disable-next-line no-console
    console.error(
      '[Pyreon Router] The server refused the data of "%s" on revalidate(), and the page could not be reloaded, so the route shows its error state instead of the data it no longer vouches for.',
      href,
      error,
    )
  }
  router._onError?.(error, router._resolve(host.shownPath()))
  refusals.add(error)
  batch(() => {
    router._initialError.set({ error })
    router._initialGate.set(true)
  })

  return { action: 'cancel' }
}

/** The errors of refused revalidates (weak: forgotten with the error state that shows them). */
const refusals = new WeakSet<object>()

/** A revalidate brought data again: the error state a refusal left (and only that one) goes. */
function clearRefusal(router: RouterInstance): void {
  const shown = router._initialError.peek()
  if (shown === null || !refusals.has(shown.error as object)) return
  batch(() => {
    router._initialError.set(null)
    router._initialGate.set(false)
  })
}

/** How long a canonical URL counts as "just loaded as a document". */
const DOCUMENT_LOAD_WINDOW_MS = 30_000
/** How many recent document loads are remembered (catches A → B → A). */
const DOCUMENT_LOAD_MEMORY = 8

/**
 * The belt against a reload loop the canonical comparison cannot see (a host
 * that rewrites the URL it serves). Consulted only on the COLD-START chain of
 * a freshly loaded document (its first navigation and the redirects that
 * follow it) — a visitor's own click, Back and click again, is never refused.
 * It remembers this tab's recent automatic document loads (bounded, per base
 * path, in `sessionStorage`, which survives the reload) and refuses a URL
 * loaded within the window. A data answer clears it. Storage that throws
 * (blocked, private mode) allows the load.
 */
function claimDocumentLoad(key: string, canonical: string): boolean {
  try {
    const store = isClient ? window.sessionStorage : undefined
    if (store === undefined) return true
    const now = Date.now()
    const parsed = JSON.parse(store.getItem(key) ?? '[]') as unknown
    const recent = (Array.isArray(parsed) ? parsed : []).filter(
      (e): e is { url: string; at: number } =>
        typeof e === 'object' && e !== null && typeof (e as { at?: unknown }).at === 'number' &&
        now - (e as { at: number }).at < DOCUMENT_LOAD_WINDOW_MS,
    )
    if (recent.some((e) => e.url === canonical)) return false
    recent.push({ url: canonical, at: now })
    store.setItem(key, JSON.stringify(recent.slice(-DOCUMENT_LOAD_MEMORY)))
  } catch {
    // No storage: rely on the canonical comparison alone.
  }

  return true
}

function releaseDocumentLoad(key: string): void {
  try {
    if (isClient) window.sessionStorage.removeItem(key)
  } catch {
    // No storage: nothing was recorded.
  }
}

/**
 * A router path in ONE canonical form: the trailing-slash policy applied,
 * resolved, and its query parsed and re-serialised by one builder (sorted).
 * `/docs/` and `/docs`, `?q=a+b` and `?q=a%20b`, `?a=1&a=2` and `?a=2` are the
 * same page to the router, so they compare equal here.
 */
function canonicalPath(host: ServerDataHost, raw: string): string {
  const r = resolveRoute(host.normalize(raw), host.routes)
  const q = encodeQueryKeys(Object.keys(r.query), r.query)

  return q === '' ? r.path : `${r.path}?${q}`
}

/**
 * Leave the client pipeline: load `rawTarget` (the path the navigation was
 * asked for, so the document URL keeps the query exactly as written: `+`,
 * repeated keys, `?flag`) as a DOCUMENT, through the router's external
 * redirect. Refused, failing the navigation into the route error boundary
 * with the reason:
 *
 * - by a hash or memory router (its paths are not server URLs; it would load
 *   the same document again);
 * - for anything but a plain same-origin path: classified like a pushed path
 *   (`//host`, `/\host`, schemes), joined to `location.origin` as a string
 *   (never resolved as a URL reference), and the origin checked;
 * - for the page this document already shows (the router's committed path),
 *   compared in ONE canonical form on both sides (the zero client's cold
 *   start replays it, a revalidate re-reads it: loading it again would come
 *   back to the same answer). On Back/Forward the URL has already moved to
 *   the target while the document still shows the previous page, so the
 *   load goes ahead (a reload of the URL on screen);
 * - on the cold-start chain, for a URL this tab just loaded that way
 *   (`claimDocumentLoad`).
 */
function documentNavigation(host: ServerDataHost, to: ResolvedRoute, rawTarget: string): ServerDataOutcome {
  const refuse = (why: string): never => {
    throw new Error(
      `[Pyreon Router] The server answered the data request for "${rawTarget}" with a page instead of loader data ` +
        `(a middleware redirect, a 401/403, or a proxy or SPA fallback in front of the data endpoint), and only a ` +
        `full page load can show it — but ${why}. Check what answers ${host.endpoint} for this path.`,
    )
  }
  const loc = isClient ? window.location : undefined
  if (host.mode !== 'history' || loc === undefined) {
    return refuse(`a "${host.mode}"-mode router cannot load a route as a document (use mode: 'history' with server loaders)`)
  }
  const c = classifyRedirectTarget(rawTarget)
  if (c.kind !== 'internal' || c.url !== rawTarget) refuse('the path is not a plain same-origin path')
  const url = new URL(`${loc.origin}${host.base}${rawTarget}`)
  if (url.origin !== loc.origin) refuse('the path does not stay on this origin')
  const canonical = canonicalPath(host, rawTarget)
  if (canonical === canonicalPath(host, host.shownPath())) {
    refuse('it is the page already on screen, and loading it again would loop')
  }
  if (to._coldStart === true && !claimDocumentLoad(beltKey(host), canonical)) {
    refuse('the same page was just loaded as a document for the same answer, and loading it again would loop')
  }

  return { action: 'redirect', target: url.href + (to.hash ? `#${to.hash}` : '') }
}

const beltKey = (host: ServerDataHost): string => `pyreon:router:document-load:${host.base || '/'}`

async function fetchServerLoaderData(host: ServerDataHost, request: ServerDataRequest): Promise<ServerDataOutcome> {
  const { to, gen, ac, href, from } = request
  try {
    // `from`: the route the server's guards see as `from` (the router decides it, `dataRequestFrom`).
    const fromParam = from !== null ? `&from=${encodeURIComponent(from)}` : ''
    const res = await fetch(`${host.endpoint}?path=${encodeURIComponent(href)}${fromParam}`, {
      signal: ac.signal,
      headers: { Accept: 'application/json' },
    })
    if (!host.isCurrent(gen)) return { action: 'cancel' }
    // A page, not the endpoint's JSON: never `res.json()` it.
    if (!isDataAnswer(res)) return pageAnswer(host, request, res)
    const payload = await readDataPayload(res)
    if (!host.isCurrent(gen)) return { action: 'cancel' }
    if (request.revalidate && (payload.document === true || !res.ok)) return revalidateWithoutData(host, request, res, payload)
    // Read before the status: a refusing MIDDLEWARE gate's envelope keeps its
    // 401/403 and shows its own page (a document load).
    if (payload.document === true) return documentNavigation(host, to, href)
    // The server's GUARDS did not approve the navigation (403 `navigation
    // denied`, or 404 for a guard's `notFound()`): an expected outcome, not a
    // failure. The navigation is CANCELLED, as when a client guard returns
    // false.
    if (isGuardDenial(res)) return { action: 'cancel' }
    if (!res.ok) throw httpError(res)
    if (payload.redirect) return { action: 'redirect', target: payload.redirect.to }
    applyData(host, request, payload)

    return { action: 'continue' }
  } catch (err) {
    if (ac.signal.aborted) return { action: 'cancel' }
    // A failed data request (5xx, network) FAILS the navigation: the target
    // is never committed (the server may have answered "a guard or
    // middleware failed", so committing its UI would be the client mirror
    // of a fail-open guard). `navigate` releases its loading count first.
    throw err
  }
}

/** A page answered instead of the endpoint's JSON (a sign-in page, an SPA fallback, a proxy's error page). */
function pageAnswer(host: ServerDataHost, request: ServerDataRequest, res: Response): ServerDataOutcome {
  if (!request.revalidate) return documentNavigation(host, request.to, request.href)
  // A proxy's 5xx page: the server failed, it refused nobody.
  if (!res.redirected && res.status >= 500) throw httpError(res)

  return refuseShownData(host, request.href, res.status)
}

/** A revalidate answered without data: a loader failure keeps the data on screen, anything else refuses it. */
function revalidateWithoutData(
  host: ServerDataHost,
  request: ServerDataRequest,
  res: Response,
  payload: DataPayload,
): ServerDataOutcome {
  // The guards approved and the loader failed, or a 5xx that names no step
  // (a gateway's JSON error, `502 { message }`): the server failed, it
  // refused nobody, so the data stays (as for a 5xx page, `pageAnswer`).
  if (payload.failed === 'loader' || (payload.failed === undefined && payload.document !== true && res.status >= 500)) {
    throw httpError(res)
  }

  return refuseShownData(host, request.href, res.status)
}

/** Data (or a not-found answer) for the chain: applied, and this tab's document-load belt released. */
function applyData(host: ServerDataHost, request: ServerDataRequest, payload: DataPayload): void {
  const { records, to } = request
  releaseDocumentLoad(beltKey(host))
  if (request.revalidate) clearRefusal(host.router)
  // Applied when the navigation commits, with the route (see `_transfer`).
  const transfer = payload.transfer
  // Applied when the navigation commits (see `ResolvedRoute._transfer`).
  to._transfer = Array.isArray(transfer) ? () => holdLeaving(host.router, to, transfer) : undefined
  if (payload.notFound === true) {
    to._loaderNotFound = true
    return
  }
  const data = payload.data ?? {}
  for (let i = 0; i < to.matched.length; i++) {
    const r = to.matched[i]
    // Only the records this navigation flagged as remote get applied;
    // isomorphic loaders in the chain ran locally.
    if (r && records.includes(r) && String(i) in data) setLoaderData(host.router, r, to, data[String(i)])
  }
}

/**
 * The first step of applying a navigation's server state, just before its
 * commit: tear down the pages it replaces, by holding their route records in
 * `_leaving` (a `RouterView` showing one renders nothing) and waking the views.
 * A depth is replaced when its record changes, the leaf's params change, or
 * its loader's mount key changes (what `RouterView` remounts on); every depth
 * below it goes with it. Returns the second step, run inside the commit's
 * batch with the path: release the hold and push the entries, so a binding
 * that stays mounted sees the new route and the new state in one run, and the
 * new pages mount with the state already there.
 */
function holdLeaving(router: RouterInstance, to: ResolvedRoute, entries: unknown[]): () => void {
  const from = router.currentRoute()
  const leaving = new Set<RouteRecord>()
  let gone = false
  from.matched.forEach((rec, i) => {
    gone ||=
      rec !== to.matched[i] ||
      (i === from.matched.length - 1 && JSON.stringify(from.params) !== JSON.stringify(to.params)) ||
      (Boolean(rec.loader || rec.serverLoader || rec.hasServerLoader) &&
        router._loaderMountKeyOf(rec, from) !== router._loaderMountKeyOf(rec, to))
    if (gone) leaving.add(rec)
  })
  const wake = () => router._viewTick.update((n) => n + 1)
  if (leaving.size > 0) {
    router._leaving = leaving
    wake()
  }

  return () => {
    if (router._leaving === leaving) {
      router._leaving = undefined
      wake()
    }
    pushTransfer(entries)
  }
}

/**
 * Push `entries` onto the page's transfer queue (`__PYREON_TRANSFER__`), as a
 * page's transfer script does: the package that consumes a key
 * (`@pyreon/store`) applies its entries through the queue's own `push`, and an
 * entry nothing consumes yet waits there for it. No import, so the router
 * carries no part of the store. Only an array is the queue (markup with that
 * id makes the global an element).
 */
function pushTransfer(entries: unknown[]): void {
  const g = globalThis as { __PYREON_TRANSFER__?: unknown }
  ;(g.__PYREON_TRANSFER__ = Array.isArray(g.__PYREON_TRANSFER__) ? g.__PYREON_TRANSFER__ : []).push(...entries)
}

const client: ServerData = { _fetch: fetchServerLoaderData }

/**
 * The server-loader data client: pass it to `createRouter({ serverData })`
 * (or put it on the route records that carry `hasServerLoader`; zero's
 * file-system router does). A router with `hasServerLoader` routes and no
 * client fails those navigations with a message naming this.
 */
export function serverData(): ServerData {
  return client
}
