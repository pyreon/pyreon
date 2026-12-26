/**
 * Signed cookie sessions — `@pyreon/zero/session`.
 *
 * Stateless: the whole session lives in one HMAC-SHA256-signed cookie (Web
 * Crypto, so Node / Bun / Deno / workerd all work). Tampered, expired or
 * malformed cookies read as an EMPTY session — never an error.
 *
 * **Privacy contract.** Every answer whose handling READ or WROTE the session,
 * whoever built it, is marked `Cache-Control: private, no-store` + `Vary:
 * Cookie` (`session-answer.ts` in `@pyreon/runtime-server`). That is an unconditional
 * disqualifier in `createISRHandler`'s cacheability check (it holds even with
 * a custom `cacheKey`), so a per-user render can never enter the ISR cache or
 * a shared CDN cache. An answer with a `Cache-Control` of its own is the
 * app's decision. A request that never touches the session stays cacheable.
 *
 * **Streaming caveat.** In `mode: 'stream'` response headers leave with the
 * shell, so a session read/write that first happens inside a Suspense
 * boundary AFTER the shell flush cannot mark the response or set a cookie.
 * Touch the session in middleware or a loader (both run before the shell).
 */
import { safeRedirectLocation } from '@pyreon/router'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
// `useSession` runs in the browser too, so nothing this module imports may reach `node:`.
import { _registerFrameworkLocal, oncePerRequest, useRequestLocals } from '@pyreon/server/internal-shared'
import {
  createSigner,
  normalizeSecrets,
  privateMarker,
  readCookie,
  replaceSetCookie,
  serializeCookie,
} from './utils/signed-cookie'
import type { CookieAttributes } from './utils/signed-cookie'
import { _baseOf } from './data-request'
import { redirectStatus } from './redirect-status'
import { SIGNED_OUT_COOKIE, SIGNED_OUT_HEADER, SIGNED_OUT_HOST_COOKIE } from './signed-out-mark'
import { visitorRequest } from './visitor-request'

/** Browsers cap a cookie (name + value + attributes) at ~4096 bytes. */
const DEFAULT_MAX_BYTES = 4096

/** The longest a browser keeps a cookie: the mark waits for the next page, however late it comes. */
const MARK_MAX_AGE = 60 * 60 * 24 * 400

/** Set by zero's build (client-flags-plugin.ts): whether the client half of a sign-out is in it. */
declare const __ZERO_SESSION__: boolean | undefined

export interface SessionOptions {
  /**
   * Signing secret(s), each ≥ 32 characters. `secret[0]` signs, every entry
   * verifies — rotate by prepending a new secret and removing the oldest
   * after one `maxAge`.
   */
  secret: string | readonly string[]
  /** Cookie name. Default `'pyreon_session'`. */
  cookieName?: string
  /** Lifetime in seconds (cookie `Max-Age` AND signed expiry). Default 7 days. */
  maxAge?: number
  /**
   * Cookie attributes. Defaults: `httpOnly: true`, `sameSite: 'lax'`,
   * `path: '/'`, `secure: true` except for `http://localhost` / `127.0.0.1`
   * requests (so local dev works without TLS).
   */
  cookie?: Omit<CookieAttributes, 'maxAge'>
  /** Maximum serialized `Set-Cookie` size in bytes. Default 4096. */
  maxBytes?: number
  /**
   * The key of the session that says who is signed in. Default `'userId'`. A
   * request that leaves another value there, or none, than it came with ends
   * that user's session, and the browser clears their data (see `destroy()`).
   */
  userKey?: string | undefined
}

/** A request-scoped session. Reads are sync; writes are async (they re-sign). */
export interface Session<T extends Record<string, unknown> = Record<string, unknown>> {
  get<K extends keyof T & string>(key: K): T[K] | undefined
  has(key: keyof T & string): boolean
  /** A shallow copy of every value. */
  all(): Partial<T>
  set<K extends keyof T & string>(key: K, value: T[K]): Promise<void>
  /** Merge several keys in one signing pass. */
  update(patch: Partial<T>): Promise<void>
  unset(key: keyof T & string): Promise<void>
  /**
   * Sign the visitor out: clear every value and expire the cookie. The browser
   * then clears everything that belonged to the user (`resetScope('user')` from
   * `@pyreon/reactivity`) before it follows a redirect or shows another page.
   * So does a request that leaves another user in the session, or none, than it came with (`userKey`).
   */
  destroy(): Promise<void>
}

const SESSION_LOCAL = '__pyreonSession'
// Request → session, so loaders (which receive only `request`) can reach it.
// A WeakMap keyed by the Request object: collected with the request.
const byRequest = new WeakMap<Request, Session>()
// Session → whether its verified data is non-empty, read WITHOUT `touch()`.
const _hasData = new WeakMap<object, () => boolean>()

// `ctx.locals` reaches the page, and a key set to a value there makes the
// response per-visitor (#5012). The session object is set on every request,
// for anonymous visitors too: it counts only when it holds data. An object
// this module did not create counts.
_registerFrameworkLocal(SESSION_LOCAL, (value) => {
  const hasData = typeof value === 'object' && value !== null ? _hasData.get(value) : undefined

  return hasData === undefined || hasData()
})

function isLocalHttp(url: URL): boolean {
  return url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]')
}

/**
 * Session middleware. Register it BEFORE anything that reads the session.
 *
 * @example
 * ```ts
 * import { createServer } from '@pyreon/zero/server'
 * import { sessionMiddleware } from '@pyreon/zero/session'
 *
 * export default createServer({
 *   routes,
 *   middleware: [sessionMiddleware({ secret: process.env.SESSION_SECRET! })],
 * })
 * ```
 */
export function sessionMiddleware(options: SessionOptions): Middleware {
  if (typeof __ZERO_SESSION__ !== 'undefined' && !__ZERO_SESSION__) {
    throw new Error(
      '[Pyreon] sessionMiddleware: the build found no import of "@pyreon/zero/session" in the project, so its pages would not ' +
        "clear a user's data at sign-out. Import it in a source file of the project, not through a path the build cannot read.",
    )
  }
  const secrets = normalizeSecrets(options.secret, 'sessionMiddleware')
  const signer = createSigner(secrets, 'pyreon-session')
  const name = options.cookieName ?? 'pyreon_session'
  const maxAge = options.maxAge ?? 60 * 60 * 24 * 7
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  const userKey = options.userKey ?? 'userId'

  return oncePerRequest(async (ctx: MiddlewareContext) => {
    const raw = await signer.verify(readCookie(ctx.req, name))
    let data: Record<string, unknown> =
      raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {}
    const user = data[userKey]
    const cameEmpty = Object.keys(data).length === 0
    let destroyed = false
    /** Whether the user this request came with is gone. A sign-in that destroys the anonymous session first ends nobody's. */
    const signedOut = (): boolean =>
      user === undefined
        ? destroyed && data[userKey] === undefined && (!cameEmpty || Object.keys(data).length === 0)
        : data[userKey] !== user
    const attrs: CookieAttributes = {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: !isLocalHttp(ctx.url),
      ...options.cookie,
    }
    const touch = privateMarker(ctx)
    const commit = async (): Promise<void> => {
      touch()
      // For the page to read and take off: not `HttpOnly`, and for this host only, as its storage is.
      const { httpOnly: _httpOnly, domain: _domain, ...readable } = attrs
      const markName = attrs.secure ? SIGNED_OUT_HOST_COOKIE : SIGNED_OUT_COOKIE
      const mark = serializeCookie(markName, Date.now().toString(36), { ...readable, path: '/', maxAge: MARK_MAX_AGE })
      replaceSetCookie(ctx.headers, markName, signedOut() ? mark : undefined)
      if (signedOut()) ctx.headers.set(SIGNED_OUT_HEADER, '1')
      else ctx.headers.delete(SIGNED_OUT_HEADER)
      if (Object.keys(data).length === 0) {
        replaceSetCookie(ctx.headers, name, serializeCookie(name, '', { ...attrs, maxAge: 0 }))
        return
      }
      const cookie = serializeCookie(name, await signer.sign(data, maxAge), { ...attrs, maxAge })
      if (cookie.length > maxBytes) {
        throw new Error(
          `[Pyreon] session: the signed session cookie is ${cookie.length} bytes, over the ${maxBytes}-byte limit `
          + '(browsers drop larger cookies silently). Store an id in the session and keep the data server-side.',
        )
      }
      replaceSetCookie(ctx.headers, name, cookie)
    }
    const session: Session = {
      get: (k) => (touch(), data[k]),
      has: (k) => (touch(), Object.hasOwn(data, k)),
      all: () => (touch(), { ...data }),
      async set(k, v) {
        data = { ...data, [k]: v }
        await commit()
      },
      async update(patch) {
        data = { ...data, ...patch }
        await commit()
      },
      async unset(k) {
        const next = { ...data }
        delete next[k]
        data = next
        await commit()
      },
      async destroy() {
        destroyed = true
        data = {}
        await commit()
      },
    }
    _hasData.set(session, () => Object.keys(data).length > 0)
    ctx.locals[SESSION_LOCAL] = session
    byRequest.set(ctx.req, session)
  })
}

function missing(): never {
  throw new Error(
    '[Pyreon] getSession: no session for this request — add `sessionMiddleware({ secret })` to `createServer({ middleware })` '
    + '(before any middleware that reads the session).',
  )
}

/**
 * The session for a middleware context, a `Request`, or a loader context
 * (`{ request }`). Throws when `sessionMiddleware` did not run.
 *
 * @example
 * ```ts
 * export const loader = async ({ request }: LoaderContext) => {
 *   const session = getSession<{ userId?: string }>({ request })
 *   return { userId: session.get('userId') ?? null }
 * }
 * ```
 */
export function getSession<T extends Record<string, unknown> = Record<string, unknown>>(
  source: MiddlewareContext | Request | { request?: Request | undefined },
): Session<T> {
  // A Request the framework built for this visitor (a data request's page
  // request, a form action's re-render) resolves to the one the middleware
  // saw (#5173).
  if (source instanceof Request) return (byRequest.get(visitorRequest(source)) as Session<T> | undefined) ?? missing()
  if ('locals' in source) return (source.locals[SESSION_LOCAL] as Session<T> | undefined) ?? missing()
  const req = source.request

  return (req ? (byRequest.get(visitorRequest(req)) as Session<T> | undefined) : undefined) ?? missing()
}

/**
 * The current request's session inside a component during SSR. Returns
 * `null` on the client (the cookie is `HttpOnly`) and when no session
 * middleware ran — pass what the UI needs through a loader instead of
 * rendering session values directly, or hydration will disagree.
 *
 * @example
 * ```tsx
 * const session = useSession<{ name?: string }>()
 * ```
 */
export function useSession<T extends Record<string, unknown> = Record<string, unknown>>(): Session<T> | null {
  return (useRequestLocals()[SESSION_LOCAL] as Session<T> | undefined) ?? null
}

export interface RequireUserOptions<T extends Record<string, unknown>> {
  /** Return truthy when the session is authenticated. Default: `session.has('userId')`. */
  check?: (session: Session<T>) => boolean
  /**
   * Redirect target for unauthenticated requests: a path of the app, written
   * without its `base` (`/login` is `/app/login` under `/app`), or a full
   * address. The original path is appended as `?next=<path>`, the whole path
   * with the base. Omit to answer `401` instead.
   */
  redirectTo?: string
  /** Query parameter carrying the original path. Default `'next'`. */
  nextParam?: string
}

/**
 * Route / app middleware that blocks unauthenticated requests. Needs
 * `sessionMiddleware` earlier in the chain.
 *
 * @example
 * ```ts
 * // src/routes/dashboard/_layout.tsx
 * export const middleware = requireUser({ redirectTo: '/login' })
 * ```
 */
export function requireUser<T extends Record<string, unknown> = Record<string, unknown>>(
  options: RequireUserOptions<T> = {},
): Middleware {
  const check = options.check ?? ((s: Session<T>) => s.has('userId' as keyof T & string))
  const param = options.nextParam ?? 'next'
  return (ctx) => {
    const session = ctx.locals[SESSION_LOCAL] as Session<T> | undefined
    if (!session) {
      throw new Error('[Pyreon] requireUser: `sessionMiddleware` must run before `requireUser` in the middleware chain.')
    }
    if (check(session)) return
    const headers = new Headers({ 'cache-control': 'private, no-store', vary: 'Cookie' })
    if (options.redirectTo === undefined) {
      headers.set('content-type', 'text/plain; charset=utf-8')
      return new Response('Unauthorized', { status: 401, headers })
    }
    const target = new URL(options.redirectTo, ctx.url)
    target.searchParams.set(param, ctx.url.pathname + ctx.url.search)
    // A full address of this origin is taken as written: it may lead out of the app.
    const isPath = target.origin === ctx.url.origin && !/^https?:/i.test(options.redirectTo)
    headers.set('location', isPath ? safeRedirectLocation(target.pathname + target.search, _baseOf(ctx)) : target.href)

    return new Response(null, { status: redirectStatus(ctx.req.method, 302), headers })
  }
}
