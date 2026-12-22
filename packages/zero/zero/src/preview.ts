/**
 * Preview / draft mode — `@pyreon/zero/preview`.
 *
 * A visitor who opens the secret-protected enable endpoint receives a signed
 * `HttpOnly` preview cookie. While it is valid:
 *  - `createISRHandler` skips its cache for that visitor (no HIT, no store),
 *  - `previewMiddleware` marks every response `Cache-Control: private,
 *    no-store`, so a draft render can never be cached or served to others,
 *  - `isPreview(ctx)` is `true` for a loader's context, and
 *    `@pyreon/zero-content`'s `getCollection(name, ctx)` includes
 *    `draft: true` entries.
 *
 * Asked with a LOADER CONTEXT, neither reads `ctx.request` (a read would make
 * the page per-visitor, so ISR would stop caching it for everyone, #5132):
 * they ask the router whether the request is one this middleware verified,
 * without marking it. That is safe because ISR skips its cache for every
 * request that carries the preview cookie (verified or not): a preview answer
 * is never stored, and a request without the cookie always gets the public
 * page.
 *
 * Preview only affects SERVER-rendered responses (SSR / ISR routes, and every
 * route under `zero dev`). An SSG page is a static file on the host — no
 * server code runs to bypass it.
 *
 * This module is client-safe (Web Crypto only, no `node:*`, no runtime import
 * of `@pyreon/server`), so `isPreview` can be imported from shared code.
 */
import { classifyRedirectTarget, safeRedirectLocation } from '@pyreon/router'
import { requestUrl } from './data-request'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { redirectStatus } from './redirect-status'
import {
  createSigner,
  markPrivate,
  normalizeSecrets,
  readCookie,
  replaceSetCookie,
  serializeCookie,
} from './utils/signed-cookie'
import { visitorRequest } from './visitor-request'

/** The preview cookie name. `createISRHandler` bypasses its cache when present. */
export const PREVIEW_COOKIE = '__pyreon_preview'

const PREVIEW_LOCAL = '__pyreonPreview'

// Requests `previewMiddleware` verified. Registry-keyed: the server renderer's
// loader-context probe answers WITHOUT marking the page only for this set
// (see `isPreview`), and every bundled copy of zero shares it.
const previewRequests: WeakSet<Request> = ((globalThis as unknown as Record<symbol, WeakSet<Request> | undefined>)[
  Symbol.for('pyreon.zero.previewRequests')
] ??= new WeakSet<Request>())

export interface PreviewOptions {
  /** Cookie signing secret(s), each ≥ 32 characters. `secret[0]` signs. */
  secret: string | readonly string[]
  /** Preview lifetime in seconds. Default 1 hour. */
  maxAge?: number
}

export interface PreviewHandlerOptions extends PreviewOptions {
  /**
   * The shared token a CMS sends to enable preview (`?token=`). Distinct from
   * the signing secret so it can be rotated independently. ≥ 32 characters.
   */
  token: string
  /** Endpoint path. `<path>` enables, `<path>/exit` disables. Default `'/api/preview'`. */
  path?: string
}

function isLocalHttp(url: URL): boolean {
  return (
    url.protocol === 'http:' &&
    (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]')
  )
}

function cookieAttrs(url: URL) {
  return { path: '/', httpOnly: true, sameSite: 'lax' as const, secure: !isLocalHttp(url) }
}

async function tokensEqual(a: string, b: string): Promise<boolean> {
  // Compare SHA-256 digests so the comparison time does not depend on where
  // the strings first differ, nor leak the token length.
  const enc = new TextEncoder()
  const [x, y] = await Promise.all([
    globalThis.crypto.subtle.digest('SHA-256', enc.encode(a)),
    globalThis.crypto.subtle.digest('SHA-256', enc.encode(b)),
  ])
  const xa = new Uint8Array(x)
  const ya = new Uint8Array(y)
  let diff = 0
  for (let i = 0; i < xa.length; i++) diff |= xa[i]! ^ ya[i]!

  return diff === 0
}

/** Only same-origin relative paths — never an open redirect. */
function safeRedirect(target: string | null): string {
  if (!target) return '/'
  // Judge the same normalized bytes the browser will navigate to. Tabs and
  // newlines inside /<control>/host become an authority delimiter.
  const verdict = classifyRedirectTarget(target)
  return verdict.kind === 'internal' && verdict.url.startsWith('/') ? safeRedirectLocation(verdict.url) : '/'
}

/**
 * Verifies the preview cookie on every request. Put it early in
 * `createServer({ middleware })`.
 *
 * @example
 * ```ts
 * import { createPreviewHandler, previewMiddleware } from '@pyreon/zero/preview'
 *
 * const secret = process.env.PREVIEW_SECRET!
 * export default createServer({
 *   routes,
 *   middleware: [
 *     createPreviewHandler({ secret, token: process.env.PREVIEW_TOKEN! }),
 *     previewMiddleware({ secret }),
 *   ],
 * })
 * ```
 */
export function previewMiddleware(options: PreviewOptions): Middleware {
  const signer = createSigner(
    normalizeSecrets(options.secret, 'previewMiddleware'),
    'pyreon-preview',
  )

  return async (ctx: MiddlewareContext) => {
    const cookie = readCookie(ctx.req, PREVIEW_COOKIE)
    if (!cookie) return
    const payload = await signer.verify(cookie)
    if (payload !== true) return
    previewRequests.add(ctx.req)
    ctx.locals[PREVIEW_LOCAL] = true
    markPrivate(ctx.headers)
  }
}

/**
 * Enable/disable endpoint. `GET <path>?token=…&redirect=/draft-page` sets the
 * cookie and 307-redirects; `GET <path>/exit?redirect=/` clears it. A wrong
 * token answers `401`. `redirect` must be a same-origin path.
 *
 * @example
 * ```ts
 * // CMS preview URL: https://site.example/api/preview?token=…&redirect=/blog/draft
 * createPreviewHandler({ secret: process.env.PREVIEW_SECRET!, token: process.env.PREVIEW_TOKEN! })
 * ```
 */
export function createPreviewHandler(options: PreviewHandlerOptions): Middleware {
  const signer = createSigner(
    normalizeSecrets(options.secret, 'createPreviewHandler'),
    'pyreon-preview',
  )
  normalizeSecrets(options.token, 'createPreviewHandler (token)')
  const path = (options.path ?? '/api/preview').replace(/\/$/, '')
  const maxAge = options.maxAge ?? 60 * 60

  return async (ctx) => {
    // Its own URL only — never a data request for a page at this path.
    const url = requestUrl(ctx)
    const { pathname } = url
    if (pathname !== path && pathname !== `${path}/exit`) return
    const headers = new Headers({ 'cache-control': 'private, no-store' })
    const location = safeRedirect(url.searchParams.get('redirect'))
    if (pathname === `${path}/exit`) {
      headers.append(
        'set-cookie',
        serializeCookie(PREVIEW_COOKIE, '', { ...cookieAttrs(ctx.url), maxAge: 0 }),
      )
      headers.set('location', location)
      return new Response(null, { status: redirectStatus(ctx.req.method, 307), headers })
    }
    const token = url.searchParams.get('token') ?? ''
    if (!(await tokensEqual(token, options.token))) {
      headers.set('content-type', 'text/plain; charset=utf-8')
      return new Response('Invalid preview token', { status: 401, headers })
    }
    replaceSetCookie(
      headers,
      PREVIEW_COOKIE,
      serializeCookie(PREVIEW_COOKIE, await signer.sign(true, maxAge), {
        ...cookieAttrs(ctx.url),
        maxAge,
      }),
    )
    headers.set('location', location)

    return new Response(null, { status: redirectStatus(ctx.req.method, 307), headers })
  }
}

/** The unmarked membership probe on a server loader's context (`attachLoaderRequest` in `@pyreon/runtime-server`). */
type RequestIn = (set: WeakSet<Request>) => boolean

/**
 * Whether this request is in (verified) preview mode. Accepts a loader
 * context, a `Request`, a middleware context, or `{ request }`. Always
 * `false` on the client and when `previewMiddleware` did not run.
 *
 * Pass a loader's context itself: it is asked WITHOUT reading `ctx.request`,
 * so the page stays cacheable for everyone else. `isPreview({ request })`
 * gives the same answer, but destructuring `request` reads it and makes the
 * page per-visitor (never ISR-cached).
 *
 * @example
 * ```ts
 * export const loader = (ctx: LoaderContext) =>
 *   getCollection('blog', { includeDrafts: isPreview(ctx) })
 * ```
 */
export function isPreview(
  source: Request | MiddlewareContext | { request?: Request | undefined } | undefined,
): boolean {
  if (!source) return false
  if (source instanceof Request) return previewRequests.has(visitorRequest(source))
  if ('locals' in source) return source.locals[PREVIEW_LOCAL] === true
  const requestIn: unknown = (source as Record<symbol, unknown>)[Symbol.for('pyreon.loaderRequestIn')]
  if (typeof requestIn === 'function') return (requestIn as RequestIn)(previewRequests)

  // A Request the framework built for this visitor (a data request's page
  // request, a form action's re-render) resolves to the one the middleware
  // verified (#5173).
  return source.request ? previewRequests.has(visitorRequest(source.request)) : false
}
