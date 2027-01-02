import { matchLocale as matchPreferredLocale } from '@pyreon/i18n/core'
import type { Signal } from '@pyreon/reactivity'
import { computed, effect, effectScope, isClient, runUntracked } from '@pyreon/reactivity'
import { getActiveRouter } from '@pyreon/router'
import { localeSignal, registeredI18nConfig } from './i18n-routing-state'
import { reportNavigationFailure } from './navigation-failure'
import { warnLocaleReadOutsidePage } from './locale-read-warning'
import type { FileRoute } from './types'
import { validateLocale } from './i18n-locale-guards'
import {
  buildLocalePath,
  configuredLocale,
  currentPath,
  extractLocaleFromPath,
  loadPath,
  localeSwitchPath,
  storeLocale,
} from './i18n-locale-path'

export { buildLocalePath, extractLocaleFromPath } from './i18n-locale-path'

// The registered i18n config and the module locale signal live in
// `i18n-routing-state.ts`, so the `_`-prefixed setter the generated routes
// module calls is not an export of this public entry (it is on
// `@pyreon/zero/internal`).
export { localeSignal } from './i18n-routing-state'

// ─── Localized routing ─────────────────────────────────────────────────────
//
// Adds locale-prefixed routes to Zero's file-system router (PR H of the SSG
// roadmap). Two complementary halves:
//
// 1. **Build-time route duplication** — `expandRoutesForLocales(routes, config)`
//    fans every `FileRoute` into per-locale variants according to the
//    configured `strategy`. Called from `vite-plugin.ts`'s virtual-routes
//    load AND `ssg-plugin.ts`'s pre-render path expansion. Wired via the
//    `i18n?: I18nRoutingConfig` field on `ZeroConfig`.
//
// 2. **Request-time locale negotiation** — `locale-negotiation.ts`, a step of
//    the shared request pipeline (dev and production), redirects a visitor
//    at the site root to the locale their cookie or `Accept-Language` asks
//    for. Configured by the same `zero({ i18n })` (`detectLocale`,
//    `cookieName`).
//
// Examples (with `locales: ["en","de","cs"]`, `defaultLocale: "en"`):
// - `prefix-except-default` (default): `/about` (en, unprefixed) +
//   `/de/about`, `/cs/about`. Best for SEO-on-default-locale apps.
// - `prefix`: `/en/about`, `/de/about`, `/cs/about`. Every URL
//   self-identifies its locale.
//
// Usage:
//   // vite.config.ts
//   import zero from "@pyreon/zero/server"
//   export default {
//     plugins: [pyreon(), zero({ i18n: { locales: ["en","de","cs"], defaultLocale: "en" } })],
//   }

export interface I18nRoutingConfig {
  /** Supported locales. e.g. ["en", "de", "cs"] */
  locales: string[]
  /** Default locale — served without prefix (/ instead of /en/). */
  defaultLocale: string
  /** Redirect root to detected locale. Default: true */
  detectLocale?: boolean
  /** Cookie name to persist locale preference. Default: "locale" */
  cookieName?: string
  /** URL strategy. Default: "prefix-except-default" */
  strategy?: 'prefix' | 'prefix-except-default'
}

export interface LocaleContext {
  /** Current locale code. e.g. "en", "de" */
  locale: string
  /** All supported locales. */
  locales: string[]
  /** Default locale. */
  defaultLocale: string
  /** Build a localized path. e.g. localePath("/about", "de") → "/de/about" */
  localePath: (path: string, locale?: string) => string
  /** Get hreflang alternates for the current path. */
  alternates: () => Array<{ locale: string; url: string }>
}

/**
 * The best of `locales` for an `Accept-Language` header, or `defaultLocale`.
 *
 * The header is parsed per RFC 9110: entries in quality order (`q` defaults to
 * 1; equal qualities keep the header's order), `q=0` meaning "not acceptable"
 * and `*` dropped. The choice is `@pyreon/i18n`'s `matchLocale`, the same
 * CLDR-based matcher a client picks its starting locale with, so the server
 * and the device agree: a `zh-TW` reader gets `zh-Hant` (not the first `zh-*`
 * in the list), `es-MX` gets `es-419`, `en-AU` gets `en-GB`, `nb` gets `no`.
 * Returns the configured spelling.
 *
 * @example
 * detectLocaleFromHeader('zh-TW,zh;q=0.9,en;q=0.5', ['en', 'zh-Hans', 'zh-Hant'], 'en') // => 'zh-Hant'
 */
export function detectLocaleFromHeader(
  acceptLanguage: string | null | undefined,
  locales: string[],
  defaultLocale: string,
): string {
  if (!acceptLanguage) return defaultLocale

  return matchPreferredLocale(parseAcceptLanguage(acceptLanguage), locales, defaultLocale)
}

/** `'de-AT,de;q=0.9,en;q=0.5'` → `['de-AT', 'de', 'en']`: quality order, stable, without `*` and `q=0`. */
function parseAcceptLanguage(header: string): string[] {
  const entries: Array<{ tag: string; quality: number; index: number }> = []
  for (const [index, part] of header.split(',').entries()) {
    const [rawTag = '', ...params] = part.split(';')
    const tag = rawTag.trim()
    let quality = 1
    for (const param of params) {
      const eq = param.indexOf('=')
      if (eq < 0 || param.slice(0, eq).trim().toLowerCase() !== 'q') continue
      const value = Number.parseFloat(param.slice(eq + 1))
      // An unreadable weight is not a preference.
      quality = Number.isFinite(value) ? value : 0
    }
    if (tag !== '' && tag !== '*' && quality > 0) entries.push({ tag, quality, index })
  }
  entries.sort((a, b) => b.quality - a.quality || a.index - b.index)

  return entries.map((entry) => entry.tag)
}

/**
 * Fan a `FileRoute[]` into per-locale duplicates so the file-system router
 * knows about every localized URL pattern at build time. PR H — was the
 * missing half of the i18n story before this PR (request-time locale
 * detection existed, but routes themselves
 * were never duplicated, so static-host SSG outputs and SSR matching had
 * no `/de/about` / `/cs/about` records to render against).
 *
 * Strategy semantics:
 *
 * - **`prefix-except-default`** (default): the default locale's routes
 *   keep their original `urlPath` unchanged (`/about` stays `/about`); all
 *   non-default locales get a prefix (`/de/about`, `/cs/about`). Best for
 *   SEO-on-default-locale apps — search engines see canonical URLs at
 *   `/about` while non-default speakers get explicit prefixes.
 *
 * - **`prefix`**: every locale gets its own prefix, including the default
 *   (`/en/about`, `/de/about`, `/cs/about`). Root `/` becomes `/en` /
 *   `/de` / `/cs`. Better when no locale is "primary" — every URL
 *   self-identifies its locale.
 *
 * Layouts, error boundaries, loading components, and 404 pages duplicate
 * along with their pages — same source file (same `filePath`), new
 * locale-prefixed `urlPath` / `dirPath` / `depth`. The route tree built
 * from the expanded array therefore has one fully-formed subtree per
 * locale, so layout matching, dynamic params (`[id]` → `:id`), and
 * catch-all routes (`[...slug]` → `:slug*`) all compose naturally with
 * the locale prefix — no special cases.
 *
 * `getStaticPaths` composition (for SSG): each duplicate route inherits
 * the same `exports.getStaticPaths`. The SSG plugin's `expandUrlPattern`
 * step then expands `/blog/[slug]` × `[en, de]` × `getStaticPaths()
 * → ['a', 'b']` into `/blog/a`, `/blog/b`, `/de/blog/a`, `/de/blog/b`
 * (or all six prefixed forms under `'prefix'` strategy). Cardinality
 * compounds, which is by design — `ssg.concurrency` (PR D) limits
 * in-flight renders independent of route count.
 *
 * No-op when `config.locales` is empty or contains only the default
 * locale (prefix-except-default strategy with no other locales) — returns
 * the input array unchanged. Always return a fresh array on duplication
 * so callers don't accidentally mutate cached input.
 *
 * Reference: the helper is called from `vite-plugin.ts`'s virtual route
 * module load AND `ssg-plugin.ts`'s pre-render path expansion. Tested in
 * isolation — duplication is a pure transform on FileRoute[] with no
 * filesystem or network side effects.
 */
export function expandRoutesForLocales(
  routes: FileRoute[],
  config: I18nRoutingConfig,
): FileRoute[] {
  const strategy = config.strategy ?? 'prefix-except-default'
  const { locales, defaultLocale } = config

  // Cheap no-op guards. Empty `locales` would otherwise produce an empty
  // route array, killing the app silently.
  if (locales.length === 0) return routes

  // PR L2 — Validate every locale string before they reach the filesystem.
  // The locales drive both URL pattern emission (`/${locale}/...`) AND
  // filesystem writes (`mkdir(dist/${locale})` in ssg-plugin.ts's per-
  // locale 404 emit). User-supplied input with `/`, `..`, `\`, NUL, or
  // leading dots could write outside dist OR produce broken URLs.
  // Validate at the single entry point so every downstream consumer
  // (vite-plugin's virtual-routes load AND ssg-plugin's path expansion)
  // benefits from one check.
  //
  // Reject:
  //   - empty string (kills the app silently with no usable URLs)
  //   - leading/trailing whitespace (URL-malformed)
  //   - `/` or `\` (path traversal AND structurally invalid as a URL
  //     segment — `/de/sub/about` would split into nested directories)
  //   - `..` or `.` whole-string (path traversal)
  //   - NUL char (system-call boundary breaks)
  //   - leading `.` (hidden directory; macOS/Linux dotfile pattern that
  //     would create `dist/.locale/` invisible to most ls outputs)
  //
  // Runs AFTER the empty-locales no-op guard so apps temporarily
  // toggling to `i18n: { locales: [], ... }` (mid-migration shape)
  // don't trip on an unused defaultLocale.
  for (const locale of locales) validateLocale(locale)
  validateLocale(defaultLocale)
  if (
    strategy === 'prefix-except-default'
    && locales.length === 1
    && locales[0] === defaultLocale
  ) {
    return routes
  }

  // PR-S10: locale-major loop ordering. Pre-fix the outer loop was
  // route-major (`for route in routes { for locale in locales }`),
  // producing output sorted by route → locale: `/about, /de/about,
  // /cs/about, /contact, /de/contact, /cs/contact`. Locale-major
  // produces `/about, /contact, /de/about, /de/contact, /cs/about,
  // /cs/contact` — all default-locale routes first, then each
  // non-default locale's full subtree together. Stable + predictable:
  // a route addition only affects its own block, and per-locale
  // grouping makes the output easier to scan during debugging. The
  // route-tree builder doesn't care about order, so this is safe.
  const expanded: FileRoute[] = []
  for (const locale of locales) {
    for (const route of routes) {
      // For prefix-except-default, the default locale uses the ORIGINAL
      // urlPath / dirPath / depth — no prefix applied.
      //
      // PR-S10: shallow-clone the route even on the default-locale
      // pass. Pre-fix `expanded.push(route)` shared the input reference
      // — a downstream consumer mutating `route.urlPath` (or any flat
      // field) would corrupt the original `routes` array, breaking any
      // subsequent call. Real-world surface: SSG plugin and Vite-plugin
      // BOTH call `expandRoutesForLocales` against the same `routes`
      // input; one mutating the other's view is a class of cross-build
      // corruption. Shallow clone is sufficient because every FileRoute
      // field is a primitive or a stable (immutable-treated) object
      // (the `exports` field is a boolean-flags + literal-values record
      // that no consumer mutates).
      if (strategy === 'prefix-except-default' && locale === defaultLocale) {
        expanded.push({ ...route })
        continue
      }

      // PR H follow-up: skip duplication of ROOT-level layouts under
      // `prefix-except-default`. The unprefixed default-locale root
      // `_layout.tsx` (urlPath `/`) is the parent of the matched chain
      // for EVERY path, including locale-prefixed ones — the route
      // tree's hierarchical matching wraps `/de/about` under `/_layout`
      // automatically. Producing a duplicate `/de/_layout` would cause
      // the matcher to nest BOTH layouts (`/_layout` → `/de/_layout` →
      // page), mounting the layout component twice and rendering two
      // navbars / two PyreonUI providers.
      //
      // Non-root layouts (e.g. `/dashboard/_layout` at urlPath
      // `/dashboard`) MUST still be duplicated — `/de/dashboard/users`
      // is NOT a child of the unprefixed `/dashboard/_layout` (the
      // path patterns don't match), so the de-prefixed dashboard needs
      // its own `_layout`.
      //
      // Under `prefix` strategy this skip does NOT apply: there is no
      // unprefixed default to inherit from, so every locale needs its
      // own root layout (`/en/_layout`, `/de/_layout`, …).
      // Root-ness is keyed on `dirPath === ''`, NOT `urlPath === '/'`: a
      // route-GROUP layout (`(app)/_layout.tsx`) also has urlPath `/`
      // (groups are URL-invisible) but lives at dirPath `(app)` — it is a
      // real subtree boundary and MUST be duplicated per locale like any
      // non-root layout, else the `de/(app)/…` subtree has no layout node
      // and the group layout silently vanishes for non-default locales.
      if (
        strategy === 'prefix-except-default'
        && route.isLayout
        && route.dirPath === ''
      ) {
        continue
      }

      const newUrlPath = prefixUrlPath(route.urlPath, locale)
      // dirPath needs the locale segment too so the route-tree builder
      // groups localized siblings correctly. Original empty `dirPath`
      // (root-level routes) becomes the bare locale.
      const newDirPath = route.dirPath === '' ? locale : `${locale}/${route.dirPath}`
      // Recompute depth from the new urlPath. Layouts at the root (depth
      // 0) become depth 1 under their locale prefix; nested routes shift
      // up by 1.
      const newDepth = newUrlPath === '/' ? 0 : newUrlPath.split('/').filter(Boolean).length

      expanded.push({
        ...route,
        urlPath: newUrlPath,
        dirPath: newDirPath,
        depth: newDepth,
      })
    }
  }

  return expanded
}

/**
 * Prepend `/locale` to a URL pattern. Handles three shapes:
 *   `/`         → `/de`
 *   `/about`    → `/de/about`
 *   `/users/:id` / `/blog/:slug*` → `/de/users/:id` / `/de/blog/:slug*`
 *
 * Internal helper to `expandRoutesForLocales`; not exported because the
 * public surface for path-building is `buildLocalePath` (which strips
 * existing locale prefixes — different semantics).
 */
function prefixUrlPath(urlPath: string, locale: string): string {
  if (urlPath === '/') return `/${locale}`
  return `/${locale}${urlPath}`
}

/**
 * Create a LocaleContext for use in components and loaders.
 */
export function createLocaleContext(
  locale: string,
  path: string,
  config: I18nRoutingConfig,
): LocaleContext {
  const strategy = config.strategy ?? 'prefix-except-default'

  return {
    locale,
    locales: config.locales,
    defaultLocale: config.defaultLocale,

    localePath(targetPath: string, targetLocale?: string) {
      return buildLocalePath(
        targetPath,
        targetLocale ?? locale,
        config.defaultLocale,
        strategy,
      )
    },

    alternates() {
      const { pathWithoutLocale } = extractLocaleFromPath(
        path,
        config.locales,
        config.defaultLocale,
      )

      return config.locales.map((loc) => ({
        locale: loc,
        url: buildLocalePath(pathWithoutLocale, loc, config.defaultLocale, strategy),
      }))
    },
  }
}

// ─── Reactive locale hook ───────────────────────────────────────────────────

type ActiveRouter = NonNullable<ReturnType<typeof getActiveRouter>>

/**
 * The routed locale of each router, as a computed: a navigation or a query
 * change that keeps the locale re-runs no reader. Weak, so it ends with its
 * router. Browser only: on a server a router lives for one request and nothing
 * re-runs.
 */
const routedLocales = new WeakMap<ActiveRouter, () => string>()

function routedLocale(router: ActiveRouter): string {
  const read = (): string => extractLocaleFromPath(router.currentRoute().path).locale
  if (!isClient) return read()
  let locale = routedLocales.get(router)
  if (locale === undefined) {
    // In a scope of its own: the component that happens to read first must not
    // dispose it when it unmounts.
    locale = effectScope().runInScope(() => computed(read))
    routedLocales.set(router, locale)
  }

  return locale()
}

/**
 * Read the current locale.
 *
 * With `zero({ i18n })` configured, the locale prefix of the CURRENT URL
 * (the router's current route, else `location.pathname`), which gives dev
 * and production SSR, SSG and the hydrating client the same answer; without
 * it, the module signal. Reactive on the client: a reader re-runs only when the
 * locale changes, not on every navigation.
 *
 * Not for a route loader: it runs before its page, so in the browser this is
 * still the locale of the page being left. Use `extractLocaleFromPath(ctx.path)`.
 *
 * @example
 * ```tsx
 * const locale = useLocale() // "en", "de", etc.
 * ```
 */
export function useLocale(): string {
  // The URL is the source of truth once the i18n config is known (registered
  // by the generated routes module on BOTH server and client). Reading the
  // router's current route is tracked, so a reactive caller re-runs on a
  // locale navigation — and SSR, SSG and the hydrating client all compute the
  // same value from the same path (no hydration mismatch).
  const config = registeredI18nConfig()
  if (config) {
    if (process.env.NODE_ENV !== 'production') warnLocaleReadOutsidePage()
    const router = getActiveRouter()
    if (router) return routedLocale(router)
    if (isClient) return extractLocaleFromPath(currentPath()).locale
  }

  return localeSignal()
}

/**
 * Switch the active locale to `tag`, one of the configured `zero({ i18n })`
 * locales (matched case-insensitively, so `'DE'` is `'de'`). In the browser it
 * navigates to the same page under the new locale, keeping the deploy `base`,
 * the query string and the hash, and once that page is there it stores the
 * choice in the locale cookie (which the site-root negotiation reads before
 * `Accept-Language`). On a page with no router (an islands-only page) it stores
 * the choice and loads the localized page.
 *
 * The promise resolves when the navigation settles. One that a guard refuses or
 * that fails (it is reported) resolves too, and then nothing has changed: not
 * the page, not the cookie. When a newer navigation replaces it, the page that
 * arrives decides: one in the new locale (a quick click on a link there) stores
 * the choice, any other does not. It rejects only
 * for a wrong call: a tag that is not configured, or no `zero({ i18n })`.
 *
 * Only a configured locale is ever written to the cookie or the URL: any other
 * tag rejects with a `[Pyreon]` error. The call itself never throws.
 *
 * On a server it does nothing (with a development warning): the routed URL is
 * the locale there, so redirect to `localePath(path, tag)` instead.
 *
 * @example
 * <button onClick={() => switchLocale('de')}>Deutsch</button>
 */
export async function switchLocale(tag: string): Promise<void> {
  // First, so a call on a server never rejects: an unhandled rejection ends a Node process.
  if (!isClient) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        '[Pyreon] switchLocale() does nothing on the server: the routed URL decides the locale of a request. Redirect to the localized path instead (buildLocalePath).',
      )
    }

    return
  }
  const config = registeredI18nConfig()
  if (config === undefined) {
    throw new Error(
      '[Pyreon] switchLocale() needs i18n routing: add `i18n: { locales, defaultLocale }` to zero() in vite.config.',
    )
  }
  const resolved = configuredLocale(tag, config)
  const router = getActiveRouter()
  // Router paths never carry the base; window.location.pathname does.
  const path = localeSwitchPath(resolved, config, router ? router.currentRoute().path : currentPath())
  if (!router) {
    storeLocale(resolved, config)

    return loadPath(path)
  }
  // The first page that arrives from here on decides, once: this navigation's, or the one of a newer
  // navigation that replaced it. After a refused one the visitor is where they were, and so is their stored choice.
  let waiting = true
  const arrive = (at: string): void => {
    if (waiting && extractLocaleFromPath(at).locale === resolved) storeLocale(resolved, config)
    stop()
  }
  // Not the page where the visitor is, which may be the first one and show only now.
  const here = router.currentRoute().path
  const leave = router.afterEach((to) => to.path !== here && arrive(to.path))
  const stop = (): void => {
    waiting = false
    leave()
  }
  try {
    const result = await router.push(path)
    // Already on that page: no hook runs.
    if (result === 'committed') arrive(router.currentRoute().path)
    else if (result !== 'superseded') stop()
  } catch (err) {
    stop()
    reportNavigationFailure(router, err, path)
  }
}

/**
 * The routed locale as a signal: reading it is `useLocale()` (the URL's
 * locale prefix: per request on the server, reactive on the client), and
 * writing it (`set` / `update`) is `switchLocale(tag)`. With `zero({ i18n })`
 * zero provides it at the app root as the app's locale source and writes
 * `<html lang dir>` from it, so `@pyreon/format`, `@pyreon/time` and
 * `@pyreon/calendar` follow the URL. Bind an i18n instance to it, and
 * `i18n.locale` IS this signal:
 *
 * @example
 * // src/i18n.ts: module level is safe, every component reads the URL of its own request
 * export const i18n = createI18n({ locale: routeLocale, messages, fallbackLocale: 'en' })
 * i18n.locale.set('de') // switchLocale('de'): navigates to the /de/ URL
 */
export const routeLocale: Signal<string> = /* @__PURE__ */ createRouteLocale()

function createRouteLocale(): Signal<string> {
  const read = (): string => useLocale()
  const peek = (): string => runUntracked(read)
  // An unconfigured tag rejects with switchLocale's [Pyreon] error (an unhandled rejection: visible, never silent).
  const write = (tag: string): void => {
    void switchLocale(tag)
  }
  // A listener for every LATER change of the routed locale (not the current value).
  const onChange = (listener: () => void): (() => void) => {
    let first = true
    const e = effect(() => {
      read()
      if (first) first = false
      else runUntracked(listener)
    })

    return () => e.dispose()
  }
  const facade = read as Signal<string>
  facade.peek = peek
  facade.set = write
  facade.update = (fn) => write(fn(peek()))
  // The URL owns the value: there is nothing of this signal's own to force.
  facade.trigger = () => {}
  facade.subscribe = onChange
  facade.direct = onChange
  facade.debug = () => ({ name: facade.label, value: peek(), subscriberCount: 0 })
  facade.label = 'routeLocale'
  Object.defineProperty(facade, '_v', { get: peek, configurable: true })

  return facade
}
