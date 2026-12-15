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
import { _requestOwner } from '@pyreon/reactivity/internal'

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
let _errorHandlers: ErrorHandler[] = []

/**
 * Register a global error handler. Called whenever a component throws in any
 * lifecycle phase, OR an effect throws in `@pyreon/reactivity`. Returns an
 * unregister function.
 *
 * Also installs a `globalThis.__pyreon_report_error__` bridge so the
 * reactivity package (which can't depend on core) can forward effect errors
 * into the same telemetry pipeline. Pre-fix the two surfaces were
 * disconnected — Sentry/Datadog wiring missed effect-thrown errors.
 */
export function registerErrorHandler(handler: ErrorHandler): () => void {
  _errorHandlers.push(handler)
  _installReactivityBridge()
  const unregister = (): void => {
    _errorHandlers = _errorHandlers.filter((h) => h !== handler)
  }
  // Registered during a server request (a component, middleware, a loader):
  // removed when that request ends, so a per-request registration does not
  // grow the process-wide list forever (#5070). A registration outside any
  // request (startup, the browser) stays until its unregister is called.
  _requestOwner()?.add(unregister)

  return unregister
}

/**
 * Internal — called by the runtime whenever a component error is caught.
 * Existing console.error calls are preserved; this is additive.
 */
export function reportError(ctx: ErrorContext): void {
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
  for (const h of _errorHandlers) {
    try {
      h(ctx)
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
