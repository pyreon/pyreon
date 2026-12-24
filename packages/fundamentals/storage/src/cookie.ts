import { signal } from '@pyreon/reactivity'
import { _ownRequestSource, type UserDataEntry } from '@pyreon/reactivity/internal'
import { addSignal, getEntry, hasEnded, releaseWithOwner, retainEntry, warnIfOptionsDiffer } from './registry'
import type { CookieOptions, StorageSignal } from './types'
import { forgetElsewhere, isLeftCookie, mayReadElsewhere, storeElsewhere } from './user-data'
import { attempt, deserialize, isBrowser, serialize } from './utils'

// ─── Server-side cookie source ───────────────────────────────────────────────

// On the server, `useCookie` reads the `Cookie` header of the ACTIVE request:
// `@pyreon/runtime-server` publishes `__PYREON_CURRENT_REQUEST__`, answered from
// the request's async context (a `createHandler` / zero request, or
// `runWithRequestContext(fn, { request })`). Concurrent requests each read
// their own; nothing per request is stored here (#5068). This package is
// client-safe, so it reads the hook instead of importing the renderer.
//
// The one module slot left is a custom host's ACCESSOR (`setCookieSource`),
// set once at startup and evaluated at every read, so it too resolves per
// request. A plain string slot is gone: written per request, it was one value
// for every request in flight, so one visitor's render could read another
// visitor's cookies.
//
// The registry that caches cookie signals per key is per request as well
// (`registry.ts`), so each request reads its source afresh.
let serverCookieSource: (() => string | null | undefined) | null = null

type CurrentRequestReader = () => { headers: { get(name: string): string | null } } | undefined

/**
 * Tell `useCookie` how to read cookies during SSR on a custom server, as an
 * ACCESSOR evaluated at each cookie read (so it must resolve the CURRENT
 * request's `Cookie` header, e.g. from your own `AsyncLocalStorage`), or
 * `null` to clear. Call it once at startup.
 *
 * Not needed under `@pyreon/server`'s `createHandler`, `@pyreon/zero`, or a
 * render inside `runWithRequestContext(fn, { request })`: `useCookie` reads
 * the active request's `Cookie` header by itself. An accessor set here takes
 * precedence over it.
 *
 * A string is refused (it threw before it could leak): one module-wide string
 * is shared by every request in flight, so a server handling concurrent
 * requests rendered one visitor's cookies for another.
 *
 * @example
 * ```ts
 * // A custom server with its own request context:
 * setCookieSource(() => requestStore.getStore()?.headers.get('cookie') ?? '')
 * ```
 */
export function setCookieSource(source: (() => string | null | undefined) | null): void {
  if (source !== null && typeof source !== 'function') {
    throw new TypeError(
      process.env.NODE_ENV !== 'production'
        ? '[Pyreon] setCookieSource() takes an accessor or null, not a string: one string is shared by every ' +
            "request in flight, so concurrent renders read each other's cookies. Under createHandler, @pyreon/zero " +
            'or runWithRequestContext(fn, { request }), remove the call: useCookie reads the current request by itself. ' +
            "On a custom server, pass an accessor that returns the CURRENT request's Cookie header."
        : '[Pyreon] setCookieSource() takes an accessor or null, not a string',
    )
  }
  serverCookieSource = source === null ? null : _ownRequestSource(source)
}

// ─── Cookie parsing ──────────────────────────────────────────────────────────

const isBlank = (char: string | undefined): boolean => char === ' ' || char === '\t'

/**
 * `text` without the spaces and tabs around it: what a browser strips from a
 * cookie's name and value. `trim()` strips more (a no-break space, a vertical
 * tab), and to the browser those are part of the name.
 */
function stripBlanks(text: string): string {
  let start = 0
  let end = text.length
  while (isBlank(text[start])) start++
  while (end > start && isBlank(text[end - 1])) end--

  return text.slice(start, end)
}

/**
 * `text` decoded, or as it is when it holds a malformed percent-escape (a bare
 * `%`, or `%` not followed by two hex digits), which `decodeURIComponent`
 * refuses. `document.cookie` mixes in cookies set by ANY code on the origin
 * (third-party scripts, a server reflecting user input un-encoded,
 * subdomains), so one bad entry must not break every cookie read app-wide.
 */
function decode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/**
 * Whether the cookie `name` is the one `useCookie(key)` writes. `writeCookie`
 * URI-encodes the name as well as the value, so it is decoded here — otherwise
 * a key with a space, `;`, `=` or any non-ASCII character is never found again.
 *
 * A start like `__Host-` counts only as written: to the browser
 * `%5F%5FHost-sid` is another cookie than `__Host-sid`. Encoding leaves these
 * characters alone, so every key still finds its own cookie.
 */
function isNameOf(name: string, key: string): boolean {
  return decode(name) === key && name.startsWith(/^__[\w-]*/.exec(key)?.[0] ?? '')
}

function getCookieString(): string {
  if (isBrowser()) return document.cookie
  // Asked even when an accessor answers: read during a page render, it marks
  // the request per-visitor, so a page built from a visitor's cookies is
  // never stored by ISR or a shared cache and served to someone else.
  const read: unknown = (globalThis as { __PYREON_CURRENT_REQUEST__?: unknown }).__PYREON_CURRENT_REQUEST__
  const request = typeof read === 'function' ? (read as CurrentRequestReader)() : undefined
  if (serverCookieSource !== null) return serverCookieSource() ?? ''

  return request?.headers.get('cookie') ?? ''
}

/** The value of the cookie as the browser gives it, undecoded. */
function readCookie(key: string): string | null {
  let cookieString: string
  try {
    cookieString = getCookieString()
  } catch {
    // `document.cookie` throws `SecurityError` in a sandboxed or cookie-averse
    // document. No cookie can be read there: the default applies.
    return null
  }

  // The first match: with several cookies of one name, the browser sends the
  // more specific one (longer path) first.
  for (const pair of cookieString.split(';')) {
    const eqIndex = pair.indexOf('=')
    if (eqIndex > 0 && isNameOf(stripBlanks(pair.slice(0, eqIndex)), key)) return stripBlanks(pair.slice(eqIndex + 1))
  }

  return null
}

// ─── Cookie writing ──────────────────────────────────────────────────────────

// Browsers drop a cookie whose name + value exceeds ~4096 bytes — silently.
const COOKIE_SIZE_LIMIT = 4096

function isHttpsPage(): boolean {
  return globalThis.location?.protocol === 'https:'
}

/** How `resetScope()` finds the cookie: a browser deletes it only with the path and domain it was set with. */
function noteOf<T>(key: string, { path = '/', domain }: CookieOptions<T>): UserDataEntry {
  const name = encodeURIComponent(key)

  return domain ? ['cookie', name, path, domain] : ['cookie', name, path]
}

/** Whether the cookie is of the user of this page. One of an earlier user is deleted. */
function isOwn<T>(key: string, raw: string, options: CookieOptions<T>): boolean {
  const remove = (): boolean => {
    deleteCookie(key, options)

    return readCookie(key) !== raw
  }

  return !isLeftCookie(encodeURIComponent(key), raw, options, remove) && mayReadElsewhere(noteOf(key, options), options, remove)
}

function writeCookie<T>(key: string, value: T, options: CookieOptions<T>): void {
  if (!isBrowser()) {
    // Nothing can reach the response from here: a server-side `.set()` updates
    // the signal for this render and nothing else. Say so once, in dev.
    if (process.env.NODE_ENV !== 'production') {
      warnOnce(
        `server-set:${key}`,
        `[Pyreon] useCookie("${key}").set() ran on the server. It updates the signal for this render only — no Set-Cookie header is sent. Set the cookie in your server response (or from the client) to persist it.`,
      )
    }
    return
  }

  const serialized = serialize(value, options)
  const pair = `${encodeURIComponent(key)}=${encodeURIComponent(serialized)}`
  let cookie = pair

  if (options.maxAge !== undefined) {
    cookie += `; max-age=${options.maxAge}`
  }
  if (options.expires) {
    cookie += `; expires=${options.expires.toUTCString()}`
  }
  cookie += `; path=${options.path ?? '/'}`
  if (options.domain) {
    cookie += `; domain=${options.domain}`
  }
  const sameSite = options.sameSite ?? 'lax'
  // Default: secure on an https page (a cookie set there should never travel
  // over plain http), and ALWAYS for `sameSite: 'none'`, which browsers reject
  // outright without `secure`. An explicit `secure` still wins.
  const secure = options.secure ?? (sameSite === 'none' || isHttpsPage())
  if (secure) {
    cookie += '; secure'
  }
  cookie += `; samesite=${sameSite}`

  if (process.env.NODE_ENV !== 'production') {
    if (sameSite === 'none' && !secure) {
      warnOnce(
        `none-insecure:${key}`,
        `[Pyreon] useCookie("${key}"): sameSite: 'none' with secure: false — browsers reject this cookie, so it is never stored. Drop \`secure: false\` (it defaults to true for sameSite 'none') or pick another sameSite.`,
      )
    }
    if (pair.length > COOKIE_SIZE_LIMIT) {
      warnOnce(
        `size:${key}`,
        `[Pyreon] useCookie("${key}"): the encoded cookie is ${pair.length} bytes, over the ~${COOKIE_SIZE_LIMIT}-byte browser limit — browsers silently drop it. Store large values with useIndexedDB or useStorage instead.`,
      )
    }
  }

  storeElsewhere(
    noteOf(key, options),
    options,
    () => {
      document.cookie = cookie
      verifyStored(key, pair, options)
    },
    () => deleteCookie(key, options),
  )
}

// `document.cookie = …` never throws when the browser REFUSES a cookie: one
// over the ~4 KB limit, `sameSite: 'none'` without `secure`, `secure` on an
// insecure page, a `domain` the page may not set. The cookie is silently not
// stored, and reads go on returning the OLD value. Read it back and report the
// refusal through `onError` like every other failed write (#4812). Skipped when
// the write is a deletion (expiry in the past) or the cookie is not visible
// from this page (`path` not a prefix of the current path), where reading it
// back proves nothing.
function verifyStored<T>(key: string, pair: string, options: CookieOptions<T>): void {
  if (options.maxAge !== undefined && options.maxAge <= 0) return
  if (options.expires && options.expires.getTime() <= Date.now()) return
  const path = options.path ?? '/'
  const here = globalThis.location?.pathname ?? '/'
  if (path !== '/' && here !== path && !here.startsWith(path.endsWith('/') ? path : `${path}/`)) return
  const stored = getCookieString()
    .split(';')
    .some((part) => stripBlanks(part) === pair)
  if (stored) return
  throw new Error(
    process.env.NODE_ENV !== 'production'
      ? `[Pyreon] useCookie("${key}"): the browser did not store the cookie (over the ~${COOKIE_SIZE_LIMIT}-byte limit, \`sameSite: 'none'\` without \`secure\`, \`secure\` on an http page, or a \`domain\` this page may not set). Reads keep returning the previously stored value. Store large values with useIndexedDB or useStorage.`
      : `[Pyreon] useCookie("${key}"): the browser did not store the cookie`,
  )
}

// Dev-only, once per message id. Bounded by (keys × 3 kinds).
const warned = new Set<string>()
function warnOnce(id: string, message: string): void {
  if (process.env.NODE_ENV === 'production') return
  if (warned.has(id)) return
  warned.add(id)
  // oxlint-disable-next-line no-console
  console.warn(message)
}

/** Test-only: forget which cookie warnings were already shown. */
export function _resetCookieWarnings(): void {
  warned.clear()
}

function deleteCookie<T>(key: string, options: CookieOptions<T>): void {
  /* v8 ignore next — SSR/isBrowser guard */
  if (!isBrowser()) return

  let cookie = `${encodeURIComponent(key)}=; max-age=-1`
  cookie += `; path=${options.path ?? '/'}`
  if (options.domain) {
    cookie += `; domain=${options.domain}`
  }
  // A cookie named `__Host-…` or `__Secure-…` goes only with it.
  if (isHttpsPage()) cookie += '; secure'

  document.cookie = cookie
}

// ─── useCookie ───────────────────────────────────────────────────────────────

/**
 * Reactive signal backed by a browser cookie. On the server it reads the
 * current request's `Cookie` header (under `createHandler`, `@pyreon/zero`
 * or `runWithRequestContext(fn, { request })`; a custom host can supply an
 * accessor with `setCookieSource()`), and the signal is per request. A page
 * that reads a cookie on the server is per-visitor: it is never stored by ISR
 * or granted to a shared cache.
 *
 * @example
 * ```ts
 * const locale = useCookie('locale', 'en', {
 *   maxAge: 60 * 60 * 24 * 365, // 1 year
 *   path: '/',
 *   sameSite: 'lax',
 * })
 * locale()          // 'en'
 * locale.set('de')  // sets cookie + updates signal
 * locale.remove()   // deletes cookie, resets to default
 * ```
 */
export function useCookie<T>(
  key: string,
  defaultValue: T,
  options: CookieOptions<T> = {},
): StorageSignal<T> {
  // Every call holds one refcount on the shared per-key entry, released when
  // the calling owner scope is disposed (`releaseWithOwner`), never by
  // `.remove()`: removing the value keeps the binding alive (#4381).
  const existing = getEntry<T>('cookie', key)
  if (existing) {
    warnIfOptionsDiffer('cookie', key, existing, defaultValue, options)
    retainEntry('cookie', key)
    releaseWithOwner('cookie', key)

    return existing.signal
  }

  // Read initial value from cookie
  const raw = readCookie(key)
  const own = raw !== null && (isBrowser() ? isOwn(key, raw, options) : options.perUser === false || !hasEnded())
  const sig = signal<T>(own ? deserialize(decode(raw), defaultValue, options) : defaultValue)

  const entry = addSignal('cookie', key, sig, defaultValue, options, {
    // A cookie write the browser refuses (`document.cookie` throws in a
    // sandboxed document) must not escape `.set()` / `.remove()` after the signal
    // already moved: it goes to `onError`, like every other backend (#4812).
    write: (value) => attempt(options, () => writeCookie(key, value, options)),
    remove: () => {
      sig.set(defaultValue)
      attempt(options, () => {
        deleteCookie(key, options)
        forgetElsewhere(noteOf(key, options))
      })
    },
    applyExternal: (value) => sig.set(value),
  })
  releaseWithOwner('cookie', key)

  return entry.signal
}
