/**
 * The active locale and time zone.
 *
 * Carried over from `@pyreon/format`'s reactive entry (same validation, same request isolation), so that package can
 * re-export these functions.
 *
 * Resolution order for the locale: explicit `options.locale` → the nearest locale source (`provideLocaleSource` in
 * `@pyreon/core`, which `provideLocale` here, an `<I18nProvider>` and zero's i18n routing call; owner-based context on the client, request-scoped on the server) → the app default set by `setLocale` →
 * `navigator.language` on the client / the runtime default on the server. The time zone follows the same order with `setTimeZone` / `provideTimeZone`, ending at the runtime zone.
 *
 * The app default is a signal, so a formatter read inside an effect, computed or JSX accessor re-runs when it changes.
 * The provided value is an accessor, so a signal-backed provider is tracked as well.
 *
 * Per-request isolation: nothing here is written during a render. The app default is client-only (`setLocale` is a
 * warned no-op on the server) and the provided source lives in the request-scoped context stack, so one request's
 * locale is never visible to another.
 */
import { provideLocaleSource, useLocaleSource } from '@pyreon/core'
import { _missingLocale } from '@pyreon/core/internal'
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

/**
 * The active locale (a reactive read): the nearest provided locale source, then the app default from `setLocale`, then `navigator.language` (client) or the runtime default (server).
 *
 * @example setLocale('cs'); locale() // => 'cs'
 */
export function locale(): string {
  const provided = useLocaleSource()?.locale
  if (provided !== undefined) return provided()
  if (process.env.NODE_ENV !== 'production') _missingLocale.report?.()

  return appLocale() ?? runtimeDefaultLocale()
}

/**
 * The active zone as a formatter argument: `''` means "the runtime zone", when neither a source nor `setTimeZone` gives one, so the hot path never builds a name. A provided zone is never `''`: core reads an empty one as `UTC`.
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
 * A provided locale source (an `<I18nProvider>`, `provideLocale`) wins over this default; to change the locale under one, change it
 * at its owner (the signal you provided, `i18n.locale.set(tag)`).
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
 * kept. Core checks the tag: a malformed one reads as `en`, with a development warning.
 *
 * @example typeof provideLocale // => 'function'
 */
export function provideLocale(tag: string | (() => string)): void {
  warnOutsideComponent('provideLocale')
  const value = typeof tag === 'function' ? tag : constant(tag)
  provideLocaleSource({ locale: value })
}

/**
 * Scope a subtree to a time zone: a name, or an accessor that is tracked. Call it in a component's setup. Core checks the zone:
 * an unknown or empty one reads as `UTC`, with a development warning.
 *
 * @example typeof provideTimeZone // => 'function'
 */
export function provideTimeZone(zone: string | (() => string)): void {
  warnOutsideComponent('provideTimeZone')
  const value = typeof zone === 'function' ? zone : constant(zone)
  provideLocaleSource({ timeZone: value })
}
