import type { LocaleSource } from '@pyreon/core'
import type { TextDirection } from '@pyreon/i18n/core'
import { localeDirection, matchLocale as matchPreferredLocale } from '@pyreon/i18n/core'
import { isClient } from '@pyreon/reactivity'
import { getActiveRouter } from '@pyreon/router'
import { localeSignal, registeredI18nConfig } from './i18n-routing-state'
import { reportNavigationFailure } from './navigation-failure'
import type { FileRoute } from './types'
import { matchLocale, validateLocale } from './i18n-locale-guards'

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
 * Extract locale from a URL path.
 * Returns { locale, pathWithoutLocale }.
 */
export function extractLocaleFromPath(
  path: string,
  locales: string[],
  defaultLocale: string,
): { locale: string; pathWithoutLocale: string } {
  const segments = path.split('/').filter(Boolean)
  const hit = matchLocale(segments[0], locales)

  if (hit) {
    return {
      locale: hit,
      pathWithoutLocale: '/' + segments.slice(1).join('/') || '/',
    }
  }

  return { locale: defaultLocale, pathWithoutLocale: path }
}

/**
 * Build a localized path.
 */
export function buildLocalePath(
  path: string,
  locale: string,
  defaultLocale: string,
  strategy: 'prefix' | 'prefix-except-default',
): string {
  const clean = path === '/' ? '' : path
  if (strategy === 'prefix-except-default' && locale === defaultLocale) {
    return path
  }

  return `/${locale}${clean}`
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


/**
 * Read the current locale.
 *
 * With `zero({ i18n })` configured, the locale prefix of the CURRENT URL
 * (the router's current route, else `location.pathname`), which gives dev
 * and production SSR, SSG and the hydrating client the same answer; without
 * it, the module signal. Reactive on the client.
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
    const router = getActiveRouter()
    if (router) {
      return extractLocaleFromPath(router.currentRoute().path, config.locales, config.defaultLocale)
        .locale
    }
    if (isClient) {
      return extractLocaleFromPath(stripBase(window.location.pathname), config.locales, config.defaultLocale)
        .locale
    }
  }

  return localeSignal()
}

declare const __ZERO_BASE__: string

function currentBase(): string {
  const base = typeof __ZERO_BASE__ !== 'undefined' ? __ZERO_BASE__ : '/'
  let end = base.length
  while (end > 0 && base.charCodeAt(end - 1) === 47) end--

  return base.slice(0, end)
}

function stripBase(pathname: string): string {
  const base = currentBase()
  if (!base) return pathname
  if (pathname === base) return '/'

  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname
}

/**
 * Switch the active locale to `tag`, one of the configured `zero({ i18n })`
 * locales (matched case-insensitively, so `'DE'` is `'de'`). In the browser it
 * stores the choice in the locale cookie (which the site-root negotiation
 * reads before `Accept-Language`) and navigates to the same page under the new
 * locale, keeping the deploy `base`, the query string and the hash. Resolves
 * when the navigation settles; a failed navigation is reported, never thrown.
 *
 * Only a configured locale is ever written to the cookie or the URL: any other
 * tag throws a `[Pyreon]` error, so a value from a form field or a URL can
 * neither inject a cookie attribute nor steer the navigation elsewhere.
 *
 * On a server it does nothing (with a development warning): the routed URL is
 * the locale there, so redirect to `localePath(path, tag)` instead.
 *
 * @example
 * <button onClick={() => switchLocale('de')}>Deutsch</button>
 */
export function switchLocale(tag: string): Promise<void> {
  const config = registeredI18nConfig()
  if (config === undefined) {
    throw new Error(
      '[Pyreon] switchLocale() needs i18n routing: add `i18n: { locales, defaultLocale }` to zero() in vite.config.',
    )
  }
  const resolved = matchLocale(tag, config.locales)
  if (resolved === undefined) {
    throw new Error(
      `[Pyreon] switchLocale(${JSON.stringify(tag)}): not one of the configured locales (${config.locales.join(', ')}). Pass a locale from zero({ i18n: { locales } }).`,
    )
  }
  if (!isClient) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        '[Pyreon] switchLocale() does nothing on the server: the routed URL decides the locale of a request. Redirect to the localized path instead (buildLocalePath).',
      )
    }
    return Promise.resolve()
  }

  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${config.cookieName ?? 'locale'}=${encodeURIComponent(resolved)}; path=/; max-age=31536000; SameSite=Lax${secure}`

  const strategy = config.strategy ?? 'prefix-except-default'
  const router = getActiveRouter()
  // Router paths never carry the base; window.location.pathname does.
  const current = router ? router.currentRoute().path : stripBase(window.location.pathname)
  const { pathWithoutLocale } = extractLocaleFromPath(current, config.locales, config.defaultLocale)
  // One leading slash: a path like `//host/x` must stay a path on this site, never become a protocol-relative URL.
  const newPath = buildLocalePath(pathWithoutLocale, resolved, config.defaultLocale, strategy).replace(/^\/{2,}/, '/')
  const suffix = window.location.search + window.location.hash
  if (router) {
    const path = newPath + suffix
    return router.push(path).then(
      () => undefined,
      (err: unknown) => reportNavigationFailure(router, err, path),
    )
  }
  const base = currentBase()
  window.history.pushState(null, '', `${base}${newPath}${suffix}`)
  window.dispatchEvent(new PopStateEvent('popstate'))

  return Promise.resolve()
}

/**
 * The routed locale as a locale source (`LocaleSource` from `@pyreon/core`):
 * `locale` is `useLocale()` (the URL's locale prefix: per request on the
 * server, reactive on the client), `dir` its writing direction, `switchTo`
 * `switchLocale`. With `zero({ i18n })`, zero provides it at the app root and
 * writes `<html lang dir>` from it, so `@pyreon/format`, `@pyreon/time`,
 * `@pyreon/calendar` and hooks follow the URL. Bind an i18n instance to it:
 *
 * @example
 * // src/lib/i18n.ts: module level is safe, every read is the request's URL
 * export const i18n = createI18n({ locale: routeLocale, messages, fallbackLocale: 'en' })
 */
export const routeLocale: LocaleSource & { readonly locale: () => string; readonly dir: () => TextDirection } = {
  locale: () => useLocale(),
  dir: () => localeDirection(useLocale()),
  switchTo: (tag: string) => switchLocale(tag),
}
