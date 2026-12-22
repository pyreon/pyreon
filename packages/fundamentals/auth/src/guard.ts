import { AuthError } from './oidc'

export interface GuardOptions<S> {
  /**
   * The current session, or null when signed out. Synchronous: when finding it takes an `await`
   * (`verifySession` does), await it first and return the result here. A Promise is a type error,
   * and the guard throws on one.
   */
  session: () => (S & { then?: never }) | null
  /** Where to send signed-out users. */
  loginPath: string
  /** Optional authorization check beyond "signed in". Only `true` lets the user through. Synchronous. */
  allow?: (session: S) => boolean
}

export type GuardResult = true | { redirect: string }

// C0 controls + DEL, and the backslash browsers treat as a slash. The URL parser
// strips tab/CR/LF ANYWHERE in the input before parsing, so "/\t/evil.example"
// passes a `startsWith('//')` check and is then followed as "//evil.example".
function hasUnsafeReturnChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c <= 0x1f || c === 0x7f || c === 0x5c /* \ */) return true
  }

  return false
}
const ORIGIN_PROBE = 'https://return-to.invalid'

/** Decode percent-escapes until stable (a proxy or router may decode more than once); null if malformed. */
function decodeFully(path: string): string | null {
  let cur = path
  for (let i = 0; i < 3; i++) {
    let next: string
    try {
      next = decodeURIComponent(cur)
    } catch {
      return null
    }
    if (next === cur) return cur
    cur = next
  }

  // Still changing after three rounds: more layers of encoding than any honest link carries.
  try {
    return decodeURIComponent(cur) === cur ? cur : null
  } catch {
    return null
  }
}

/** The path as a server that strips `;` path parameters (Tomcat, Jetty) routes it. */
const withoutPathParams = (path: string): string => path.replace(/;[^/]*/g, '')

/**
 * Only same-origin relative paths may round-trip as `returnTo` (open-redirect guard).
 * A value is accepted only if it starts with a single `/`, contains no control
 * characters or backslashes, resolves to the same origin under the WHATWG URL
 * parser (the parser browsers use), AND its resolved path does not start with `//`
 * — before or after percent-decoding — because `/a/../..//evil` resolves to `//evil`,
 * and a protocol-relative `Location: //evil` (or a decoding proxy turning `%2F%2F`
 * into `//`) leaves the site. Returns the normalised path (dot segments resolved).
 */
export function safeReturnTo(value: string | null | undefined, fallback = '/'): string {
  if (!value || value[0] !== '/' || value[1] === '/' || hasUnsafeReturnChar(value)) return fallback
  let u: URL
  try {
    u = new URL(value, ORIGIN_PROBE)
  } catch {
    return fallback
  }
  if (offSite(u.pathname)) return fallback
  const decoded = decodeFully(u.pathname)
  if (decoded === null || decoded.startsWith('//') || hasUnsafeReturnChar(decoded)) return fallback
  // Every way a hop on the way may read the path: decoded (`/%2e%2e/%2fevil`), and with `;` path
  // parameters stripped (`/a/..;/..;//evil` is `/a/../..//evil` to Tomcat), each with dot
  // segments resolved again.
  for (const p of [decoded, withoutPathParams(u.pathname), withoutPathParams(decoded)]) {
    if (p.startsWith('//') || offSite(p)) return fallback
  }

  return u.pathname + u.search + u.hash
}

/** True when `path` resolves off this origin or to a protocol-relative `//host` path. */
function offSite(path: string): boolean {
  try {
    const r = new URL(path, ORIGIN_PROBE)

    return r.origin !== ORIGIN_PROBE || r.pathname.startsWith('//')
  } catch {
    return true
  }
}

/** `value`, unless it is a Promise: a guard answers now, and a pending answer is not a yes. */
function settled<T>(value: T, option: string): T {
  if (typeof (value as { then?: unknown } | null | undefined)?.then !== 'function') return value
  // The promise is dropped here, so a rejection must not surface as an unhandled one.
  Promise.resolve(value).catch(() => {})
  throw new AuthError(
    'async_guard',
    `createGuard is synchronous, but \`${option}\` returned a Promise. Await it first and return the result: const user = await currentUser(); createGuard({ session: () => user, … })`,
  )
}

/**
 * Framework-neutral guard: returns `true` or a redirect target carrying a safe `returnTo`. `true`
 * only for a session that `allow`, when given, answers with exactly `true`. Throws when `session`
 * or `allow` returns a Promise.
 */
export function createGuard<S>(opts: GuardOptions<S>): (path: string) => GuardResult {
  return (path) => {
    const s = settled(opts.session(), 'session')
    if (s && (opts.allow === undefined || settled(opts.allow(s), 'allow') === true)) return true
    const to = safeReturnTo(path)
    const sep = opts.loginPath.includes('?') ? '&' : '?'

    return { redirect: `${opts.loginPath}${sep}returnTo=${encodeURIComponent(to)}` }
  }
}
