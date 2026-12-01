/**
 * Abort-signal composition (caller cancellation × timeout).
 *
 * Implemented with a plain `AbortController` + `setTimeout` rather than
 * `AbortSignal.any` / `AbortSignal.timeout` for two reasons: those are
 * recent baseline (the framework has no confirmed floor for them), and a
 * hand-rolled controller lets us report a timeout as {@link TimeoutError}
 * instead of an opaque `DOMException`.
 *
 * ## Why raw `addEventListener` here (and not `useEventListener`)
 *
 * `pyreon/no-raw-addeventlistener` normally points you at
 * `@pyreon/hooks`'s `useEventListener`, which ties removal to component
 * unmount. That does not apply on two counts, which is why
 * `packages/fundamentals/http/` is exempted in `.pyreonlintrc.json`:
 * this package has ZERO dependencies by design (depending on
 * `@pyreon/hooks` would invert the layering and forfeit that), and the
 * listener is attached to an `AbortSignal` inside an imperative request,
 * not to a DOM node inside a component lifetime. Every site pairs
 * `{ once: true }` with an explicit `removeEventListener`, which is the
 * guarantee the rule exists to enforce — same rationale as the
 * `@pyreon/hooks` / `@pyreon/storage` exemptions.
 *
 * Two leak classes are in play and both are closed here:
 * - class I (orphaned timer) — `clearTimeout` runs in the caller's
 *   `finally`, on BOTH the success and failure paths.
 * - class D (listener pile-up) — the `abort` listener registered on the
 *   caller's signal is removed by the same cleanup, so a long-lived signal
 *   (one `AbortController` reused across many requests) cannot accumulate
 *   one listener per request.
 */

/** A composed signal plus its mandatory cleanup. */
export interface LinkedSignal {
  /** `undefined` when there is nothing to cancel on. */
  signal: AbortSignal | undefined
  /** MUST be called when the request settles, on every path. */
  cleanup: () => void
  /** True once the timeout (rather than the caller) fired the abort. */
  timedOut: () => boolean
  /**
   * Run `cb` when this link aborts; returns a remover. Every abort of the
   * composed signal goes through this module (the timer or the forwarded
   * caller abort), so a reader can watch it with a plain callback instead of
   * an `addEventListener` / `removeEventListener` pair on the signal, which
   * measured ~190 ns more per request.
   */
  onAbort: (cb: () => void) => () => void
}

const NOOP = (): void => {}
const NEVER_TIMED_OUT = (): boolean => false
const NO_WATCH = (): (() => void) => NOOP

/**
 * The shared nothing-to-cancel-on link. Frozen and stateless, so one
 * instance serves every request — the no-signal/no-timeout case allocates
 * nothing per call.
 */
const NO_LINK: LinkedSignal = Object.freeze({
  signal: undefined,
  cleanup: NOOP,
  timedOut: NEVER_TIMED_OUT,
  onAbort: NO_WATCH,
})

/** What `AbortSignal.timeout()` aborts with. */
function defaultTimeoutReason(): unknown {
  return typeof DOMException === 'function'
    ? new DOMException('The operation timed out.', 'TimeoutError')
    : Object.assign(new Error('The operation timed out.'), { name: 'TimeoutError' })
}

/**
 * Compose a caller signal and a timeout into one signal.
 *
 * A caller abort forwards the caller's reason unchanged. The timeout aborts
 * with `timeoutReason()` (the client passes the request's own `TimeoutError`),
 * so everything watching the signal — a middleware's `signal.reason`, `fetch`'s
 * rejection, a body stream wired to it — sees a timeout AS a timeout, the way
 * `AbortSignal.timeout()` aborts with a `TimeoutError`. Without a factory it
 * aborts with a `DOMException` named `TimeoutError`, never with no reason.
 */
export function linkSignals(
  userSignal: AbortSignal | undefined,
  timeoutMs: number | false | undefined,
  timeoutReason?: () => unknown,
): LinkedSignal {
  const hasTimeout = typeof timeoutMs === 'number' && timeoutMs > 0
  if (!userSignal && !hasTimeout) return NO_LINK

  const controller = new AbortController()
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let onUserAbort: (() => void) | undefined
  // Readers watching for the abort (see `onAbort`). Taken and cleared before
  // running, so a hook fires at most once and a remover after it is a no-op.
  let hooks: (() => void)[] | null = null
  const fireHooks = (): void => {
    const hs = hooks
    if (hs === null) return
    hooks = null
    for (let i = 0; i < hs.length; i++) (hs[i] as () => void)()
  }

  if (userSignal) {
    if (userSignal.aborted) {
      controller.abort(userSignal.reason)
    } else {
      onUserAbort = () => {
        controller.abort(userSignal.reason)
        fireHooks()
      }
      userSignal.addEventListener('abort', onUserAbort, { once: true })
    }
  }

  if (hasTimeout && !controller.signal.aborted) {
    timer = setTimeout(() => {
      timer = undefined
      timedOut = true
      controller.abort(timeoutReason ? timeoutReason() : defaultTimeoutReason())
      fireHooks()
    }, timeoutMs)
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
      if (userSignal && onUserAbort) {
        userSignal.removeEventListener('abort', onUserAbort)
        onUserAbort = undefined
      }
    },
    timedOut: () => timedOut,
    onAbort: (cb) => {
      ;(hooks ??= []).push(cb)
      return () => {
        if (hooks === null) return
        const i = hooks.indexOf(cb)
        if (i >= 0) hooks.splice(i, 1)
      }
    },
  }
}
