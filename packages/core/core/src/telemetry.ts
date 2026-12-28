/**
 * Error telemetry — hook into Pyreon's error reporting for Sentry, Datadog, etc.
 *
 * Captures errors from ALL lifecycle phases including reactive effects.
 * `effect()` errors thrown by `@pyreon/reactivity` are bridged through a
 * globalThis sink (no upward import — reactivity doesn't depend on core).
 *
 * @example
 * import { registerErrorHandler } from "@pyreon/core"
 * import * as Sentry from "@sentry/browser"
 *
 * registerErrorHandler(ctx => {
 *   Sentry.captureException(ctx.error, {
 *     extra: { component: ctx.component, phase: ctx.phase },
 *   })
 * })
 */

import { getReactiveTrace, type ReactiveTraceEntry } from '@pyreon/reactivity'
import { _isFlowControl } from '@pyreon/reactivity/internal'

// Bundler-agnostic dev gate (see pyreon/no-process-dev-gate).
export type { ReactiveTraceEntry }

export interface ErrorContext {
  /** Component function name, "Anonymous", or "Effect" for reactive effects */
  component: string
  /** Lifecycle phase where the error occurred */
  phase: 'setup' | 'render' | 'mount' | 'unmount' | 'effect'
  /** The thrown value */
  error: unknown
  /** Unix timestamp (ms) */
  timestamp: number
  /** Component props at the time of the error */
  props?: Record<string, unknown>
  /**
   * The last N signal writes (chronological, oldest → newest) leading
   * up to the error — the causal sequence of reactive state changes,
   * not a point-in-time snapshot. Each entry is `{ name, prev, next,
   * timestamp }` with `prev` / `next` as bounded string previews.
   *
   * Populated automatically in development from `@pyreon/reactivity`'s
   * dev-only ring buffer. **`undefined` in production** — the recorder
   * feeding the buffer tree-shakes out of prod bundles, so the cost is
   * zero and the field is simply absent.
   *
   * For a signal framework this answers the first question a crash
   * raises — "what reactive state changed in the run-up?" — that the
   * thrown value + stack alone can't.
   */
  reactiveTrace?: ReactiveTraceEntry[]
}

export type ErrorHandler = (ctx: ErrorContext) => void

// Plain module-scope state. The duplicate-instance bug class is now
// prevented at the bundler layer (`@pyreon/vite-plugin` injects
// `resolve.dedupe`) and detected at the runtime layer (every package
// calls `registerSingleton` at module load).
//
// One RECORD per registration, removed by record identity (never by handler
// identity: the same function registered at startup and again during a
// request is two registrations, and ending the request removes only its own).
// `request` is the server request the registration was made in (its identity,
// shared by every frame of that request: middleware, the page render, a
// streamed body), or `undefined` outside any request (startup, the browser).
interface RequestGroup {
  onEnd(fn: () => void): void
}

interface Registration {
  readonly handler: ErrorHandler
  readonly request: RequestGroup | undefined
}

let _errorHandlers: Registration[] = []

/**
 * The active server request's identity, published by `@pyreon/runtime-server`
 * (`undefined` in a browser or outside a request). `typeof`, not truthiness:
 * page markup can make a `__PYREON_*` global an element.
 */
function activeRequest(): RequestGroup | undefined {
  const read: unknown = (globalThis as { __PYREON_REQUEST_GROUP__?: unknown }).__PYREON_REQUEST_GROUP__

  return typeof read === 'function' ? (read as () => RequestGroup | undefined)() : undefined
}

/**
 * Register a global error handler. Called whenever a component throws in any
 * lifecycle phase, or something that reads a signal (an effect, a DOM binding, a
 * `subscribe()` listener) throws in an update. Returns an unregister function.
 *
 * On a server, a handler registered DURING a request (in middleware, a
 * component or a loader) belongs to that request: it receives only that
 * request's errors (middleware's, the page render's, a streamed body's) and is
 * removed when the request's last part ends (#5070). One registered outside
 * any request (at startup, in the browser) receives every error and stays
 * until its unregister function is called. A module's top-level code runs
 * outside any request even when a request first loads it.
 *
 * Also installs a `globalThis.__pyreon_report_error__` bridge so the
 * reactivity package (which can't depend on core) can forward such errors
 * into the same telemetry pipeline. Pre-fix the two surfaces were
 * disconnected — Sentry/Datadog wiring missed effect-thrown errors.
 */
export function registerErrorHandler(handler: ErrorHandler): () => void {
  const request = activeRequest()
  const record: Registration = { handler, request }
  _errorHandlers = [..._errorHandlers, record]
  _installReactivityBridge()
  const unregister = (): void => {
    _errorHandlers = _errorHandlers.filter((r) => r !== record)
  }
  // Ends with its request (at once when the request already ended: a timer
  // after the response), so it never stays process-wide.
  request?.onEnd(unregister)

  return unregister
}

/**
 * Internal — called by the runtime whenever a component error is caught.
 * Existing console.error calls are preserved; this is additive. A `redirect()` or
 * `notFound()` is an answer of the page and no error: the handlers never hear of one.
 */
export function reportError(ctx: ErrorContext): void {
  // Every report comes through here, so this is the one place that leaves out what is no error.
  if (_isFlowControl(ctx.error)) return
  // Enrich with the recent-signal-write trace so every handler (Sentry,
  // Datadog, console) gets the causal reactive sequence for free. Only
  // when the caller didn't already supply one, and only in dev — the
  // gate lets the `getReactiveTrace` call (and the buffer behind it)
  // tree-shake out of production. A throwing/empty trace must never
  // block error reporting, so it's best-effort.
  if (process.env.NODE_ENV !== 'production' && ctx.reactiveTrace === undefined) {
    try {
      const trace = getReactiveTrace()
      if (trace.length > 0) ctx.reactiveTrace = trace
    } catch {
      // Trace capture is diagnostic — never let it swallow the real error.
    }
  }
  // A request's own handlers hear only that request's errors.
  const request = _errorHandlers.some((r) => r.request !== undefined) ? activeRequest() : undefined
  for (const r of _errorHandlers) {
    if (r.request !== undefined && r.request !== request) continue
    try {
      r.handler(ctx)
    } catch {
      // handler errors must never propagate back into the framework
    }
  }
}

// ─── Reactivity bridge ──────────────────────────────────────────────────────
// Installs `globalThis.__pyreon_report_error__` so `@pyreon/reactivity`
// effect-error path can forward into reportError. Idempotent — multiple
// `registerErrorHandler` calls install once.

interface PyreonErrorBridge {
  __pyreon_report_error__?: (err: unknown, phase: 'effect') => void
}

const _bridgeHost = globalThis as PyreonErrorBridge

function _installReactivityBridge(): void {
  // `typeof`, not truthiness: in a browser an element with
  // `id="__pyreon_report_error__"` is a truthy named global, which must not
  // stand in for the bridge (it would never be installed).
  if (typeof _bridgeHost.__pyreon_report_error__ === 'function') return
  _bridgeHost.__pyreon_report_error__ = (err, phase) => {
    reportError({ component: 'Effect', phase, error: err, timestamp: Date.now() })
  }
}
