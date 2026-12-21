import { type Signal, signal } from '@pyreon/reactivity'
import { nativeCompat } from './compat-marker'
import { ErrorBoundaryContext } from './component'
import { provide, useContext } from './context'
import { reportError } from './telemetry'
import type { VNodeChild, VNodeChildAtom } from './types'

/**
 * @internal Whether `err` is a flow-control throw rather than an error: `redirect()` or
 * `notFound()` from `@pyreon/router` (realm-shared brands, so core needs no
 * router import). A plain `<ErrorBoundary>` passes these on: a redirect keeps
 * its meaning (a server render answers it with a redirect), and a `notFound()`
 * reaches the `NotFoundBoundary` it is meant for.
 */
export function _isFlowControl(err: unknown): boolean {
  // A primitive has neither brand, so optional access covers every value.
  const branded = err as Record<symbol, unknown> | null | undefined

  return branded?.[REDIRECT_BRAND] !== undefined || branded?.[NOT_FOUND_BRAND] === true
}

const REDIRECT_BRAND = Symbol.for('pyreon.redirect')
const NOT_FOUND_BRAND = Symbol.for('pyreon.notFound')

/**
 * @internal How a server renderer and hydration drive an `<ErrorBoundary>`,
 * which in a browser recovers through its reactive accessor (a child's throw
 * sets the boundary's error signal, the accessor re-runs and renders the
 * fallback). A server render runs no effects, so the renderer catches the
 * throw itself and asks the boundary for its fallback. Carried on the
 * boundary's accessor under {@link ERROR_BOUNDARY_RENDER}.
 */
export interface ErrorBoundaryRender {
  /** The boundary's props: the renderer renders `children` unguarded (a throw reaches it) and calls `fallback` with the error it showed. */
  readonly props: ErrorBoundaryProps
  /** The error it shows (`null`: its children). Hydration adopting a server fallback sets it, without reporting. */
  readonly error: Signal<unknown>
  /** What it takes, the status it answers with, and how it adopts a server fallback. */
  readonly rules: BoundaryRules
}

/** @internal An error boundary's rules ({@link ErrorBoundaryRender.rules}). */
export interface BoundaryRules {
  /** The throws it takes; anything else goes to the boundary outside it. The server renderer reports what it takes, once per request. */
  readonly accepts: (err: unknown) => boolean
  /**
   * The status a server answer gets when this boundary shows its fallback
   * before the headers go out: 500 for a route's error page, 404 for a
   * `NotFoundBoundary`, `undefined` (the status stays) for any other boundary.
   */
  readonly status?: number | undefined
  /**
   * Reads the marker after the range's opening (`_serverFallback`'s) into the
   * error to show, or `null` when `data` is not one: `_readServerFallback`.
   * Absent on a boundary that does not adopt: the server writes no marker
   * for it, and hydration renders its fallback again from the children's
   * throw. Every boundary the framework ships carries it.
   */
  readonly read?: ((data: string) => unknown) | undefined
}

/** @internal The key an `<ErrorBoundary>`'s accessor carries its {@link ErrorBoundaryRender} under. */
export const ERROR_BOUNDARY_RENDER: unique symbol = Symbol.for('pyreon.eb') as never

/**
 * @internal The comment that opens a boundary's range when the SERVER rendered
 * its fallback: `<!--$--><!--pyreon-eb…-->fallback<!--/$-->`. Hydration reads it
 * and starts the boundary in its error state, so it adopts the server's
 * fallback instead of re-running the children that failed.
 */
export const SERVER_FALLBACK_MARKER = 'pyreon-eb'

/**
 * @internal What a boundary's `fallback` receives, on the server and when
 * hydrating its server fallback, for an error a PRODUCTION server render
 * caught: the thrown error stays on the server (reported there), so nothing of
 * it reaches the HTML.
 */
export const SERVER_RENDER_ERROR_MESSAGE = '[Pyreon] This part of the page failed to render on the server.'

/** URI-encoding that also escapes `-`, so a comment can never hold `--`. */
function encodeMarkerPart(s: string): string {
  return encodeURIComponent(s).replace(/-/g, '%2D')
}

/**
 * @internal The server side of a caught error: what the boundary's fallback
 * receives (`shown`) and the marker that tells hydration so (`marker`, the
 * comment's data). In development both carry the error's name and message, so
 * the browser's fallback renders what the server's did; in production neither
 * carries anything of the error.
 */
export function _serverFallback(err: unknown): { shown: unknown; marker: string } {
  if (process.env.NODE_ENV === 'production') {
    return { shown: new Error(SERVER_RENDER_ERROR_MESSAGE), marker: SERVER_FALLBACK_MARKER }
  }
  const detail =
    err instanceof Error
      ? `${encodeMarkerPart(err.name)}:${encodeMarkerPart(err.message)}`
      : `~:${encodeMarkerPart(String(err))}`

  return { shown: err, marker: `${SERVER_FALLBACK_MARKER}:${detail}` }
}

/**
 * @internal The browser side: the error a boundary hydrating a server
 * fallback shows, read from the marker's data (`null` when `data` is not a
 * marker). A production marker carries nothing to read; the error's name and
 * message are read in development only. Passed to the boundaries that adopt a
 * server fallback (`<ErrorBoundary>`, a route's error page), so an app that
 * renders neither does not carry it.
 */
export function _readServerFallback(data: string): unknown {
  if (process.env.NODE_ENV !== 'production' && data.startsWith(`${SERVER_FALLBACK_MARKER}:`)) {
    const [name = '', message = ''] = data.slice(SERVER_FALLBACK_MARKER.length + 1).split(':')
    if (name === '~') return decodeURIComponent(message)
    const err = new Error(decodeURIComponent(message))
    err.name = decodeURIComponent(name)

    return err
  }

  return data === SERVER_FALLBACK_MARKER ? new Error(SERVER_RENDER_ERROR_MESSAGE) : null
}

/** @internal The props every error boundary takes. */
export interface ErrorBoundaryProps {
  /**
   * Rendered when a child throws. Receives the caught error and a `reset`
   * function — calling `reset()` clears the error and re-renders children.
   */
  fallback: (err: unknown, reset: () => void) => VNodeChild
  children?: VNodeChild
}

/**
 * ErrorBoundary — catches errors thrown by child components and renders a
 * fallback UI instead of crashing the whole tree.
 *
 * Also reports caught errors to any registered telemetry handlers.
 *
 * How error propagation works:
 * ErrorBoundary `provide()`s its handler during setup (before children are
 * mounted). When mountComponent catches a child error, it calls
 * dispatchToErrorBoundary(), which resolves the nearest boundary through the
 * context owner chain, i.e. the component tree. Code that fails after mount
 * (a rejected `<Defer>` chunk) captures `nearestErrorBoundary()` during setup.
 * During a server render the renderer catches the throw and renders the
 * fallback through {@link ErrorBoundaryRender}.
 *
 * `redirect()` and `notFound()` are not errors and pass through it.
 *
 * Usage:
 *   h(ErrorBoundary, {
 *     fallback: (err) => h("p", null, `Error: ${err}`),
 *     children: h(MyComponent, null),
 *   })
 *
 *   // or with JSX:
 *   <ErrorBoundary fallback={(err) => <p>Error: {String(err)}</p>}>
 *     <MyComponent />
 *   </ErrorBoundary>
 */
function ErrorBoundary(props: ErrorBoundaryProps): VNodeChild {
  return boundary(props, PLAIN)
}

/** What a plain `<ErrorBoundary>` takes: every throw except flow control. */
function takesError(err: unknown): boolean {
  return !_isFlowControl(err)
}

/** A plain `<ErrorBoundary>`'s rules: it adopts a server fallback when it hydrates. */
const PLAIN: BoundaryRules = { accepts: takesError, read: _readServerFallback }

/** @internal What {@link createErrorBoundary} builds: {@link BoundaryRules}, with `accepts` defaulting to what `<ErrorBoundary>` takes (every throw except `redirect()` / `notFound()`). */
export type ErrorBoundaryOptions = Partial<BoundaryRules>

/**
 * @internal An error boundary with its own rules. `@pyreon/router`'s
 * `NotFoundBoundary` takes `notFound()` only and answers 404; a route's
 * `errorComponent` boundary takes what `<ErrorBoundary>` takes and answers 500.
 */
export function createErrorBoundary(options: ErrorBoundaryOptions): (props: ErrorBoundaryProps) => VNodeChild {
  const rules: BoundaryRules = { accepts: takesError, ...options }
  const Boundary = (props: ErrorBoundaryProps): VNodeChild => boundary(props, rules)

  return nativeCompat(Boundary)
}

function boundary(props: ErrorBoundaryProps, rules: BoundaryRules): VNodeChild {
  if (process.env.NODE_ENV !== 'production' && typeof props.fallback !== 'function') {
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] <ErrorBoundary> expects `fallback` to be a function: (err, reset) => VNode. ' +
        `Received ${typeof props.fallback}.`,
    )
  }

  const error = signal<unknown>(null)
  const reset = () => error.set(null)

  // The boundary this one sits in: an error that arrives while this boundary
  // already shows its fallback (the fallback itself threw), or one it does not
  // take, goes there.
  const outer = useContext(ErrorBoundaryContext)

  const handler = (err: unknown): boolean => {
    if (error.peek() !== null || !rules.accepts(err)) return outer ? outer(err) : false
    // Synchronous signal write. The handler fires from inside
    // mountComponent's catch, itself inside the boundary's own mountReactive
    // effect run (the run that mounted the throwing child), or later from a
    // rejected promise. The two-tier flush handles both: the write enqueues
    // the boundary's run, and that run swaps to the fallback subtree.
    error.set(err)
    reportError({ component: 'ErrorBoundary', phase: 'render', error: err, timestamp: Date.now() })

    return true
  }

  // Provided before the children are built, so every descendant (and nothing
  // else: not a sibling, not a later-mounted unrelated subtree) resolves this
  // handler through the owner chain. Disposed with the boundary's scope.
  provide(ErrorBoundaryContext, handler)

  // The boundary's own render runs in a reactive accessor, so a throw from it
  // never reaches a component catch. Contain it here: a throw from the
  // children expression (`{() => data.items.length}`) is this boundary's
  // error; a throw from `fallback` itself (a boundary that rethrows what it
  // does not handle) goes to the boundary outside.
  const render = (): VNodeChildAtom => {
    const err = error()
    if (err != null) {
      try {
        return props.fallback(err, reset) as VNodeChildAtom
      } catch (fallbackErr) {
        if (outer?.(fallbackErr)) return null
        throw fallbackErr
      }
    }
    const ch = props.children
    if (typeof ch !== 'function') return ch as VNodeChildAtom
    try {
      return ch() as VNodeChildAtom
    } catch (childErr) {
      if (handler(childErr)) return null
      throw childErr
    }
  }
  ;(render as { [ERROR_BOUNDARY_RENDER]?: ErrorBoundaryRender })[ERROR_BOUNDARY_RENDER] = { props, error, rules }

  return render
}

// Mark as native so compat-mode jsx() runtimes (react/preact/vue/solid-compat)
// skip wrapCompatComponent — ErrorBoundary uses provide/useContext,
// which need Pyreon's setup frame (compat wrapping breaks dispatchToErrorBoundary).
// ASSIGNMENT + /* @__PURE__ */ form (not a bare statement): inside a built
// lib's shared chunk a bare `nativeCompat(X)` call is an unremovable side
// effect that RETAINS the component body in every consumer bundle that
// never imports it (see runtime-dom's native-compat-treeshake lock). The
// PURE call is droppable exactly when the export is unused; when used it
// returns the SAME fn with the marker applied.
const _ErrorBoundary = /* @__PURE__ */ nativeCompat(ErrorBoundary)
export { _ErrorBoundary as ErrorBoundary }