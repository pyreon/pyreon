/**
 * The active locale and time zone.
 *
 * Carried over from `@pyreon/format`'s reactive entry (same validation, same request isolation), so that package can
 * re-export these functions.
 *
 * Resolution order for the locale: explicit `options.locale` → the nearest locale source (`provideLocaleSource` in
 * `@pyreon/core`, which `provideLocale` here, an `<I18nProvider>` and zero's i18n routing all provide; owner-based
 * context on the client, request-scoped on the server) → the app default set by `setLocale` → the page's `<html lang>`
 * (client only) → `navigator.language` on the client / the runtime default on the server. The time
 * zone follows the same order with `setTimeZone` / `provideTimeZone`, ending at the runtime zone.
 *
 * The app default is a signal, so a formatter read inside an effect, computed or JSX accessor re-runs when it changes.
 * The provided value is an accessor, so a signal-backed provider is tracked as well.
 *
 * Per-request isolation: nothing here is written during a render. The app default is client-only (`setLocale` is a
 * warned no-op on the server) and the provided source lives in the request-scoped context stack, so one request's
 * locale is never visible to another.
 */
import { provideLocaleSource, useLocaleSource } from '@pyreon/core'
import { getContextOwner, isServer, signal } from '@pyreon/reactivity'
import { _resetWarnings, programmerError, quote, warnOnce } from './warn'

const appLocale = /* @__PURE__ */ signal<string | undefined>(undefined)
const appZone = /* @__PURE__ */ signal<string | undefined>(undefined)

let runtimeLocale: string | undefined
let runtimeZone: string | undefined

/**
 * What the runtime itself would use: `undefined` as the locale is the explicit
 * way to ask for the default (the server's on the server, the browser's in the
 * browser). That difference is the documented hydration caveat, which is why an
 * app should pass or provide a locale on both sides.
 */
function runtimeResolved(): Intl.ResolvedDateTimeFormatOptions {
  return new Intl.DateTimeFormat(undefined, {}).resolvedOptions()
}

function runtimeDefaultLocale(): string {
  if (runtimeLocale === undefined) {
    runtimeLocale =
      !isServer && typeof navigator !== 'undefined' && typeof navigator.language === 'string' && navigator.language !== ''
        ? navigator.language
        : runtimeResolved().locale
  }

  return runtimeLocale
}

function runtimeDefaultZone(): string {
  return (runtimeZone ??= runtimeResolved().timeZone)
}

/** Test hook: forget the memoized runtime defaults, the app defaults and the printed warnings. */
export function resetLocaleState(): void {
  _resetWarnings()
  runtimeLocale = undefined
  runtimeZone = undefined
  appLocale.set(undefined)
  appZone.set(undefined)
}

let lastLang = ''
let lastCanonical: string | undefined

/**
 * The page's declared language: `<html lang>` as a canonical BCP 47 tag, or
 * `undefined` on the server, when it is absent, or when it is not a valid tag
 * (never an exception). The default for a reader with no provided source (an
 * island root): the server wrote that attribute, so the server and the
 * hydrating client agree on it, where `navigator.language` would not.
 * Memoised on the attribute's value, so a later change is seen.
 */
export function documentLocale(): string | undefined {
  if (isServer) return undefined
  const lang = document.documentElement.lang
  if (lang === '') return undefined
  if (lang !== lastLang) {
    lastLang = lang
    try {
      lastCanonical = Intl.getCanonicalLocales(lang)[0]
    } catch {
      lastCanonical = undefined
    }
  }

  return lastCanonical
}

/**
 * The active locale (a reactive read): the nearest provided locale source, then the app default from `setLocale`, then the page's `<html lang>` (client), then `navigator.language` (client) or the runtime default (server).
 *
 * @example setLocale('cs'); locale() // => 'cs'
 */
export function locale(): string {
  const provided = useLocaleSource()?.locale
  if (provided !== undefined) return provided()
  const app = appLocale()
  if (app !== undefined) return app

  return documentLocale() ?? runtimeDefaultLocale()
}

/**
 * The active zone as a formatter argument: `''` means "the runtime zone" (what `Intl` uses when told nothing), so the hot path never builds a name.
 *
 * @example setTimeZone('UTC'); activeZone() // => 'UTC'
 */
export function activeZone(): string {
  const provided = useLocaleSource()?.timeZone
  if (provided !== undefined) return provided()

  return appZone() ?? ''
}

/**
 * The active IANA time zone (a reactive read).
 *
 * @example setTimeZone('Asia/Tokyo'); timeZone() // => 'Asia/Tokyo'
 */
export function timeZone(): string {
  const z = activeZone()
  return z !== '' ? z : runtimeDefaultZone()
}

function canonicalLocale(tag: string, fn: string): string {
  try {
    const [canonical] = Intl.getCanonicalLocales(tag)
    if (canonical !== undefined) return canonical
  } catch {
    // fall through to the error below
  }
  throw programmerError(fn, `${quote(tag)} is not a valid BCP 47 locale tag. Use a tag such as "en-US" or "cs" (underscores are not valid).`)
}

function checkedZone(zone: string, fn: string): string {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: zone })
    return zone
  } catch {
    throw programmerError(fn, `${quote(zone)} is not an IANA time zone name. Use a name such as "Europe/Prague", "America/Los_Angeles" or "UTC".`)
  }
}

/**
 * Set the app-level default locale (client). A malformed tag throws a `[Pyreon]` error. On the server this is a no-op with a dev warning: use `provideLocale`.
 * A provided locale source (an `<I18nProvider>`, zero's i18n routing, `provideLocale`) wins over this default; to change the locale under one, call its
 * `useLocaleSource()?.switchTo?.(tag)`.
 *
 * @example setLocale('de-de'); locale() // => 'de-DE'
 */
export function setLocale(tag: string): void {
  if (isServer) {
    if (process.env.NODE_ENV !== 'production') warnOnce('setLocale:server', '[Pyreon] setLocale() does nothing on the server (one process serves many requests). Call provideLocale() in the root component instead.')
    return
  }
  appLocale.set(canonicalLocale(tag, 'setLocale'))
}

/**
 * Set the app-level default time zone (client). An unknown zone throws a `[Pyreon]` error. On the server this is a no-op with a dev warning: use `provideTimeZone`.
 *
 * @example setTimeZone('Europe/Prague'); timeZone() // => 'Europe/Prague'
 */
export function setTimeZone(zone: string): void {
  if (isServer) {
    if (process.env.NODE_ENV !== 'production') warnOnce('setTimeZone:server', '[Pyreon] setTimeZone() does nothing on the server (one process serves many requests). Call provideTimeZone() in the root component instead.')
    return
  }
  appZone.set(checkedZone(zone, 'setTimeZone'))
}

function constant(value: string): () => string {
  return () => value
}

function warnOutsideComponent(fn: string): void {
  if (process.env.NODE_ENV !== 'production') {
    if (isServer || getContextOwner() !== null) return
    const alternative = fn === 'provideLocale' ? 'setLocale' : 'setTimeZone'
    warnOnce(
      `${fn}:outside`,
      `[Pyreon] ${fn}() was called outside a component, so it applies to the whole page for good. Call it in a component's setup to scope a subtree, or use ${alternative}() for the app default.`,
    )
  }
}

/**
 * Scope a subtree to a locale: a tag, or an accessor that is tracked. Call it in a component's setup. It provides a
 * locale source (`provideLocaleSource` in `@pyreon/core`) carrying only the locale: the outer source's time zone is
 * kept, its direction, switcher and messages are not (they describe the outer locale).
 *
 * @example typeof provideLocale // => 'function'
 */
export function provideLocale(tag: string | (() => string)): void {
  warnOutsideComponent('provideLocale')
  const value = typeof tag === 'function' ? tag : constant(canonicalLocale(tag, 'provideLocale'))
  provideLocaleSource({ locale: value })
}

/**
 * Scope a subtree to a time zone: a name, or an accessor that is tracked. Call it in a component's setup.
 *
 * @example typeof provideTimeZone // => 'function'
 */
export function provideTimeZone(zone: string | (() => string)): void {
  warnOutsideComponent('provideTimeZone')
  const value = typeof zone === 'function' ? zone : constant(checkedZone(zone, 'provideTimeZone'))
  provideLocaleSource({ timeZone: value })
}
