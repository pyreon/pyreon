import {
  _b,
  attempt,
  attemptNext,
  closeInlineBatch,
  enqueuePendingNotification,
  isBatching,
  openInlineBatch,
  ownsNothing,
  type QueuedEffect,
  runAgain,
} from './batch'
import { _notifyTraceListeners, isTracing } from './debug'
import { _directFn } from './direct'
import { _of } from './effect'
import { _captureCallerLocation, _rdRecordFire, _rdRegister } from './reactive-devtools'
import { _recordSignalWrite } from './reactive-trace'
import type { WithUsers } from './reset-registry'
import { _boundListener } from './scope'
import { _t, addSubscriber, notifySubscribers, removeSubscriber, trackSubscriber } from './tracking'

// Dev-time counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

export interface SignalDebugInfo<T> {
  /** Signal name (set via options or inferred) */
  name: string | undefined
  /** Current value (same as peek()) */
  value: T
  subscriberCount: number
}

/**
 * Read-only reactive value — the common interface that both Signal and Computed satisfy.
 * Use this as the parameter type when a function only needs to read a reactive value.
 */
export type ReadonlySignal<T> = () => T

export interface Signal<T> {
  (): T
  /** Read the current value WITHOUT registering a reactive dependency. */
  peek(): T
  set(value: T): void
  update(fn: (current: T) => T): void
  /**
   * Force subscribers to re-run WITHOUT changing the value.
   *
   * Signals compare with `Object.is`, so `set(sameReference)` is a no-op — which
   * means mutating a held object IN PLACE (a `Map`, a class instance, an
   * external store like a TanStack table) and re-setting the same reference
   * never re-renders. `trigger()` is the escape hatch: mutate the object, then
   * call `trigger()` to re-run everything that read the signal.
   *
   * Prefer immutable updates (`set(newObject)`) when you can — they're clearer
   * and comparison-friendly. Reach for `trigger()` only when you deliberately
   * own a mutable value (store adapters, perf-critical in-place mutation).
   *
   * @example
   * const items = signal(new Map<string, number>())
   * items.peek().set('a', 1) // mutate in place — set() would be a no-op here
   * items.trigger()          // now subscribers re-run
   */
  trigger(): void
  /**
   * Subscribe a static listener directly — no effect overhead (no tracking frame,
   * no cleanupEffect, no effectDeps WeakMap). Use when the dependency is fixed
   * and dynamic re-tracking is not needed.
   * A listener that throws does not stop the write or the other listeners: its error
   * goes to the error handler (`setErrorHandler`).
   * Returns a disposer that removes the subscription.
   */
  subscribe(listener: () => void): () => void
  /**
   * Register a direct updater — even lighter than subscribe().
   * Intended for compiler-emitted DOM bindings (_bindText, _bindDirect).
   * An updater that throws is handled like a `subscribe()` listener that throws.
   * Returns a disposer that removes the updater (O(1)); the live set
   * stays bounded under register/dispose churn.
   */
  direct(updater: () => void): () => void
  /**
   * Debug name — useful for devtools and logging. Set via the `name` option at
   * creation; can be reassigned at any time (`s.label = 'renamed'`) since it's
   * stored as a regular own property on the signal function.
   */
  label: string | undefined
  debug(): SignalDebugInfo<T>
}

export interface SignalOptions {
  /** Debug name for this signal — shows up in devtools and debug() output. */
  name?: string
  /**
   * @internal — source location injected by `@pyreon/vite-plugin` at build
   * time. When present, the runtime skips the `new Error().stack` capture
   * in `_rdRegister` — saves ~2.2µs per signal creation when devtools is
   * active. Plain user code should NOT set this; the field is opaque
   * (no public type) so it's not part of the public API surface.
   *
   * Shape: `{ file: string; line: number; col: number }` matching
   * `@pyreon/reactivity`'s `SourceLocation`.
   */
  __sourceLocation?: { file: string; line: number; col: number }
}

// Internal shape of a signal function — state stored as properties on the
// function object so methods can be shared via assignment (not per-signal closures).
interface SignalFn<T> {
  (): T
  /** @internal current value */
  _v: T
  /** @internal sole tracking subscriber — inline slot (see `SubscriberHost`) */
  _s1: (() => void) | null
  /** @internal second inline subscriber (a function) OR the promoted Set — see `SubscriberHost` */
  _s: Set<() => void> | (() => void) | null
  /** @internal direct updater single-subscriber fast slot — first subscriber lives here */
  _d1: (() => void) | null
  /** @internal direct updater Set — allocated on PROMOTION from `_d1` (≥2 subscribers) */
  _d: Set<() => void> | null
  peek(): T
  set(value: T): void
  update(fn: (current: T) => T): void
  trigger(): void
  subscribe(listener: () => void): () => void
  direct(updater: () => void): () => void
  label: string | undefined
  debug(): SignalDebugInfo<T>
}

// Shared method implementations — defined once, assigned to every signal.
// Uses `this` binding (signal methods are always called as `signal.method()`).
//
// A DETACHED reference (`.then(sig.set)`, `ref={props.sig.set}`) therefore
// runs with `this === undefined`, which used to surface as "Cannot read
// properties of undefined (reading '_v')". Dev builds name the mistake and the
// fix instead. Inside JSX the compiler binds a reference to a signal it knows
// (`ref={el.set}` → `el.set.bind(el)`, #4356), so this fires only for one it
// cannot see.
function _detached(method: string): never {
  throw new TypeError(
    `[Pyreon] signal.${method}() was called without its signal. Signal methods read \`this\`, so a detached reference such as promise.then(sig.${method}) or ref={props.sig.${method}} cannot work. Pass an arrow instead: (v) => sig.${method}(v).`,
  )
}

function _peek(this: SignalFn<unknown>) {
  if (process.env.NODE_ENV !== 'production' && this == null) _detached('peek')
  return this._v
}

function _set(this: SignalFn<unknown>, newValue: unknown) {
  if (process.env.NODE_ENV !== 'production' && this == null) _detached('set')
  if (Object.is(this._v, newValue)) return
  if (process.env.NODE_ENV !== 'production')
    _countSink.__pyreon_count__?.('reactivity.signalWrite')
  const prev = this._v
  this._v = newValue
  // Dev-only bounded ring buffer of recent writes, attached to error reports so
  // a crash carries the causal sequence of signal changes. Separate from the
  // `isTracing()` path below: that one is opt-in and captures a stack
  // (expensive); this is always-on in dev and deliberately cheap.
  if (process.env.NODE_ENV !== 'production') {
    _recordSignalWrite(this.label, prev, newValue)
    _rdRecordFire(this)
  }
  if (isTracing()) {
    // A throwing trace listener would leave `_v` updated but subscribers never
    // notified (readers see the new value, no effects run). Debug code must not
    // corrupt program state — catch and keep the reactive flow intact.
    try {
      _notifyTraceListeners(this as unknown as Signal<unknown>, prev, newValue)
    } catch (err) {
      if (process.env.NODE_ENV !== 'production') {
        // oxlint-disable-next-line no-console
        console.error(
          '[pyreon] signal trace listener threw — listener is buggy. Subscribers continue uninterrupted.',
          err,
        )
      }
    }
  }
  // Auto-batch the notification chain: without it a diamond (a -> b,c -> d ->
  // effect) fires the apex effect TWICE per write, because the first path
  // clears `d`'s dirty flag and the second re-dirties + re-notifies it.
  // The batch is synchronous — only the dedup semantics change.
  //
  // No-subscriber fast path: with nothing to notify there is no cascade to
  // drain, and while the batch depth is 0 the pending queues are provably empty, so
  // the whole batch window is skipped. Dominant shape for write-only signals.
  const _d1 = this._d1
  const _d = this._d
  const _s1 = this._s1
  const _s = this._s
  if (_d1 === null && _d === null && _s1 === null && _s === null) return
  // INLINE batch window: no `batch(closure)` allocation, and a SOLE reader is
  // called DIRECTLY instead of round-tripping the pending queues. Measured: that
  // round-trip dominated the unbatched write path at ~119ns per single-subscriber
  // notify vs ~12ns for the write. (`_s1` is a field read, where a Set would need
  // an iterator per write to reach its only member.)
  //
  // An updater and one binding or listener (a text and an attribute of one signal)
  // are called directly too, in the order the queues have: the updater first, then
  // the other one, then what the first one wrote. See `attemptNext`.
  //
  // All others go through the queues, two updaters or two bindings included: the
  // flush runs a condition before its content (a `<Show>` that reads this signal,
  // around a `{price().toFixed(2)}`), orders a `{ equals }` computed's refresh before
  // an effect that reads it, and does not fire a listener that the first one added.
  // Cascade writes from a dispatched callback see `isBatching() === true` and are
  // drained by `closeInlineBatch` with the same two-tier flush. So does a write in a
  // run (`_t.e`) or in a setup (`_of.d`): the flush is what closes their frames.
  if (isBatching()) enqueueReaders(this)
  else {
    openInlineBatch()
    try {
      // Something is broken: these may be called directly now. One that is queued after all runs as well.
      if (_b.w !== null && (globalThis as WithUsers).__PYREON_USERS__ !== false) _b.w(_d1, _s1)
      if (_t.e !== null || _of.d !== 0 || _s !== null || _d !== null) enqueueReaders(this)
      else if (_s1 === null || _d1 === null) attempt((_s1 ?? _d1)!)
      else if (ownsNothing(_s1)) {
        attempt(_d1)
        attemptNext(_s1)
      } else enqueueReaders(this)
    } finally {
      closeInlineBatch()
    }
  }
}

/**
 * Queue every reader of `sig`. The caller has a batch window open.
 *
 * Kept small, with the loop in a function of its own: V8 inlines this into the
 * write by its size. With the loop in it, a batch of 50 writes was about a fifth slower.
 */
function enqueueReaders(sig: SignalFn<unknown>): void {
  const d1 = sig._d1
  if (d1 !== null) enqueuePendingNotification(d1)
  else if (sig._d !== null) enqueueEach(sig._d)
  const s1 = sig._s1
  const s = sig._s
  if (s1 !== null) {
    enqueuePendingNotification(s1)
    if (s !== null) enqueuePendingNotification(s as () => void)
  } else if (s !== null) notifySubscribers(s as Set<() => void>)
}

function enqueueEach(updaters: Set<() => void>): void {
  for (const fn of updaters) enqueuePendingNotification(fn)
}

function _update(this: SignalFn<unknown>, fn: (current: unknown) => unknown) {
  if (process.env.NODE_ENV !== 'production' && this == null) _detached('update')
  _set.call(this, fn(this._v))
}

function _trigger(this: SignalFn<unknown>) {
  if (process.env.NODE_ENV !== 'production' && this == null) _detached('trigger')
  if (process.env.NODE_ENV !== 'production') _rdRecordFire(this)
  // The notify of `_set`, minus the value write and the `Object.is` gate. A forced
  // notify is rare, so its sole reader goes through the queue too.
  openInlineBatch()
  try {
    enqueueReaders(this)
  } finally {
    closeInlineBatch()
  }
}

function _subscribe(this: SignalFn<unknown>, listener: () => void): () => void {
  if (process.env.NODE_ENV !== 'production' && this == null) _detached('subscribe')
  listener = _boundListener(listener)
  ;(listener as QueuedEffect)._l = true
  addSubscriber(this, listener)
  const self = this
  // Promotion-aware disposer (mirrors `_directFn`): a 2nd subscriber may have
  // migrated `listener` out of the inline slot into `_s` before this runs.
  return () => {
    removeSubscriber(self, listener)
    if ((globalThis as WithUsers).__PYREON_USERS__ !== false) _b.w?.(listener)
  }
}

/**
 * @internal Does `sig` still have ANY live subscriber — tracking (`_s1`/`_s`)
 * or direct (`_d1`/`_d`)?
 *
 * Both channels are TWO-TIER: the first subscriber lives in an inline slot
 * (`_s1` / `_d1`) and only a second one promotes to a Set. A presence check
 * that reads the Set alone therefore reports "unused" for the overwhelmingly
 * common single-subscriber shape — the exact false-negative that would make a
 * reclamation sweep evict LIVE signals.
 *
 * Exported so consumers doing liveness sweeps (`@pyreon/solid-compat`'s
 * `createStore`) cannot re-derive the check and miss a tier as the storage
 * evolves.
 */
/** @internal Count the second tracking tier: a function is one subscriber, a Set its size. */
export function _tierCount(s: Set<() => void> | (() => void) | null): number {
  return s === null ? 0 : typeof s === 'function' ? 1 : s.size
}

export function _hasSubscribers<T>(sig: Signal<T> | (() => T)): boolean {
  const s = sig as unknown as SignalFn<T>
  return (
    s._s1 != null ||
    (s._s != null && (typeof s._s === 'function' || s._s.size > 0)) ||
    s._d1 != null ||
    (s._d != null && s._d.size > 0)
  )
}

/**
 * @internal Opaque token handed back by {@link _suspendSoleSubscriber} and
 * returned verbatim to {@link _resumeSoleSubscriber}. Callers must treat it as
 * opaque and only test it for `null`.
 */
export type SoleSubscriberToken = (() => void) | Set<() => void>

/**
 * @internal Temporarily remove a `subscribe()`-registered `listener` from `sig`
 * WITHOUT allocating a disposer, then restore it with {@link _resumeSubscriber}.
 * Lets a caller driving a coordinated BATCH of writes silence ONE subscriber
 * across them — its notifications would otherwise round-trip the batch queue
 * purely to rebuild change information the caller already has.
 *
 * Encapsulates the `_s` Set inside its owner package and adds ZERO cost to the
 * hot write path. Consumer: `@pyreon/store`'s `patch()`. Suspend is a no-op if
 * `listener` isn't subscribed; resume is idempotent.
 */
export function _suspendSubscriber<T>(sig: Signal<T>, listener: () => void): void {
  removeSubscriber(sig as unknown as SignalFn<T>, listener)
}

/** @internal Restore a listener removed by {@link _suspendSubscriber}. */
export function _resumeSubscriber<T>(sig: Signal<T>, listener: () => void): void {
  addSubscriber(sig as unknown as SignalFn<T>, listener)
}

/**
 * @internal O(1) variant of {@link _suspendSubscriber} for when the caller's
 * listener is the SOLE `subscribe()` subscriber on `sig` — the dominant shape
 * for `@pyreon/store`'s per-field change detectors. Detaches the WHOLE `_s` Set
 * by a field swap rather than paying a `Set.delete` function-key hash op
 * (measured the single largest component of the store's with-subscriber
 * `patch()`), returning it as a token for {@link _resumeSoleSubscriber}.
 * Returns `null` when `_s` is absent or holds >1 subscriber — the caller MUST
 * then fall back to `_suspendSubscriber`.
 *
 * **PRECONDITION (caller-guaranteed, not verified):** the sole subscriber must
 * BE the caller's listener. Verifying identity in the Set shape would need the
 * exact `Set.has` hash op this path exists to avoid. The store's invariant
 * provides it; callers without such an invariant must use `_suspendSubscriber`.
 *
 * Two shapes, because tracking storage is two-tier:
 *  - `_s1` occupied (the dominant shape) — the token IS the detached listener.
 *  - `_s` Set of exactly 1 (a promoted Set that later shrank; there is no
 *    demotion) — the token is the detached Set, as before.
 *
 * The former "same Set object restored" identity contract is no longer
 * load-bearing: `deps` records HOSTS rather than Sets, so verify-mode dep reuse
 * cannot observe a container swap, and `subscribe()` disposers now remove via
 * the host instead of capturing a Set.
 */
export function _suspendSoleSubscriber<T>(sig: Signal<T>): SoleSubscriberToken | null {
  const s = sig as unknown as SignalFn<T>
  const s1 = s._s1
  if (s1 !== null) {
    // Two inline subscribers is not "sole" — the caller takes its
    // per-listener path (`_suspendSubscriber`).
    if (s._s !== null) return null
    s._s1 = null
    return s1
  }
  const set = s._s
  if (set === null || typeof set === 'function' || set.size !== 1) return null
  s._s = null

  return set
}

/**
 * @internal Pair of {@link _suspendSoleSubscriber}. Restores the detached
 * subscriber. If a NEW subscriber arrived during the suspension window, the
 * caller's `listener` is folded in alongside it rather than clobbering it —
 * same end state (and same insertion order: listener re-added after the
 * newcomer) as `_resumeSubscriber` would produce.
 */
export function _resumeSoleSubscriber<T>(
  sig: Signal<T>,
  saved: SoleSubscriberToken,
  listener: () => void,
): void {
  const s = sig as unknown as SignalFn<T>
  if (typeof saved === 'function') {
    // Inline-slot shape — `addSubscriber` restores it to the free slot, or
    // promotes if a newcomer took it during the window.
    addSubscriber(s, saved)
    return
  }
  if (s._s1 === null && s._s === null) {
    s._s = saved
  } else {
    addSubscriber(s, listener)
  }
}

function _debug(this: SignalFn<unknown>): SignalDebugInfo<unknown> {
  return {
    name: this.label,
    value: this._v,
    subscriberCount: (this._s1 !== null ? 1 : 0) + _tierCount(this._s),
  }
}

/**
 * Shared prototype-like object for all signal callables. Methods live here
 * (one allocation total) instead of being copied onto every signal instance
 * (6 method assignments per signal). Per-signal cost drops from 6 own-prop
 * assignments to a single `Object.setPrototypeOf` call.
 *
 * `Object.setPrototypeOf(fn, proto)` is generally discouraged because it
 * triggers V8 hidden-class transitions — but here every signal goes through
 * the SAME setPrototypeOf call with the SAME proto object, so all signals
 * share one hidden class and stay monomorphic at method-call sites.
 *
 * Methods use `this` binding — they work via the prototype chain because
 * `signal.set(x)` resolves `set` by walking `read → SignalProto → set`.
 *
 * `SignalProto`'s own `[[Prototype]]` is set to `Function.prototype` so the
 * full chain is `read → SignalProto → Function.prototype → Object.prototype`.
 * Without this step, a bare object literal's prototype is `Object.prototype`
 * — every signal would lose `instanceof Function === true` (the read fn was
 * a real function before SignalProto landed). Consumers across the ecosystem
 * (perf-harness, devtools, third-party libs, user code) discriminate signals
 * from plain values via `x instanceof Function`; restoring the Function-
 * prototype link keeps that contract intact while preserving the monomorphic
 * shared-proto allocation win.
 */
const SignalProto = {
  peek: _peek,
  set: _set,
  update: _update,
  trigger: _trigger,
  subscribe: _subscribe,
  direct: _directFn,
  debug: _debug,
}

Object.setPrototypeOf(SignalProto, Function.prototype)

/**
 * Create a reactive signal.
 *
 * Only 1 closure is allocated (the read function). State is stored as
 * properties on the function object (_v, _s, _d) and methods are shared
 * via the SignalProto prototype — not per-signal closures or per-instance
 * property assignments.
 */
export function signal<T>(initialValue: T, options?: SignalOptions): Signal<T> {
  if (process.env.NODE_ENV !== 'production')
    _countSink.__pyreon_count__?.('reactivity.signalCreate')
  // The read function is the only per-signal closure.
  // It doubles as the SubscriberHost (_s property) for trackSubscriber.
  //
  // Two declarations, chosen by the dev gate, rather than one `(...args)`
  // closure with a dev-only warning inside: a bundler folds the warning branch
  // away but NOT the rest parameter, so production shipped `(...e)=>` and every
  // signal READ materialized an argument array it never looked at. The
  // production arm takes no parameters at all.
  const read = (
    process.env.NODE_ENV !== 'production'
      ? (...args: unknown[]) => {
          if (args.length > 0) {
            // oxlint-disable-next-line no-console
            console.warn(
              '[Pyreon] signal() was called with an argument. ' +
                'Use signal.set(value) or signal.update(fn) to write. ' +
                'signal(value) only reads — the argument is ignored.',
            )
          }
          trackSubscriber(read as SignalFn<T>)
          return read._v
        }
      : () => {
          trackSubscriber(read as SignalFn<T>)
          return read._v
        }
  ) as unknown as SignalFn<T>

  // Single setPrototypeOf instead of 6 per-instance method assignments.
  // All signals share SignalProto → monomorphic call sites for method dispatch.
  Object.setPrototypeOf(read, SignalProto)
  read._v = initialValue
  read._s1 = null
  read._s = null
  read._d1 = null
  read._d = null
  read.label = options?.name
  _b.a = runAgain

  if (process.env.NODE_ENV !== 'production') {
    // Prefer build-time-injected location (zero runtime cost) over the
    // ~2.2µs stack-capture fallback. @pyreon/vite-plugin's
    // `injectSignalLocations` rewrites `signal(0)` to
    // `signal(0, { __sourceLocation: {...} })` at transform time so most
    // dev-mode signals never pay the stack-capture cost.
    const loc = options?.__sourceLocation
      ? options.__sourceLocation
      : _captureCallerLocation(1)
    _rdRegister(read, 'signal', read, null, read.label, loc)
  }

  return read as unknown as Signal<T>
}
