import type { ComponentFn } from '@pyreon/core'
import type { LoaderContext, NavigationGuard } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import type { I18nRoutingConfig } from './i18n-routing'

// Re-export router's `LoaderContext` so consumers importing it from
// `@pyreon/zero` keep working. The previous duplicate `interface
// LoaderContext` (with a `request: Request` field that was never
// populated by the actually-constructed runtime ctx) was a
// typed-but-unimplemented bug class — caught by `audit-types`. The
// request is exposed by the router-level `LoaderContext.request`; do NOT
// add fields here that the runtime doesn't populate.
export type { LoaderContext }

// ─── Route module conventions ────────────────────────────────────────────────

/** What a route file (e.g. `src/routes/index.tsx`) can export. */
export interface RouteModule {
  /** Default export is the page component. */
  default?: ComponentFn
  /** Layout wrapper — wraps this route and all children. */
  layout?: ComponentFn
  /** Loading component shown while lazy-loading or during Suspense. */
  loading?: ComponentFn
  /** Error component shown when the route errors. */
  error?: ComponentFn
  /** Server-side data loader. */
  loader?: (ctx: LoaderContext) => Promise<unknown>
  /** Per-route middleware. */
  middleware?: Middleware | Middleware[]
  /** Navigation guard — can redirect or block navigation. */
  guard?: NavigationGuard
  /** Route metadata. */
  meta?: RouteMeta
  /** Rendering mode override for this route. */
  renderMode?: RenderMode
}

/** Per-route metadata. */
export interface RouteMeta {
  title?: string
  description?: string
  [key: string]: unknown
}

// ─── Rendering modes ─────────────────────────────────────────────────────────

export type RenderMode = 'ssr' | 'ssg' | 'spa' | 'isr'

export interface ISRConfig {
  /**
   * Phase 6 — tags an entry is cached under, evaluated at CACHE-SET time
   * from the request. Pair with `ISRHandler.revalidateTag(tag)` for
   * webhook-driven group invalidation ("a post changed → drop every page
   * that rendered posts") without enumerating concrete paths.
   *
   * @example
   * isr: { revalidate: 60, tagsForRequest: (req) => {
   *   const p = new URL(req.url).pathname
   *   return p.startsWith('/posts/') ? ['posts', `post:${p.split('/')[2]}`] : []
   * } }
   */
  tagsForRequest?: (req: Request) => string[] | Promise<string[]>
  /**
   * Revalidation window: how long a page is fresh in the server's page cache.
   * `N` seconds (a page older
   * than that is served STALE while it re-renders); `0` = never cached
   * (rendered every request); `false` = cached until explicitly revalidated
   * (`revalidateNow` / `revalidateTag`), never stale. Anything else (negative,
   * NaN, Infinity) is a `[Pyreon]` error at startup. Default: `60`.
   *
   * A route file's `export const revalidate` overrides it for that route,
   * with the same meaning. A page that exports one (not `0`) can also be
   * revalidated on demand, see `revalidateHandler`. For "always serve stale
   * and regenerate in the background", use a small positive value, not `0`.
   */
  revalidate?: number | false
  /**
   * OPT-IN: let shared caches (a CDN, a reverse proxy) keep the pages this
   * cache serves. Off by default: every page leaves as `private, no-cache`
   * and only the in-process cache stores it.
   *
   * A CDN copy is served WITHOUT running app or route middleware. Zero
   * refuses the permission whenever it can see a gate decided the response
   * (route middleware ran, the request carried `Cookie` / `Authorization`,
   * the request is per-visitor, the response sets a cookie or varies on one,
   * the app set its own cache header, or a `cacheKey` function keys the
   * page), but it cannot see app-wide middleware that gates or personalises
   * by anything else (an IP list, an API-key header, a geo or proxy header):
   * never turn this on for such an app unless those paths set their own
   * `Cache-Control`.
   *
   * When granted: `public, max-age=0, s-maxage=<time left of the window>`
   * (+ `stale-while-revalidate`), so a CDN copy is at most
   * `revalidate + staleWhileRevalidate` seconds old; on-demand
   * `revalidateTag` / `revalidateNow` do not reach the CDN.
   */
  sharedCache?: {
    /** Extra seconds a CDN may serve a page past its window while revalidating. Default `0`. */
    staleWhileRevalidate?: number
  }
  /**
   * Maximum number of pages to keep in the in-memory cache. Oldest-first LRU
   * eviction once the cap is reached. Default: `1000`. Set higher for
   * SSG-heavy sites, lower for routes with unbounded URL space (e.g.
   * `/user/:id` where `:id` is free-form).
   *
   * Pages of addresses with a query take at most a fifth of it (200 by
   * default; the least used goes first), so made-up queries never push out
   * the pages of your paths. That part also holds for a `store` of your own;
   * one without `delete` keeps the first ones and stores no more. Each process
   * counts the pages it stores and serves, so give the entries of a store that
   * several processes share, or that outlives them, a lifetime of their own.
   */
  maxEntries?: number
  /**
   * Max wall-time (ms) for a single background revalidation, the reading of
   * its response body included, before it is abandoned. Without a bound, a
   * handler that hangs leaves its key pinned in the in-flight set forever —
   * every later request for that key short-circuits the de-dupe guard and the
   * entry can never recover from stale. Default: `30000` (matches the Suspense
   * streaming timeout).
   *
   * Also bounds how long concurrent cold misses for one key wait for the
   * render they coalesced behind: past it, the waiting requests render for
   * themselves and later requests stop joining that render. A visitor who
   * leaves does not end the render they started, which is for the others too;
   * past this time it ends once its visitor is gone. And it bounds how
   * long a purge (`revalidateNow` / `revalidateTag` / `revalidateAll`) waits
   * for a store write that was in progress when it was called.
   */
  revalidateTimeoutMs?: number
  /**
   * Cache-key derivation function. A route that declares a `search`
   * (`export const search`) needs none: its pages are keyed on the path and
   * what the `search` reads of the query, so `?page=1` (the default),
   * `?utm_source=x` and `?page=abc` are the page without a query, and
   * `?b=2&a=1` is `?a=1&b=2`. An address its `search` refuses is not stored.
   *
   * Any other route is keyed by `url.pathname + url.search` — query strings
   * carry session IDs, pagination state, sort/filter selectors that all
   * affect rendered HTML, so they belong in the key by default. Cookies and
   * headers are NOT included by default (auth-bearing requests need an
   * explicit `cacheKey`).
   *
   * **A page is rendered from exactly what its key says.** Query parameters
   * that a `cacheKey` of your own (or `'path-only'`) does not tell apart are
   * taken out of the address before the page renders; the browser puts the
   * visitor's own address in place after hydration. On a route with a
   * `search` the query it reads is part of the key, whatever the `cacheKey`
   * returns. A query over 512 characters or with more than 32 parameters is
   * rendered and not stored.
   *
   * With a function in front of the handler that writes a value of the visitor
   * into the URL (a language, a tenant, the value of a header), return that
   * value as part of the key, after a separator that the part before it cannot
   * contain. A path has no space:
   * `` cacheKey: (req) => `${new URL(req.url).pathname} ${req.headers.get('x-tenant') ?? ''}` ``.
   * `revalidateNow` takes the whole key then: `revalidateNow('/news acme')`.
   *
   * **Default changed from `url.pathname` to `url.pathname + url.search`
   * in v0.27.** Previously, `/posts?id=42` and `/posts?id=99` shared
   * the same cache entry — the first request's HTML served the second
   * user's content. The new default is safe for query-varied content;
   * see the two trade-offs below for tuning.
   *
   * **Auth-gated safety — fail-safe by default (v0.31).** The default
   * key does NOT include cookies / Authorization. To stop a loader that
   * reads `request.headers.get('cookie')` from caching one user's HTML
   * under the URL alone, the default is now request-credential-aware:
   * when NO `cacheKey` is configured, a request that ARRIVED with a
   * `Cookie` or `Authorization` header is **not cached** unless the page
   * response opts in with `Cache-Control: public` (one set by middleware
   * does not count). So a
   * personalized page renders per request (uncached) instead of leaking
   * across users. A personalized page is NOT cacheable under any key: a
   * render that reads the visitor (a loader's `ctx.request`,
   * `currentRequest()`, `useCookie`, the session, `ctx.locals`) is marked
   * per-visitor and never stored (#5132), because the key cannot be shown
   * to cover what the render read. A `cacheKey` function skips the
   * credential refusal, for pages that read nothing of the visitor.
   * To cache a page that IS the same for every credentialed visitor, mark
   * the response `Cache-Control: public`. A truly-public page (no request
   * credentials) caches normally with no changes. Fires a one-per-handler
   * warning (dev AND production) the first time a credentialed request is
   * refused, so the misconfiguration is visible where a CMS/webhook runs.
   *
   * **⚠️ High-cardinality query params.** Analytics tokens (`utm_*`,
   * `fbclid`, `gclid`, `mc_eid`) cause cache explosion under the new
   * default key — one entry per click variant. Declare the `search` of
   * the route: parameters it does not read make no page of their own. For
   * an app that ignores query strings entirely, `cacheKey: 'path-only'`. A
   * dev-mode warning fires at handler init when no explicit `cacheKey` is
   * configured (once per handler instance, never in production).
   *
   * @example
   * // Strip query string entirely (high-cardinality analytics params):
   * isr: {
   *   revalidate: 60,
   *   cacheKey: (req) => new URL(req.url).pathname,
   * }
   *
   * @example
   * // Vary by a single query parameter: the route says which ones it reads.
   * // src/routes/list.tsx
   * export const search = defineSearch(s.object({ sort: s.enum(['name', 'date']).default('name') }))
   *
   * @example
   * // Shorthand: key by pathname only — strips EVERY query param, the
   * // one-liner fix for analytics-param cache explosion (utm_*, fbclid).
   * // NOTE: not a custom key for the auth checks — responses with
   * // `Vary: Cookie`/`Authorization` and credentialed requests are still
   * // refused (a cacheKey FUNCTION skips those, but never stores a render
   * // that read the visitor).
   * isr: { revalidate: 60, cacheKey: 'path-only' }
   */
  cacheKey?: ((req: Request) => string) | 'path-only'
  /**
   * On background-revalidation TIMEOUT, drop the stale cache entry so the
   * NEXT request renders fresh (a cache miss) instead of serving the stale
   * copy forever. Default `false` = keep serving stale — safest under load
   * (one hung render doesn't turn into a thundering herd), but a handler
   * that hangs PERMANENTLY (dead upstream, deadlocked loader) leaves the
   * entry stale until a manual `revalidateNow()`. Enable when you prefer
   * eventual freshness over guaranteed availability for timed-out entries.
   */
  expireOnTimeout?: boolean
  /**
   * Pluggable cache backing for multi-instance / horizontally-scaled
   * production. Default: in-memory `Map` per-process (capped by
   * `maxEntries`). Pass a Redis / Vercel KV / Cloudflare KV / Upstash
   * adapter (anything matching the `ISRStore` interface from
   * `@pyreon/zero/server`) for state shared across instances — a
   * revalidation in one pod is visible to all pods.
   *
   * The store interface accepts BOTH sync and async returns; the
   * handler `await`s the result either way, so an in-memory store
   * stays cheap (no Promise allocation per request) while a Redis
   * store can return its native promises directly.
   *
   * When set, the custom store owns its eviction / TTL policy; `maxEntries`
   * then only bounds the pages of addresses with a query.
   *
   * @example
   * // Redis adapter (uses `ioredis` or `@upstash/redis`):
   * const redis = new Redis(...)
   * const store: ISRStore = {
   *   async get(key) {
   *     const v = await redis.get(`isr:${key}`)
   *     return v ? JSON.parse(v) : undefined
   *   },
   *   async set(key, entry) {
   *     await redis.set(`isr:${key}`, JSON.stringify(entry), 'EX', 86400)
   *   },
   *   async delete(key) {
   *     await redis.del(`isr:${key}`)
   *   },
   * }
   *
   * isr: { revalidate: 60, store }
   */
  // The actual type lives in `./isr` to avoid `types.ts` pulling the
  // implementation file; we type it as `unknown` here and let consumers
  // pass an `ISRStore` directly — `createISRHandler`'s signature checks
  // the shape statically.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  store?: import('./isr').ISRStore<any>
  /**
   * Construct the `Request` used for background revalidation. Default:
   * the request that found the entry stale (headers, method, URL), so the
   * re-render runs the app and route middleware with that visitor's
   * cookies and auth headers. The stored page itself never depends on
   * them: a render that reads the visitor (a loader reading `ctx.request`,
   * `currentRequest()`, `useCookie`, visitor data in `ctx.locals`) is never
   * stored under any key. What the visitor's headers can still change is
   * the middleware's answer: an auth gate whose session expired redirects,
   * and the entry is not refreshed.
   *
   * Supply `revalidateRequest` to construct the request yourself, e.g.
   * without credentials, or with a service account your gate accepts.
   * Returning `null` removes the stored page instead of renewing it: the
   * next visitor waits for a new one, rendered from their own request.
   *
   * Compatible with `store`: the revalidate path still reads/writes
   * the configured store; this hook only controls what request the
   * re-render runs against.
   *
   * @example
   * isr: {
   *   revalidate: 60,
   *   cacheKey: (req) => {
   *     const session = req.headers.get('cookie')?.match(/(?:^|; ?)session=([^;]+)/)?.[1] ?? 'anon'
   *     return `${new URL(req.url).pathname}::${session}`
   *   },
   *   revalidateRequest: (req) => {
   *     // Anonymous entries re-revalidate as anonymous (safe default).
   *     // Authenticated entries skip revalidation — the user's next
   *     // hit will re-render with their current cookies on cache miss.
   *     const hasAuth = /(?:^|; ?)session=(?!anon)/.test(req.headers.get('cookie') ?? '')
   *     return hasAuth ? null : new Request(req.url, { method: 'GET' })
   *   },
   * }
   */
  revalidateRequest?: (req: Request) => Request | null

  /**
   * PR-S4: response filter — final-say override for whether a render's
   * response can be cached. Receives the freshly-rendered Response;
   * returns it (cache + serve) or `null` (bypass cache — pass through
   * to client with `x-isr-cache: BYPASS`).
   *
   * Wraps the built-in `isCacheable` check. Pyreon's defaults disqualify:
   *   - Non-2xx status codes (transient errors / redirects)
   *   - Responses carrying `Set-Cookie` (per-user state)
   *   - `Cache-Control: private | no-store | no-cache` (RFC 7234)
   *   - `Vary: Cookie | Authorization` without an explicit `cacheKey`
   *   - Any `Authorization` response header
   *
   * Use this when your default-disqualifier matches your needs but a
   * specific page needs explicit opt-in (or opt-out). Returning a NEW
   * Response with stripped headers also works — the cache stores the
   * returned shape.
   *
   * @example
   * ```ts
   * isr: {
   *   responseFilter: (res) => {
   *     // Only cache fully-public marketing pages
   *     if (res.headers.get('x-page-type') !== 'marketing') return null
   *     return res
   *   }
   * }
   * ```
   */
  responseFilter?: (res: Response) => Response | null
}

// ─── Zero config ─────────────────────────────────────────────────────────────

export interface ZeroConfig {
  /** Default rendering mode. Default: "ssr" */
  mode?: RenderMode

  /**
   * Typed route paths (opt-in). When `true`, the plugin scans your routes and
   * generates `src/pyreon-routes.d.ts` (regenerated on route add/remove), which
   * augments `RegisteredRoutes` so `<Link to>` / navigation autocomplete your
   * real route paths and `RouteParams<P>` is typed. Add the generated file to
   * `.gitignore`. Off by default.
   */
  typedRoutes?: boolean


  /**
   * Path to the client-side entry module that mounts the app. Auto-
   * injected as `<script type="module" src="${entryClient}">` before
   * the `<!--pyreon-scripts-->` placeholder in `index.html` so users
   * don't have to manually wire it (W19).
   *
   * Default: `/src/entry-client.ts`. Set to `false` to disable auto-
   * injection (the user is responsible for adding a `<script>` tag).
   * Auto-injection is also skipped if the html already contains a
   * `<script type="module"` referencing this path.
   */
  entryClient?: string | false

  /** SSR options. */
  ssr?: {
    /** Streaming mode. Default: "string" */
    mode?: 'string' | 'stream'
  }

  /**
   * End-of-build summary (default ON). After every zero post-step (SSG
   * prerender, SSR bundle, adapter staging) finishes, prints a branded
   * overview of what the build produced: client assets with raw + gzip
   * sizes (entry chunks marked), per-kind totals, the server bundle,
   * prerendered page count, and wall-clock time. Colors degrade
   * truecolor → 16-color → plain (`NO_COLOR` / non-TTY). Set `false`
   * for minimal logs (CI log scrapers, size-diff tooling).
   */
  buildSummary?: boolean

  /**
   * Build-time per-route performance advisor (opt-in). When set, after the
   * client build the advisor reads the Vite manifest + dist and prints, per
   * route, the perf opportunities it finds — route JS over budget and
   * `content-visibility: auto` without `contain-intrinsic-size` (CLS) — and
   * writes `dist/_pyreon-perf-advisor.json`. Advisory only: never fails the
   * build, silent when there's nothing to report.
   *
   * `true` uses defaults; pass `{ jsBudget }` to set the per-route
   * static-JS-closure byte budget (default 150 KB).
   */
  perfAdvisor?: boolean | { jsBudget?: number }

  /**
   * Declare the PUBLIC (`ZERO_PUBLIC_*`) env schema. When set, the build
   * VALIDATES the public env at build time — a missing or invalid declared var
   * FAILS the build (in dev it warns instead), so you catch "forgot to set
   * `ZERO_PUBLIC_API_URL`" before it ships to the browser as `undefined`.
   *
   * Keys are UN-prefixed (matching `publicEnv()`); values are any env schema
   * entry — a default, `String`/`Number`/`Boolean`, a validator (`url()`), or a
   * Standard Schema (zod / valibot / `@pyreon/validate`).
   *
   * @example
   * zero({ env: { API_URL: url(), ANALYTICS_ID: String } })
   */
  env?: Record<string, import('./env').SchemaEntry>

  /**
   * Central per-path render-mode overrides (glob keys: `*` = one segment,
   * `**` = any depth). Applies to routes WITHOUT their own `renderMode`
   * export — precedence: route-file export > routeRules > app `mode`.
   * Ideal for retrofitting a mode policy without touching route files:
   *
   * ```ts
   * zero({
   *   mode: 'ssr',
   *   routeRules: {
   *     '/blog/**': { renderMode: 'isr' },
   *     '/admin/**': { renderMode: 'spa' },
   *   },
   * })
   * ```
   *
   * Impossible combos fail the build exactly like route-file declarations
   * (e.g. a rule declaring 'ssr' inside a `mode: 'ssg'` app), with the
   * offending rule named. The build mode table marks rule-sourced modes.
   */
  routeRules?: import('./route-modes').RouteRules

  /**
   * The security headers of every answer: pages, API routes, redirects,
   * errors, and the static files the deploy serves. ON by default, in
   * `zero dev` as in production: `X-Content-Type-Options`, `Referrer-Policy`,
   * `Permissions-Policy`, framing denied (`X-Frame-Options` + CSP
   * `frame-ancestors`), a baseline CSP, and HSTS on production https. A header
   * the app or the host already sets wins. `false` turns all of it off. Framing
   * per path: `routeRules[glob].frame`.
   *
   * @example
   * security: {
   *   frame: 'same-origin',
   *   headers: { 'Cross-Origin-Opener-Policy': 'same-origin' },
   * }
   */
  security?: false | import('./security-headers').SecurityConfig

  /**
   * Compression of the server's answers (br, zstd or gzip) and of the static
   * files the node and bun servers hold (`.br` / `.gz` siblings written by the
   * build). ON by default; it does nothing on a platform that compresses by
   * itself (Vercel, Netlify, Cloudflare, Deno). `false` turns both off. `filter`
   * is a function, so it goes in the server entry:
   * `createServer({ config: { compression: { filter } } })`.
   */
  compression?: false | import('./compression').CompressionConfig

  /**
   * Whether the islands-only client ships server-island support (the marker
   * scan, the on-demand activator, the route base). Unset: zero decides from
   * the build. It is kept when the app's source, or a dependency that depends
   * on `@pyreon/server` / `@pyreon/zero`, imports `serverIsland`, and compiled
   * out otherwise. If a server island is rendered anyway (declared in a way
   * the scan cannot see), the server render fails with a `[Pyreon]` error
   * naming this option. `true` always keeps it.
   */
  serverIslands?: boolean

  /**
   * `true`: the build always carries what `resetScope('user')` and
   * `<UserScope>` need. `false`: nobody signs out, and it is compiled out.
   * Unset: the build decides. It is kept when the app's source,
   * or a package it depends on, uses one of them, `perUser`, zero's sessions
   * or a sign-in of `@pyreon/auth` (`createAuth`, `useOidc`), and when the build
   * cannot tell (the build log then names the file), and compiled out otherwise.
   * If `resetScope` or `<UserScope>` ends up in a build without it (from
   * generated code, a file outside the project, or a dependency that does not
   * list the `@pyreon/*` package it uses), or a file loads such a package from
   * outside the build, the build fails with an error naming this option. Set `true` when another script on the page, or another app on the
   * same origin, signs the user out: no build can see that. With `false`, the finished files are checked for the two all the same.
   */
  users?: boolean | undefined

  /**
   * @internal Set by `zero()` after resolving `mode: 'auto'` — tells the
   * build plugins + mode table that per-route inference is active (the
   * table shows 'auto' as the app mode and per-route inferred values).
   */
  _autoMode?: boolean

  /** SSG options — only used when mode is "ssg". */
  ssg?: {
    /**
     * Paths to prerender (or a function returning them).
     *
     * PRECEDENCE — this option REPLACES auto-detection entirely: when set,
     * the route tree is NOT walked, so static routes are not auto-listed
     * and route-level `getStaticPaths` exports are IGNORED (the build
     * warns when it detects both). Use it to take full manual control of
     * the prerender list; for the common "enumerate my dynamic route"
     * case prefer `export const getStaticPaths` in the route file, which
     * composes with auto-detection.
     */
    paths?: string[] | (() => string[] | Promise<string[]>)
    /**
     * On-disk output format for prerendered routes — controls which file(s)
     * each route writes, mirroring Astro's `build.format`:
     *
     * - `'directory'` (**default**): `dist/<route>/index.html` (root →
     *   `dist/index.html`). The historical behavior.
     * - `'file'`: `dist/<route>.html` (Next.js `output: 'export'` style;
     *   root → `dist/index.html`).
     * - `'both'`: emit BOTH forms with byte-identical content — one extra
     *   HTML file per route, zero redirect risk on any host or link form.
     *
     * **Why this matters — the slash-less-URL 301.** With `'directory'`
     * only, a host that does NOT auto-rewrite slash-less URLs to the
     * trailing-slash form (GitHub Pages, raw Cloudflare R2 / S3 without an
     * index-document config, plain nginx without `try_files`) answers a
     * direct hit to `/resume` (the canonical share/link form) with a
     * **301 → `/resume/` → 200** round-trip. That single redirect is a
     * measurable mobile-performance cost (PageSpeed "Avoid multiple page
     * redirects"). Emitting `dist/resume.html` lets those hosts serve
     * `/resume` directly with no redirect.
     *
     * **Choosing a value:**
     * - `'both'` is the safe recommendation when redirects matter. It keeps
     *   trailing-slash links working (`<Link to="/resume/">`, the
     *   trailing-slash URLs `seoPlugin`'s sitemap advertises → served by the
     *   directory form) AND serves slash-less share URLs with no redirect
     *   (the file form). Cost: one extra HTML file per route.
     * - `'file'` is leanest but a page is then reachable ONLY at its
     *   slash-less URL — a host that maps `/resume/` → `/resume/index.html`
     *   will 404 the trailing-slash form, so avoid it if your app emits
     *   trailing-slash internal links or sitemap URLs.
     * - When a route is reachable at two URL forms (`'both'`), set a
     *   canonical (`@pyreon/zero`'s `<Meta canonical>`) so search engines
     *   dedupe `/resume` and `/resume/`.
     *
     * The root route always writes `dist/index.html` (there is no
     * `dist/.html`), regardless of format. Default: `'directory'`.
     */
    format?: 'file' | 'directory' | 'both'
    /**
     * Inject `<link rel="modulepreload">` into each prerendered page's
     * `<head>` for the route component's chunk + its STATIC import closure,
     * so the browser fetches the whole route graph in parallel instead of
     * discovering each chunk only after the previous one parses. Vite already
     * preloads the entry graph; this adds the per-route delta.
     *
     * Islands-safe by construction: only the manifest's `imports` (static)
     * are followed, NEVER `dynamicImports` — so deferred island / `lazy()`
     * chunks stay off the critical path. Enables Vite's `build.manifest`
     * (read + deleted post-build; never shipped to the host). Default: `true`.
     * Set `false` to opt out.
     */
    modulePreload?: boolean
    /**
     * Phase 6 — emit a `<script type="speculationrules">` block into every
     * prerendered page (Chrome's Speculation Rules API: near-instant
     * navigations). It lists the page's links to OTHER PRERENDERED pages
     * only, so a speculative fetch is always a static file and never makes a
     * server run a route's middleware, guards or loaders. Values:
     * `'prefetch'` (fetch those documents on hover), `'prerender'` (also run
     * their client code in a hidden tab, router guards included — choose it
     * only for pages whose client code is safe to run unseen). Progressive
     * enhancement — unsupported browsers ignore the block. Default: off.
     */
    speculationRules?: 'prefetch' | 'prerender' | false
    /**
     * Phase 6 — opt prerendered pages into CROSS-DOCUMENT View Transitions
     * (`@view-transition { navigation: auto }`): MPA navigations between
     * prerendered pages animate with zero JS in supporting browsers.
     * Default: off.
     */
    viewTransitions?: boolean
    /**
     * Phase 6 — how the styler's collected CSS ships on prerendered pages.
     * `'inline'` (default): the full rule set inlined in a `<style>` tag
     * per page — self-contained pages, but the CSS bytes are re-downloaded
     * with every page's HTML. `'asset'`: each distinct rule set is written
     * ONCE to a content-hashed `assets/pyreon-ssg.<hash>.css` that its pages
     * link — pages share the browser-cached file (HTML shrinks by the full
     * sheet per page; an extra request on first visit). With
     * `init({ cssVariables: true })` the variables of the theme are in a
     * second file in front of it.
     */
    cssMode?: 'inline' | 'asset'
    /**
     * Phase 6 — emit per-path `Link` entries into `_headers` for every
     * prerendered page: `rel=preload; as=style` for the stylesheets of its
     * layouts and its route, `rel=modulepreload` for its route-chunk closure
     * (the same per-route delta the head tags carry). Cloudflare Pages and Netlify turn `Link` headers into HTTP
     * 103 Early Hints — the browser starts fetching route chunks before
     * the HTML arrives. Default: off.
     */
    earlyHints?: boolean
    /**
     * Auto-emit `dist/404.html` from the route tree's `_404.tsx` /
     * `_not-found.tsx` convention. fs-router already wires `_404.tsx` as
     * `notFoundComponent` on its parent layout route; the SSG plugin walks
     * the tree, picks up the first one, renders it through the same SSR
     * pipeline as regular paths (so styler CSS / @pyreon/head metadata land
     * correctly), and writes the result to `dist/404.html`. Static hosts
     * (Netlify, Cloudflare Pages, GitHub Pages, S3+CloudFront) serve this
     * file automatically for unmatched URLs. Default: `true`. Set to
     * `false` to opt out — the route tree is left alone.
     */
    emit404?: boolean
    /**
     * When a route loader throws `redirect('/target')` during SSG, write
     * a `dist/_redirects` file (Netlify / Cloudflare Pages convention)
     * AND a `dist/_redirects.json` (Vercel convention) listing every
     * redirected source path → target. Static hosts pick whichever
     * format their platform supports automatically. The redirected
     * path's HTML file is NOT emitted — the redirect is the response.
     *
     * Without this option, redirect-throwing loaders land in
     * `errors[]` and the path silently disappears from the build —
     * the user sees no output for `/old` AND no warning that the
     * loader ran a redirect. Default: `true`. Set to `false` to
     * restore the pre-PR-B behaviour (redirects treated as errors).
     */
    emitRedirects?: boolean
    /**
     * Additionally emit a static HTML file at the source path with a
     * `<meta http-equiv="refresh">` redirect — for adapters / hosts
     * that don't read `_redirects` (plain S3, GitHub Pages, simple
     * file servers). The meta-refresh fallback works on any HTTP
     * server that serves static files.
     *
     * - `'none'` (default): only `_redirects` / `_redirects.json` are
     *   emitted; no per-redirect HTML file.
     * - `'meta-refresh'`: emit `dist/<source>/index.html` containing
     *   `<meta http-equiv="refresh" content="0; url=<target>">` plus
     *   a canonical link tag for SEO. Status code information is
     *   lost (meta-refresh has no status equivalent), so 301/302/307/
     *   308 all collapse to "client-side refresh".
     */
    redirectsAsHtml?: 'none' | 'meta-refresh'
    /**
     * Callback invoked when a path's render throws (loader-throw that
     * isn't a `redirect()`, render exception, anything that lands in the
     * `errors[]` collection). Returns either:
     * - `string` → written as the path's HTML in place of the failed
     *   render. Use this to emit a per-path fallback page (e.g. a generic
     *   "this content is temporarily unavailable" template) so static
     *   hosts have something to serve at that URL instead of 404'ing.
     *   The page is there, so it does not fail the build. When the app has a
     *   server, the HTML is not written: the server renders the page.
     * - `null` → skip; the path produces no HTML output. Without a server the
     *   build ends with an error once all pages are done.
     *
     * Not called when `getStaticPaths` or the 404 page fails. Catch the error
     * inside `getStaticPaths` to build the pages you can list.
     *
     * The callback runs ONCE per failed path. Async callbacks are
     * awaited. If the callback itself throws, the throw is captured as
     * a separate error entry and the path is skipped (no fallback HTML).
     * Default: `undefined` — like returning `null`.
     *
     * @example
     * ssg: {
     *   onPathError: async (path, error) => {
     *     console.error(\`SSG render failed for \${path}:\`, error)
     *     return \`<!DOCTYPE html><html><body><h1>Page unavailable</h1></body></html>\`
     *   },
     * }
     */
    onPathError?: (
      path: string,
      error: unknown,
    ) => string | null | Promise<string | null>
    /**
     * When `'json'` (default), a build with errors writes them to
     * `node_modules/.cache/pyreon-zero/ssg-errors.json`: path traversal,
     * timeout, render exception, `getStaticPaths` throw, callback throw, and a
     * failed deploy adapter. The build prints the path, and a build without
     * errors removes the file. CI does not need it to notice a failure:
     * without a server, a page that is missing fails the build.
     *
     * Set to `'none'` to print the errors only.
     */
    errorArtifact?: 'json' | 'none'
    /**
     * Maximum number of paths rendered in parallel during the SSG closeBundle
     * loop. Default: `4` — a sensible balance between speedup and the risk
     * of exhausting downstream resources (DB connection pools, fetch
     * rate-limits) inside loaders. Set to `1` to render fully sequentially
     * (the pre-PR-D behaviour). Set to a higher value for faster builds
     * on CI / multi-core hosts; the practical ceiling is the number of
     * loader-side concurrent connections your app's data layer tolerates.
     *
     * The render-error pipeline (`onPathError` callback, `errors[]`
     * collection, the `errorArtifact` report) is unchanged —
     * concurrency only affects how many paths are in flight at once,
     * not how their successes / failures are recorded.
     *
     * @example
     * ssg: {
     *   concurrency: 8, // Faster builds for static-content sites
     * }
     */
    concurrency?: number
    /**
     * Render prerender paths on this many worker THREADS (default `1` = the
     * main thread only). Page rendering is CPU-bound, which `concurrency`
     * (in-flight renders on one thread) cannot parallelize; workers do.
     * Measured on the Pyreon docs site: 2.9× faster with 4 workers, 4.1×
     * with 8. Output is byte-identical to the single-thread build.
     *
     * Opt-in because each worker has its OWN module instances: module-level
     * state your loaders rely on (an in-memory cache, a DB client, a
     * counter) exists once per worker and is not shared across pages
     * rendered on different workers. `concurrency` still bounds how many
     * paths are in flight in total, across all workers.
     *
     * @example
     * ssg: { workers: 4 } // e.g. os.availableParallelism() - 1
     */
    workers?: number
    /**
     * Per-path progress callback. Invoked once per path AFTER its render
     * settles (success, redirect, OR failure) — never during in-flight
     * renders. Receives `{ completed, total, currentPath, elapsed }`
     * where:
     *   - `completed` is the count of paths whose render has settled (1-indexed)
     *   - `total` is the full path count from `resolvePaths()`
     *   - `currentPath` is the path that just settled
     *   - `elapsed` is wall-clock ms since the loop started
     *
     * Use cases: build-tool progress bars (Vite picks up stdout), CI
     * heartbeat lines on long builds (10k-path sites take minutes —
     * silent stretches look hung), build-time perf instrumentation.
     *
     * Async callbacks are awaited before the next path's progress fires,
     * so a slow callback can serialize progress reporting (it does NOT
     * gate the worker pool — paths keep rendering in parallel; only
     * the progress callbacks themselves are serialized). Throws are
     * captured into `errors[]` with the path suffix `(onProgress)` so
     * a buggy callback can't take down the build.
     *
     * @example
     * ssg: {
     *   onProgress: ({ completed, total, currentPath, elapsed }) => {
     *     console.log(`[${completed}/${total}] ${currentPath} (${elapsed}ms)`)
     *   },
     * }
     */
    onProgress?: (info: {
      completed: number
      total: number
      currentPath: string
      elapsed: number
    }) => void | Promise<void>
    /**
     * Route-level code splitting in SSG mode. Default `true`.
     *
     * When `true` (default), each route file becomes its own dynamic-import
     * chunk via `lazy(() => import("..."))` — only the route the user
     * lands on plus its dependencies ship in the initial bundle, the
     * rest fetch on navigation. Matches the SSR/SPA-mode behaviour zero
     * has always had; brings parity to SSG.
     *
     * When `false`, every route is bundled statically into the main
     * client chunk (the pre-2026-Q3 SSG behaviour). Useful for tiny
     * sites (2-5 pages) where the single-chunk-then-instant-nav trade
     * is preferable — the chunk-fetch cost on navigation is gone, and
     * the marginal bytes are negligible.
     *
     * Crossover point: ~5-8 routes. Below that, single-chunk is fine.
     * Above that, lazy() shrinks the initial bundle by a meaningful
     * amount (a 50-route docs site might drop from 200 KB to 80 KB on
     * first paint).
     *
     * Underlying mechanism is the same 3-tier generator zero already
     * uses for SSR/SPA mode (`fs-router.ts:generateRouteEntry`): lazy
     * component + inlined metadata when possible, lazy + lazy-thunked
     * function exports when not, namespace-import fallback for cases
     * the literal-extractor can't reach.
     *
     * @example
     * ssg: {
     *   splitChunks: false, // bundle-everything for a 3-page marketing site
     * }
     */
    splitChunks?: boolean
    /**
     * Prerendered pages that need no middleware, as patterns of their paths:
     * names, `*` for one segment and `**` for any depth, as in the keys of
     * `routeRules`. With `i18n`, `/docs` names `/de/docs` too.
     *
     * Middleware runs for a request, and a prerendered page is sent from its
     * file. So the build stops at a prerendered page with a `middleware` in its
     * own file or in a `_layout` above it, until the page renders per request
     * (`export const renderMode = 'ssr'`) or a pattern here names it. A
     * pattern for every page, such as `'/**'`, is refused: the build asks again
     * for a page that comes later.
     *
     * @example
     * ssg: { withoutMiddleware: ['/docs/**'] }
     */
    withoutMiddleware?: readonly string[]
  }

  /** ISR config — only used when mode is "isr". */
  isr?: ISRConfig

  /**
   * Deploy adapter. Default: `"node"`.
   *
   * Accepts either a built-in adapter name (string) OR a constructed
   * `Adapter` instance (e.g. `vercelAdapter()`). The scaffolded templates
   * emit the instance form (`adapter: vercelAdapter()`) by convention.
   * `resolveAdapter` (see `adapters/index.ts`) accepts both shapes —
   * strings go through a switch lookup, instances pass through
   * unchanged.
   */
  adapter?: 'node' | 'bun' | 'static' | 'vercel' | 'cloudflare' | 'netlify' | 'deno' | Adapter

  /**
   * Route base: where the pages live — a root-relative path such as `/docs/`.
   * `undefined` = unset (then Vite's base decides, see the Base Path docs).
   * A CDN URL or `./` belongs in `vite.config.base`. Default: `/`.
   */
  base?: string | undefined

  /**
   * i18n routing. At build time every `FileRoute` is fanned into per-locale
   * duplicates by `expandRoutesForLocales` (see its JSDoc for strategy
   * semantics). At request time, in `zero dev` and the production server
   * alike, a visitor at the site root is redirected to the locale their
   * cookie (`cookieName`) or `Accept-Language` asks for (`detectLocale`,
   * default on; `locale-negotiation.ts`). Every page is wrapped in a provider
   * of the routed locale (`routeLocale`, the one locale source of
   * `@pyreon/core`) that writes `<html lang dir>` from the URL.
   */
  i18n?: I18nRoutingConfig

  /**
   * Middleware for `createServer({ config })`, in front of its `middleware`.
   *
   * Not for `zero({ … })` in vite.config.ts: that file is not part of the
   * server, so a function there does not run, in `zero dev` or in production.
   * Put it in the `config.middleware` that `src/entry-server.ts` passes to
   * `createServer`. Without it there, the build stops and names the lines to
   * add. A list of only `loggerMiddleware()`, `corsMiddleware()`,
   * `compressionMiddleware()` or `varyEncoding()`, without which an app is no
   * less protected, gives a build warning instead.
   */
  middleware?: Middleware[]

  /** Server port for dev/preview. Default: 3000 */
  port?: number

  /**
   * Image optimization — auto-wires `imagePlugin` into the build pipeline.
   *
   * Pass `false` to skip the auto-wire (no `?optimize` imports, no AVIF/WebP
   * generation). Pass a config object to override defaults. Default `{}`
   * means: AVIF + WebP fallback, blur placeholder, quality 80, sharp-backed.
   *
   * Image users typically rely on the optimization out of the box —
   * `<Image src={import('./hero.png?optimize')} />` Just Works without
   * adding `imagePlugin()` to the Vite config manually.
   */
  image?: import('./image-plugin').ImagePluginConfig | false

  /**
   * Font optimization — auto-wires `fontPlugin` into the build pipeline.
   *
   * Pass `false` to skip the auto-wire. Pass a config to declare Google
   * Fonts / local fonts; the plugin self-hosts at build time, injects
   * preload + preconnect tags, and applies font-display: swap.
   *
   * Default `{}` (auto-wire enabled but no fonts declared) means the
   * plugin is harmless — it only activates when `google` / `local` are
   * supplied. Pass `false` to remove it from the chain entirely.
   */
  font?: import('./font').FontConfig | false

  /**
   * SEO artifacts — auto-wires `seoPlugin` (sitemap.xml, robots.txt, RSS)
   * when a config is supplied. Same shape as `seoPlugin(config)`; declare it
   * here instead of importing + wiring the plugin manually:
   *
   * ```ts
   * zero({ seo: { sitemap: { origin: 'https://example.com' }, robots: { … } } })
   * ```
   *
   * Not auto-wired when omitted (a sitemap needs an `origin` — there is no
   * meaningful zero-config default).
   */
  seo?: import('./seo').SeoPluginConfig

  /**
   * Favicon set generation — auto-wires `faviconPlugin` (source SVG/PNG →
   * ICO + PNG sizes + web manifest + theme-aware SVG links).
   *
   * Three forms:
   *   - **config object** — explicit opt-in, same shape as `faviconPlugin(config)`:
   *     `zero({ favicon: { source: './src/favicon.svg' } })`. Requires `sharp`
   *     (the build fails loudly when it's missing — you clearly wanted favicons).
   *   - **omitted** — FILE-CONVENTION auto-detect: when `src/favicon.svg` (or
   *     `src/favicon.png`) exists, the full set is generated from it with
   *     defaults — zero config, like Next's `app/icon.png`. Because you never
   *     explicitly asked, a missing `sharp` SOFT-degrades to a one-time build
   *     warning instead of an error. (`public/favicon.svg` is deliberately NOT
   *     detected — Vite copies `public/` verbatim and the plugin would collide
   *     with it.)
   *   - **`false`** — no favicon plugin, no detection.
   */
  favicon?: import('./favicon').FaviconPluginConfig | false

  /**
   * Pre-paint theme script injection. `true` injects zero's `colorModeScript`
   * (dark/light from localStorage / `prefers-color-scheme`, applied BEFORE
   * first paint — no FOUC) into every page's `<head>` automatically — the
   * manual `<script>{colorModeScript}</script>` step disappears:
   *
   * ```ts
   * zero({ colorMode: true })
   * ```
   *
   * Off by default: the script writes `data-theme` on `<html>` and reads
   * localStorage, which apps not using zero's theme system shouldn't pay for.
   * Under a strict CSP allow it by hash — see `colorModeScriptCspHash`.
   */
  colorMode?: boolean

  /**
   * Social-share (og:image) generation — auto-wires `ogImagePlugin` when a
   * config is supplied (template + text layers → per-locale PNG/JPEG at
   * build time). Same shape as `ogImagePlugin(config)`.
   */
  og?: import('./og-image').OgImagePluginConfig

  /**
   * Route-level OG images (`export const og` in a route file — a component
   * rendering SVG JSX from params + loader data). No config is needed to
   * enable them; this only tunes size and the absolute origin used for the
   * build-time `og:image` URL. Requires the optional peer `sharp`.
   */
  routeOg?: import('./og-route-shared').RouteOgConfig

  /**
   * Progressive Web App: emits `manifest.webmanifest` (linked into every
   * page) and a generated `sw.js` that precaches exactly the emitted
   * hashed assets (+ prerendered pages under `mode: 'ssg'`), serves
   * navigations network-first and hashed assets cache-first. Register it
   * from the client with `registerServiceWorker()` (no-op in dev).
   */
  pwa?: import('./pwa').PwaConfig

  /**
   * AI discoverability — auto-wires `aiPlugin` when a config is supplied
   * (llms.txt, llms-full.txt, /.well-known/ai-plugin.json, OpenAPI spec).
   * Same shape as `aiPlugin(config)`.
   */
  ai?: import('./ai').AiPluginConfig
}

// ─── File-system route ───────────────────────────────────────────────────────

/**
 * Which optional metadata exports a route file declares.
 * Detected at scan time by parsing the file source. The code generator
 * uses this to skip emitting `import * as mod` for routes that only
 * export `default`, eliminating the dual-import collision with `lazy()`
 * and silencing `IMPORT_IS_UNDEFINED` warnings from Rolldown.
 */
export interface RouteFileExports {
  /**
   * Has a default export (the page / special component). `undefined` when the
   * file could not be parsed or the exports were supplied synthetically.
   */
  hasDefault?: boolean
  /** Has a named `layout` export (the `_layout` convention). */
  hasLayoutExport?: boolean
  /** The specifiers of `export * from '…'`: the scan does not see what they export. */
  starExports?: string[]
  /** `export const loader = <literal>` — not callable. */
  loaderIsLiteral?: boolean
  /** Pure-literal `gcTime` initializer, inlined so it needs no static import. */
  gcTimeLiteral?: string
  /** Has `export const loader` or `export function loader` */
  hasLoader: boolean
  /** Has `export const guard` or `export function guard` */
  hasGuard: boolean
  /** Has `export const meta` */
  hasMeta: boolean
  /**
   * Phase 5 — relative path of the route's `.server.{ts,js}` sibling
   * (server-loader module) when one exists. The generator emits
   * `serverLoader: mod.serverLoader` (SSR build) / `hasServerLoader: true`
   * (client build) from it.
   */
  serverLoaderFile?: string
  /** Has `export const renderMode` */
  hasRenderMode: boolean
  /** Has `export const error` (custom per-route error component) */
  hasError: boolean
  /** Has `export const middleware` */
  hasMiddleware: boolean
  /**
   * Route exports `action` — a `defineAction()` that handles POSTs to the
   * page (no-JS form submissions). Server-only: never makes the route eager.
   */
  hasAction?: boolean
  /**
   * Has `export const loaderKey` or `export function loaderKey`. When present,
   * the route generator wires it as the `loaderKey` field on the route record,
   * which controls cache identity for `_loaderCache`. Useful for auth-gate
   * loaders that should invalidate when the session cookie changes — read
   * `document.cookie` (CSR) or `ctx.request.headers.get('cookie')` (SSR) and
   * derive a key from session identity. The default cache key (path + params
   * + the query parameters the loader read) does not see cookie changes.
   */
  hasLoaderKey: boolean
  /**
   * Exports `search`. When `defineSearch` made it, it validates the address
   * for `useSearch()`, `useUrlState(search)` and the loader; the router looks
   * at the value when the module is there (`_exportedSearch`). A lazy page's is
   * loaded during the navigation (and before an SSR or hydration render), so
   * it stays in the page's chunk (#5085).
   */
  hasSearch?: boolean
  /** The check of the address that would not run: `validateSearch` (the old name), or a `search` that is a plain function. The route scan fails naming the file. */
  uncheckedSearch?: 'validateSearch' | 'search'
  /**
   * Has `export const gcTime` (number, in ms). When present, the route generator
   * inlines it on the route record. `gcTime: 0` disables caching entirely —
   * the loader runs on every navigation. Useful for auth-gate loaders that
   * must validate session on every navigation rather than serve stale data.
   */
  hasGcTime: boolean
  /**
   * Has `export function getStaticPaths` or `export const getStaticPaths`.
   * Used at SSG build time to enumerate concrete values for dynamic routes
   * (`/posts/[id].tsx` → `[/posts/1, /posts/2, …]`). The function returns
   * `Array<{ params: Record<string, string> }>`. Mirrors Astro's per-route
   * convention. Without it, dynamic routes are silently skipped during SSG
   * auto-detect — the user must hand-list every value in `ssg.paths`.
   */
  hasGetStaticPaths: boolean
  /**
   * Has `export const revalidate`: how long the ISR cache keeps the page. The
   * value is in `revalidate` below, and on the route record as
   * `meta.revalidate`.
   */
  hasRevalidate: boolean
  /** Route declares `export const og` (a per-route OG image component). */
  hasOg?: boolean
  /**
   * The route file's source reads request cookie / authorization state —
   * a `headers.get('cookie')` / `headers.get('authorization')` call
   * (case-insensitive; header names are case-insensitive). Feeds the
   * build-time ISR warning: an ISR route that varies on auth state is
   * not cached the way its author may expect. At runtime a page whose
   * render read the visitor is never stored, and a credentialed request is
   * not cached under the default key (or the `'path-only'` shorthand); the
   * warning names the file at build time. Source-level scan, so a read
   * inside middleware/guard counts too; a comment containing the exact
   * call shape is a tolerable warn-level false positive.
   */
  readsRequestAuth: boolean
  /**
   * Raw text of the `export const meta = …` initializer, captured as a
   * literal expression. When present, the route generator inlines this
   * value directly into the generated routes module instead of importing
   * it from the route file — which means the route file can be lazy()'d
   * without forcing the entire dependency tree into the main bundle.
   *
   * Only set when the meta export is a top-level `export const meta = { … }`
   * literal that can be extracted via balanced-brace scanning. Anything
   * fancier (computed values, function calls, references to other
   * declarations) leaves this undefined and falls back to a static module
   * import.
   */
  metaLiteral?: string
  /**
   * Raw text of the `export const renderMode = …` initializer, captured
   * as a literal expression. Same inlining strategy as `metaLiteral`.
   */
  renderModeLiteral?: string
  /**
   * `export const prefetchLoader = true | false`: the route's opt-in for a
   * link prefetch to run its `loader`. `'invalid'` when the export is not a
   * `true` / `false` literal (the generator rejects it); absent without the
   * export.
   */
  prefetchLoader?: boolean | 'invalid'
  /** Has `export const hydrate` (`'islands' | 'app'`, #4371). */
  hasHydrate?: boolean
  /**
   * Raw text of the `export const hydrate = …` initializer when it is a pure
   * literal. Always inlined into the route record as `meta.hydrate`; a
   * declaration without one is rejected by `assertHydrateExports`.
   */
  hydrateLiteral?: string | undefined
  /** The `revalidate` export as `readRevalidateExport` read it (set whenever the route exports `revalidate`). */
  revalidate?: import('@pyreon/compiler/fs-route-convention').RevalidateExport
}

/** Internal representation of a file-system route before conversion to RouteRecord. */
export interface FileRoute {
  /** File path relative to routes dir (e.g. "users/[id].tsx") */
  filePath: string
  /** Parsed URL path pattern (e.g. "/users/:id") */
  urlPath: string
  /** Directory path for grouping (e.g. "users" or "" for root) */
  dirPath: string
  /** Route segment depth for nesting. */
  depth: number
  /** Whether this is a layout file. */
  isLayout: boolean
  /** Whether this is an error boundary file. */
  isError: boolean
  /** Whether this is a loading fallback file. */
  isLoading: boolean
  /** Whether this is a not-found (404) file. */
  isNotFound: boolean
  /** Whether this is a catch-all route. */
  isCatchAll: boolean
  /** Resolved rendering mode. */
  renderMode: RenderMode
  /**
   * Detected optional exports from the file source.
   * When undefined, the generator treats the file as having no metadata
   * exports and emits the optimal `lazy()` shape (one dynamic import,
   * no static metadata wiring). When provided, the generator emits a
   * single namespace import for files with metadata or `lazy()` for
   * files with only a default export.
   */
  exports?: RouteFileExports
}

// ─── Route middleware ────────────────────────────────────────────────────

/** Entry mapping a URL pattern to its route-level middleware. */
export interface RouteMiddlewareEntry {
  pattern: string
  /**
   * Every pattern this middleware guards, when it is more than one — a
   * `_layout.tsx` middleware lists the pages under its directory. The entry
   * runs once per request if ANY of them match. `pattern` is then the first.
   */
  patterns?: string[]
  /**
   * Generated: the id of the route file, which the routes module tags on that
   * page's or layout's RECORD. The request gate also runs the entry when the
   * chain the router resolves contains the record: for a page whose first
   * segment is also a locale, and for a URL under a layout that matches no
   * page (its not-found chain).
   */
  gate?: string
  /**
   * Generated: `middleware` guards nothing, it names the page's `action`
   * export for a form post. Only the page the router serves decides it.
   */
  action?: boolean
  middleware: Middleware | Middleware[]
}

// ─── Adapter ─────────────────────────────────────────────────────────────────

export interface Adapter {
  name: string
  /** Build the production server/output for this adapter. */
  build(options: AdapterBuildOptions): Promise<void>
  /**
   * What this adapter can deploy beyond a single Node.js SSR function. The
   * SSR plugin reads it BEFORE building so an app that declares something
   * the target cannot honour (`export const runtime = 'edge'` on a node
   * deploy, `export const schedule` on Cloudflare Pages) fails the build
   * with a named error instead of deploying and silently ignoring it.
   * Omitted fields mean "not supported".
   */
  capabilities?: AdapterCapabilities
  /**
   * Top-level names this adapter's SSR build writes or stages under `outDir`
   * (`client`, `index.js`, `publish`, `_worker.js`, …). In a hybrid build the
   * SSG pass fails when a prerendered route's output would land under one of
   * them (or under one zero writes itself, `HYBRID_BUILD_OUTPUTS`): the
   * staging step would overwrite or drop that page, which then silently
   * server-renders (#4259). A custom adapter that stages into `outDir` should
   * list its names here.
   */
  reservedOutputs?: readonly string[]
  /**
   * This adapter deploys files and no server. A build then needs every page as
   * a file, in every render mode: `mode: 'ssr'` or `'isr'` fails and names the
   * pages that are neither prerendered nor a client shell. Default: `false`.
   */
  filesOnly?: boolean
  /**
   * Ask the host to serve `path` fresh. The app calls it, from a webhook or a
   * cron job. What the host does differs: on Vercel it is a request to the app's
   * own endpoint (`/api/_pyreon-revalidate`), Cloudflare purges its cache for the
   * URL, Netlify starts a build of the whole site. `static`, `node`, `bun` and
   * `deno` have nothing to ask and answer `{ accepted: false }`.
   *
   * It does not reach the pages a server keeps: that is `revalidateNow` of
   * `createServer`.
   */
  revalidate?(path: string): Promise<AdapterRevalidateResult>
}

/** See `Adapter.capabilities`. */
export interface AdapterCapabilities {
  /**
   * Routes declaring `export const runtime = 'edge'` can be served from an
   * edge function. When true and any route declares it, the SSR plugin builds
   * a second, web-worker-targeted server bundle (`edgeServerEntry`).
   * `'native'` — the whole deploy already runs on an edge runtime (Cloudflare
   * workerd), so the declaration is honoured with no second bundle.
   */
  edgeRoutes?: boolean | 'native'
  /** Every route runs on the edge by default — the edge bundle is always built. */
  edgeOnly?: boolean
  /**
   * With `edgeOnly`, routes declaring `runtime = 'nodejs'` can still be split
   * out to a Node function. Without it such a declaration fails the build.
   */
  nodeRoutes?: boolean
  /** `export const schedule` on API routes maps to a cron this target runs. */
  schedules?: boolean
  /**
   * The host gets only what `build()` writes, without `node_modules`. The Node
   * server is then built with its npm packages inside. Leave it out when the
   * host installs the dependencies or bundles the function itself.
   */
  selfContained?: boolean
  /**
   * The export conditions of the runtime that the server runs in. A server
   * bundle holds the npm packages that it cannot import by name, and one with
   * several builds gives the one that is named here. When left out: a worker's
   * (`['workerd', 'worker']`) with `edgeRoutes: 'native'`, else Node's
   * (`['node']`). An edge bundle takes `worker`, then `browser`.
   */
  conditions?: readonly string[]
}

/**
 * Answer of `Adapter.revalidate(path)`. It says what the host answered, not
 * that the page is new: no host reports that.
 *
 * - `true`: the host took the request. Cloudflare purged its cache, Netlify
 *   started a build, the app's endpoint on Vercel answered with success.
 * - `false`: it did not, or this adapter has nothing to ask (`static`, `node`,
 *   `bun`, `deno`).
 */
export interface AdapterRevalidateResult {
  accepted: boolean
}

/**
 * Inputs the build pipeline passes to an adapter's `build()` method.
 *
 * The `kind` field discriminates the two shapes. **SSR mode** (`'ssr'`)
 * carries `serverEntry` + `clientOutDir` so adapters can wrap the user's
 * server bundle as a serverless function. **SSG mode** (`'ssg'`) carries
 * only `outDir` (which IS the rendered dist/) — no serverEntry exists
 * because every page is already prerendered. SSG-mode adapters write
 * platform-specific routing config so the host knows the deploy is
 * fully-static (no function invocation per request).
 *
 * Pre-PR-J this was a single SSR-shaped struct; the SSG path had no way
 * to invoke `adapter.build()` because it couldn't supply `serverEntry`.
 * Adding `kind` (with TS-narrowing per branch) lets `ssgPlugin`
 * `closeBundle` call `adapter.build({ kind: 'ssg', outDir, config })`
 * cleanly, AND keeps the SSR-mode adapter implementations unchanged.
 */
export type AdapterBuildOptions =
  | {
      kind: 'ssr'
      /** Path to the built server entry. */
      serverEntry: string
      /** Path to the client build output. */
      clientOutDir: string
      /** Final output directory. */
      outDir: string
      /**
       * Vite's resolved `root` (the PROJECT root — the parent of `outDir`,
       * NOT `outDir` itself). Adapters that must write PLATFORM-MANDATED
       * root-level artifacts use this instead of `outDir`: the Vercel Build
       * Output API v3 requires `.vercel/output` at `<projectRoot>` (Vercel
       * reads `<projectRoot>/.vercel/output/{config.json,static,functions}`
       * and IGNORES anything staged under `outDir`), so `vercelAdapter`
       * writes there. Every other adapter (node/bun/netlify/cloudflare/
       * static) stages entirely inside `outDir` and never reads this field.
       *
       * Threaded from BOTH invocation sites — `ssrPlugin`/`ssgPlugin` pass
       * `resolved.root`. It is REQUIRED (not optional-with-fallback) on
       * purpose: a `?? outDir` fallback would silently re-introduce the
       * "SSR function unreachable on Vercel" defect if a future caller
       * forgot it; a required field makes TS reject the omission at the
       * call site so the bug can never silently reappear.
       */
      projectRoot: string
      config: ZeroConfig
      /**
       * Vite's resolved `build.assetsDir` (the directory under the output
       * root where content-hashed chunks land — default `'assets'`). Adapters
       * scope their immutable cache-control rules to `/<assetsDir>/*` instead
       * of a hardcoded `/assets/*`, so a custom `assetsDir` still gets the
       * long-cache treatment. Falls back to `'assets'` when absent.
       */
      assetsDir?: string | undefined
      /**
       * Path to the EDGE server bundle — the same app built for a web-worker
       * runtime (`ssr.target: 'webworker'`, every dependency bundled, and
       * every `node:*` import replaced by a stub that throws when used).
       * Present only when the adapter's `capabilities` ask for one.
       */
      edgeServerEntry?: string | undefined
      /** Per-route `runtime` / `schedule` declarations read from the routes dir. */
      deploy?: import('./adapters/deploy-targets').DeployTargets | undefined
    }
  | {
      kind: 'ssg'
      /**
       * The rendered dist directory. For SSG, this directory IS the
       * publishable output — adapters write platform-specific routing
       * config alongside (e.g. `_routes.json`, `netlify.toml`) but
       * generally don't move files. The Vercel adapter is the exception:
       * it builds a Build Output API v3 tree at `projectRoot` (see below).
       */
      outDir: string
      /**
       * Vite's resolved `root` (the PROJECT root). Same contract as the
       * `'ssr'` variant — the Vercel adapter stages its `.vercel/output`
       * Build Output API tree here (config.json + a `static/` copy of the
       * prerendered dist), because Vercel auto-detects the tree only at
       * `<projectRoot>`. Required for the same "can't silently regress"
       * reason as the `'ssr'` variant.
       */
      projectRoot: string
      config: ZeroConfig
      /** Vite's resolved `build.assetsDir` — see the `'ssr'` variant. */
      assetsDir?: string | undefined
    }
