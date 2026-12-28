// ─── i18n-locale-path.ts ───────────────────────────────────────────────────
//
// Internal: the locale a URL names, and the URL of a page in another locale.
// Imports no router: an islands-only page starts neither, and
// reads its locale through `island-locale.ts` with only this module.
// `i18n-routing.ts` re-exports the two public helpers.

import { matchLocale } from './i18n-locale-guards'
import type { I18nRoutingConfig } from './i18n-routing'
import { registeredI18nConfig } from './i18n-routing-state'

/**
 * The locale a path names, in its configured spelling (the default locale when
 * its first segment is not one), and the path without that segment. A trailing
 * slash is kept. With only `path`, the locales are those of `zero({ i18n })`.
 *
 * In a route loader this is THE way to get the locale: a loader runs before its
 * page, outside every component, so `useLocale()` cannot answer for it.
 *
 * @example
 * export const loader = async ({ path }: LoaderContext) => {
 *   const { locale } = extractLocaleFromPath(path)
 *   await i18n.loadNamespace('shop', locale)
 *
 *   return null
 * }
 */
export function extractLocaleFromPath(path: string): { locale: string; pathWithoutLocale: string }
export function extractLocaleFromPath(
  path: string,
  locales: string[],
  defaultLocale: string,
): { locale: string; pathWithoutLocale: string }
export function extractLocaleFromPath(
  path: string,
  locales?: string[],
  defaultLocale?: string,
): { locale: string; pathWithoutLocale: string } {
  if (locales === undefined || defaultLocale === undefined) {
    const config = registeredI18nConfig()
    if (config === undefined) {
      throw new Error(
        '[Pyreon] extractLocaleFromPath(path) needs i18n routing: add `i18n: { locales, defaultLocale }` to zero() in vite.config, or pass the locales and the default locale.',
      )
    }

    return extractLocaleFromPath(path, config.locales, config.defaultLocale)
  }
  const segments = path.split('/').filter(Boolean)
  const hit = matchLocale(segments[0], locales)

  if (hit) {
    const rest = segments.slice(1).join('/')

    return { locale: hit, pathWithoutLocale: rest === '' ? '/' : `/${rest}${path.endsWith('/') ? '/' : ''}` }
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

declare const __ZERO_BASE__: string

function routeBase(): string {
  const base = typeof __ZERO_BASE__ !== 'undefined' ? __ZERO_BASE__ : '/'
  let end = base.length
  while (end > 0 && base.charCodeAt(end - 1) === 47) end--

  return base.slice(0, end)
}

function stripBase(pathname: string): string {
  const base = routeBase()
  if (!base) return pathname
  if (pathname === base) return '/'

  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname
}

/** The path of the page in the browser, without the deploy base. */
export function currentPath(): string {
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- client-only: every caller checked isClient or runs on an island
  return stripBase(window.location.pathname)
}

/** `tag` in its configured spelling; a `[Pyreon]` error for a tag that is not configured. */
export function configuredLocale(tag: string, config: I18nRoutingConfig): string {
  const resolved = matchLocale(tag, config.locales)
  if (resolved === undefined) {
    throw new Error(
      `[Pyreon] switchLocale(${JSON.stringify(tag)}): not one of the configured locales (${config.locales.join(', ')}). Pass a locale from zero({ i18n: { locales } }).`,
    )
  }

  return resolved
}

/**
 * Store the visitor's choice in the locale cookie. `locale` must be a configured
 * one (`configuredLocale`): it is written as it is.
 */
export function storeLocale(locale: string, config: I18nRoutingConfig): void {
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- client-only: `switchLocale` returns before this on a server
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- client-only, as above
  document.cookie = `${config.cookieName ?? 'locale'}=${encodeURIComponent(locale)}; path=/; max-age=31536000; SameSite=Lax${secure}`
}

/**
 * `current` (a path without the base) under `locale`, with the page's query and
 * hash. The result ends in a slash exactly when `current` does (`/` itself
 * aside). `locale` must be a configured one, as for `storeLocale`.
 */
export function localeSwitchPath(locale: string, config: I18nRoutingConfig, current: string): string {
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- client-only: `switchLocale` returns before this on a server
  const { search, hash } = window.location
  const { pathWithoutLocale } = extractLocaleFromPath(current, config.locales, config.defaultLocale)
  let path = buildLocalePath(pathWithoutLocale, locale, config.defaultLocale, config.strategy ?? 'prefix-except-default')
  // The root page of a locale: `/de/` becomes `/cs/`, never `/cs`.
  if (current !== '/' && current.endsWith('/') && !path.endsWith('/')) path += '/'

  // One leading slash: a path like `//host/x` must stay a path on this site, never become a protocol-relative URL.
  return path.replace(/^\/{2,}/, '/') + search + hash
}

/** Load `path` (without the base) as a document: a page with no router cannot navigate in place. */
export function loadPath(path: string): void {
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- client-only: `switchLocale` returns before this on a server
  const { pathname, search, hash } = window.location
  const target = routeBase() + path
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- client-only, as above
  if (target !== pathname + search + hash) window.location.assign(target)
}
