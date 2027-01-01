/**
 * SSR middleware — simple request processing pipeline.
 *
 * Middleware runs before rendering. Return a Response to short-circuit
 * (e.g. for redirects, auth checks, or static file serving).
 * Return void / undefined to continue to the next middleware or rendering.
 *
 * @example
 * const authMiddleware: Middleware = async (ctx) => {
 *   const token = ctx.req.headers.get("Authorization")
 *   if (!token) return new Response("Unauthorized", { status: 401 })
 *   ctx.locals.user = await verifyToken(token)
 * }
 *
 * Middleware runs in the request's HANDLER scope, the page render in its own
 * (#5012): stores, query caches, `provide()` and effects middleware uses are
 * per request, and never reach the page. `ctx.locals` is the one channel from
 * middleware to the page; a page that receives any of it is per-visitor (no
 * shared caching). Leave a key unset for anonymous visitors to keep their
 * pages cacheable.
 *
 * const handler = createHandler({
 *   App,
 *   routes,
 *   middleware: [authMiddleware],
 * })
 */

import type { Context } from '@pyreon/core'
import { useContext } from '@pyreon/core'

/**
 * Per-request data middleware hands to later middleware and to the page.
 * Augment it to type your keys:
 *
 * @example
 * declare module '@pyreon/server' {
 *   interface RequestLocals { user?: { email: string } }
 * }
 */
export interface RequestLocals {
  [key: string]: unknown
}

/**
 * Per-request data middleware hands to server-island fragments ONLY, never to
 * the page: see `MiddlewareContext.islandLocals`. Augment it to type your keys:
 *
 * @example
 * declare module '@pyreon/server' {
 *   interface IslandLocals { cartCount?: number }
 * }
 */
export interface IslandLocals {
  [key: string]: unknown
}

export interface MiddlewareContext {
  /** The incoming request */
  req: Request
  /**
   * Parsed URL. Its pathname is canonical (`//about` and `/%61bout` read
   * `/about`): the path the router routes. `req.url` stays what was sent.
   */
  url: URL
  /**
   * Pathname PLUS search (`/admin?x=1`) — the router's input. Do NOT match
   * routes against it: a query string changes it, so `path === '/admin'` or a
   * segment-exact pattern is bypassed by appending `?x`. Match on
   * `url.pathname` instead.
   */
  path: string
  /**
   * Response headers. A page the server renders carries all of them; any
   * other answer (a Response a middleware or API route returns, a redirect,
   * an error) carries only their `Set-Cookie` values, each once, its own
   * cookie winning for the same name, domain, path and `Partitioned` flag
   * (#5176). An answer that grants shared caching itself (`public`,
   * `s-maxage`, a CDN header) never carries them.
   */
  headers: Headers
  /**
   * Per-request data shared between middleware and the page. The page reads a
   * frozen snapshot taken when its render starts (`useRequestLocals()`), and
   * receiving any key set to a value (not `undefined` / `null`) makes the
   * response per-visitor: no shared-cache permission in its headers, never
   * stored or served by ISR. Leave a key unset for anonymous visitors.
   */
  locals: RequestLocals
  /**
   * Per-request data for server-island fragments only. An island reads it with
   * `useIslandLocals()` while its fragment renders (zero's
   * `/_pyreon/fragment/…` endpoint, or `renderServerIslandFragment`). The page
   * render never receives it (no API reads it there), so it does not make the
   * page per-visitor: a cached page shell stays shared while its islands are
   * personalised. A fragment that receives a key set to a value (not
   * `undefined` / `null`) is per-visitor (`Cache-Control: private`).
   */
  islandLocals: IslandLocals
  /**
   * Report an error your middleware CAUGHT and handled (so the handler never
   * sees it) to the server's `onError` hook — e.g. an API route that turns a
   * database failure into a 503. `createHandler` always sets it; it is
   * optional only so hand-built contexts (tests) need not.
   */
  reportError?: (error: unknown, phase: Exclude<ServerErrorPhase, 'unhandled'>) => void
}

/**
 * Where on the server an error happened:
 * - `'middleware'` — a middleware or API route threw
 * - `'render'` — SSR (string mode, or before a stream started) failed
 * - `'stream'` — a streamed render failed after the response started
 * - `'action'` — a server action handler threw (reported by `@pyreon/zero`)
 * - `'reported'` — a middleware called `ctx.reportError` with no better phase
 * - `'unhandled'` — a promise that nothing waited for failed (reported by the
 *   server that `@pyreon/zero` writes for Node, Bun and Deno)
 */
export type ServerErrorPhase = 'middleware' | 'render' | 'stream' | 'action' | 'reported' | 'unhandled'

/** What `onError` receives alongside the error. */
export type ServerErrorInfo =
  | {
      /** The request being handled. */
      request: Request
      /** Where it failed — see {@link ServerErrorPhase}. */
      phase: Exclude<ServerErrorPhase, 'unhandled'>
    }
  | {
      /** Nothing says which request the promise belonged to. */
      request?: undefined
      phase: 'unhandled'
    }

/** The `onError` hook of `createHandler` / zero's `createServer`. */
export type ServerErrorHandler = (error: unknown, info: ServerErrorInfo) => void | Promise<void>

/**
 * Middleware function. Return a Response to short-circuit, or void to continue.
 * Only a Response answers: any other value (`false` and a path are for the
 * ROUTER's middleware) refuses the request with a 500. To redirect:
 * `return new Response(null, { status: 302, headers: { Location: '/login' } })`
 * (with your `base` in front, if you set one).
 */
export type Middleware = (ctx: MiddlewareContext) => Response | void | Promise<Response | void>

/**
 * Context for per-request locals — populated by the SSR handler from
 * middleware `ctx.locals`. Components access it via `useRequestLocals()`.
 *
 * Its id is REGISTRY-keyed (`Symbol.for`), not a fresh `Symbol()`: a server
 * bundle can hold two copies of this module (one reached through
 * `@pyreon/server`, one through `@pyreon/server/client` — e.g. a route chunk
 * rendering a `serverIsland()` marker), and the copy the handler provides
 * with must be the copy a component reads from. With per-copy ids the reader
 * silently got `{}` — a server island rendered without its signature.
 */
export const RequestLocalsCtx: Context<Readonly<RequestLocals>> = {
  id: Symbol.for('pyreon.server.requestLocals'),
  defaultValue: {},
}

/**
 * Read per-request locals inside a component or loader (SSR only): the frozen
 * snapshot of `ctx.locals` taken when the render started. Read-only: a write
 * throws. On the client, returns an empty object. A component imports it from
 * `@pyreon/server/client`: that entry runs in the browser too.
 *
 * @example
 * ```tsx
 * import { useRequestLocals } from "@pyreon/server/client"
 *
 * function Nav() {
 *   const user = useRequestLocals().user as { email: string } | undefined
 *   return <nav>{user ? user.email : 'Sign in'}</nav>
 * }
 * ```
 */
export function useRequestLocals(): Readonly<RequestLocals> {
  return useContext(RequestLocalsCtx)
}

/**
 * The island-locals snapshots a fragment render READ (`useIslandLocals`), so
 * `renderServerIslandFragment` answers that fragment `private, no-store`.
 * Weak, keyed by the per-render snapshot; registry-keyed on `globalThis` for
 * the same reason as {@link RequestLocalsCtx}.
 */
function islandLocalsReads(): WeakSet<object> {
  return ((globalThis as unknown as Record<symbol, WeakSet<object> | undefined>)[Symbol.for('pyreon.server.islandLocalsReads')] ??=
    new WeakSet<object>())
}

/** @internal Did a render read `snapshot` through `useIslandLocals()`? */
export function _islandLocalsWereRead(snapshot: object): boolean {
  return islandLocalsReads().has(snapshot)
}

/** What a render outside a server-island fragment reads (see `useIslandLocals`). */
const NO_ISLAND_LOCALS: Readonly<IslandLocals> = Object.freeze({})

/**
 * Context for island locals, provided only while a server-island fragment
 * renders. Registry-keyed for the same reason as {@link RequestLocalsCtx}.
 */
export const IslandLocalsCtx: Context<Readonly<IslandLocals>> = {
  id: Symbol.for('pyreon.server.islandLocals'),
  defaultValue: NO_ISLAND_LOCALS,
}

/**
 * Read the island locals inside a server island while its fragment renders:
 * a frozen snapshot of `ctx.islandLocals`, taken when the fragment render
 * started. Anywhere else (the page, the island's placeholder in the page) it
 * returns an empty object: the page never receives island data. Dev warns
 * when it is read outside a fragment.
 *
 * @example
 * ```tsx
 * // middleware: ctx.islandLocals.cartCount = await countCart(ctx.req)
 * const Cart = () => <span>{String(useIslandLocals().cartCount ?? 0)}</span>
 * export const CartIsland = serverIsland(async () => ({ default: Cart }), { name: 'cart' })
 * ```
 */
export function useIslandLocals(): Readonly<IslandLocals> {
  const locals = useContext(IslandLocalsCtx)
  // Its fragment varies by visitor even for one without island data (an
  // anonymous render then a signed-in one share the URL): never cacheable.
  if (locals !== NO_ISLAND_LOCALS) islandLocalsReads().add(locals)
  else if (process.env.NODE_ENV !== 'production') {
    console.warn(
      '[Pyreon] useIslandLocals() was read outside a server-island fragment render, so it returned {}. ' +
        'Island locals reach only the island fragment (never the page): read them inside the serverIsland() component; ' +
        'data the page itself needs goes in ctx.locals.',
    )
  }

  return locals
}
