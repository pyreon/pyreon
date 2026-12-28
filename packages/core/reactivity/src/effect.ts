import { type Answer, _b, _reportLater, _waits, type OwnerToBe, type QueuedEffect } from './batch'
import { isServer } from './environment'
import { _isFlowControl } from './flow-control'
import {
  _captureCallerLocation,
  _rdCloseBindingFrame,
  _rdOpenBindingFrame,
  _rdRecordFire,
  _rdRegister,
  _rdRegisterBinding,
  _rdTagHandle,
} from './reactive-devtools'
import type { WithUsers } from './reset-registry'
import { _bound, _boundTo, _currentScope, _disposeAll, _ownerScope, _tearDown } from './scope'
import {
  cleanupLocalDeps,
  exactDeps,
  getInnerEffectCollector,
  removeSubscriber,
  runCollect,
  runUntracked,
  runVerify,
  setInnerEffectCollector,
  type SubscriberHost,
  _t,
} from './tracking'

// Dev-time counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

export interface Effect {
  dispose(): void
}

export interface EffectOptions {
  /**
   * Debug name — shows up in devtools (the reactive graph and inspector).
   * `@pyreon/vite-plugin` injects it for `const x = effect(…)`; dev-only, it is
   * never read in a production build.
   */
  name?: string
  /**
   * @internal Source location injected by `@pyreon/vite-plugin` at build time.
   * When present the runtime skips the `new Error().stack` capture in
   * `_rdRegister` — saves ~2.2us per effect creation when devtools is active.
   * User code should NOT set this.
   */
  __sourceLocation?: { file: string; line: number; col: number }
}

// ─── Effect-scoped context-owner capture (DI from `@pyreon/core`) ────────────
// A re-run happens after the synchronous mount, when the active context OWNER
// may differ from setup time (mountReactive swaps owners for deferred children).
// Without restoring the setup-time owner, `useContext()` resolves through
// whatever owner is current when the scheduler fires — silently breaking
// useColorMode/useTheme/useRouter on every update. reactivity sits below core, so
// core registers the capture/restore pair via `setSnapshotCapture`; when unset,
// effects skip context handling entirely.
export interface ReactiveSnapshotCapture {
  /** `null` = none. `forComputed`: for a node that may be evaluated anywhere, not only here and in its own re-runs. */
  capture: (forComputed?: boolean) => unknown
  /** Run `fn` with the previously-captured snapshot active. */
  restore: <T>(snap: unknown, fn: () => T) => T
}

/**
 * Register a capture/restore pair so reactivity-layer effects (`_bind`,
 * `renderEffect`, `effect`) can preserve external context (e.g. the core
 * provide/useContext stack) across signal-driven re-runs. Called by
 * `@pyreon/core`'s context module at import time. Idempotent — calling again
 * replaces the previously registered hook.
 */
export function setSnapshotCapture(hook: ReactiveSnapshotCapture | null): void {
  _c.s = hook
}

/** @internal The context a computed created now resolves in, wherever it is read. */
export function _creationContext(): unknown {
  return _c.s ? _c.s.capture(true) : null
}

/** Run `fn` in the context captured at setup; `null` = none was. No closure per effect. */
export function _inContext<T>(snapshot: unknown, fn: () => T): T {
  return snapshot === null ? fn() : (_c.s as ReactiveSnapshotCapture).restore(snapshot, fn)
}

// ─── onCleanup ───────────────────────────────────────────────────────────────
// Thread-local collector for cleanups registered during effect execution. LAZY:
// the run opens only a boolean WINDOW; the array is allocated on first use.
// Window and array are saved/restored per run, or a NESTED effect() would null
// the module var on exit and silently DROP outer cleanups registered after it.
// Held as fields of one `const` object rather than module-level `let`s — see the
// V8 measurement on `TrackingFrame` in tracking.ts.
interface CleanupFrame {
  c: (() => void)[] | null
  o: boolean
  /** Context snapshot hook registered by `@pyreon/core` (see `setSnapshotCapture`). */
  s: ReactiveSnapshotCapture | null
}

const _c: CleanupFrame = {
  c: null,
  o: false,
  s: null,
}

/**
 * Register a cleanup function inside an effect. The cleanup runs:
 * - Before the effect re-runs (when dependencies change)
 * - When the effect is disposed
 *
 * Can be called multiple times — all cleanups run in registration order.
 * Must be called synchronously during effect setup (like onMount/onUnmount).
 *
 * @example
 * effect(() => {
 *   const controller = new AbortController()
 *   onCleanup(() => controller.abort())
 *   fetch(`/api/user/${userId()}`, { signal: controller.signal })
 *     .then(r => r.json())
 *     .then(data => user.set(data))
 * })
 */
export function onCleanup(fn: () => void): void {
  if (_c.o) {
    // `[fn]`, not `[]` + push: V8's first push reserves 16 slots, and most
    // windows collect exactly one cleanup.
    if (_c.c === null) _c.c = [fn]
    else _c.c.push(fn)
  }
}

/**
 * Does this code run in something that ends: the synchronous part of a
 * component, an effect or a scope? A module does not, nor does what follows an
 * `await`.
 * @internal
 */
export function _hasOwner(): boolean {
  return _c.o || _currentScope() !== null
}

/**
 * Saved state of the onCleanup window, as returned by `_enterCleanupFrame`.
 * `false` = window was closed, `true` = open with nothing collected yet, an
 * array = open with that collector. Encoded as one value so entering a frame
 * allocates nothing.
 * @internal
 */
export type CleanupFrameToken = boolean | (() => void)[]

/**
 * Open a fresh onCleanup window for a NON-effect owner — a component's setup
 * frame. `@pyreon/core`'s `runWithHooks` calls this so that `onCleanup()` in a
 * component body is collected for THAT component (and run on its unmount)
 * instead of vanishing at the root or latching onto whichever effect happens to
 * be mounting the component (a `<For>` / `<Show>` / router boundary), whose
 * re-runs would fire it while the component is still mounted.
 *
 * Must be paired with `_exitCleanupFrame(token)` in a `finally` — it RESTORES
 * the caller's window (never resets to a constant: setup nests inside effect
 * runs and inside other setups).
 * @internal
 */
export function _enterCleanupFrame(): CleanupFrameToken {
  const token: CleanupFrameToken = _c.o ? (_c.c ?? true) : false
  _c.o = true
  _c.c = null

  return token
}

/**
 * Close the frame opened by `_enterCleanupFrame`, restore the caller's window,
 * and return what this frame collected (`null` when nothing was registered).
 * @internal
 */
export function _exitCleanupFrame(token: CleanupFrameToken): (() => void)[] | null {
  const collected = _c.c
  _c.o = token !== false
  _c.c = typeof token === 'boolean' ? null : token

  return collected
}

// Lazy inner-effect window sentinel: a run opens the window by setting the
// module collector to THIS array, and the first nested `effect()` swaps in a real
// one. Nothing ever pushes into the sentinel, so the dominant
// no-nested-effects case allocates nothing.
const LAZY_INNER: unknown[] = []

// Inner-effect collector state lives in tracking.ts so `runUntracked` can
// suspend it in lock-step with `_t.e`.

// Global handler for unhandled errors of everything that reads signals; the default
// reports them, so failures are never silently swallowed. Two surfaces fire on
// every error: the legacy `setErrorHandler` handler, and a globalThis bridge
// `__pyreon_report_error__` that `@pyreon/core` installs so effect errors reach
// the same telemetry pipeline as component errors. globalThis-based to avoid an
// upward import. New consumers should prefer core's `registerErrorHandler`.

interface PyreonErrorBridge {
  __pyreon_report_error__?: (err: unknown, phase: 'effect') => void
}

const _errorBridge = globalThis as PyreonErrorBridge

export function _defaultErrorHandler(err: unknown): void {
  // Last-resort reporter — MUST fire in production too. Silently swallowing an
  // uncaught effect error is a serious bug; React/Vue/Solid all log in prod.
  // In a browser it is an uncaught error like any other, so `window.onerror`, error
  // monitoring and test runners see it. A server only prints: there it could end the
  // process. A `redirect()` or `notFound()` that nothing took is no error of the page:
  // it is printed, never reported.
  if (!isServer && typeof reportError === 'function' && !_isFlowControl(err)) reportError(err)
  // pyreon-lint-disable-next-line pyreon/dev-guard-warnings
  else console.error('[pyreon] Unhandled effect error:', err)
}

/** What can fail and goes on showing what it showed before: a binding, a boundary, a computed, or an effect or a listener that writes to the page. */
export type PagePart = () => unknown
/**
 * Says whether it takes the error. With the `pass` it threw in (`_vg` in ./batch) for an effect or a listener: only they
 * know what a run does, so nobody asks for another one.
 */
export type ErrorListener = (err: unknown, part?: PagePart, pass?: number) => boolean

let _userErrorHandler: ((err: unknown) => void) | undefined

/** `at`: where a computed was read that has no reader (see `_b.x`). */
export const _errorHandler: (...error: [...Parameters<ErrorListener>, at?: Answer]) => void = (err, part, pass, at) => {
  // Outside the run that failed: a handler that reads a signal (an
  // error-state signal, a logger's config) must not link that read to the
  // failing run or to whoever was reading the failing computed, an effect it
  // creates must not become that run's inner effect (disposed on its next
  // run), and an `onCleanup` it calls must not register on it. So the
  // tracking frame, the inner-effect collector and the cleanup window (both
  // fields: a handler that opens a cleanup frame, a `runInScope` or a
  // `mount()`, closes it to `null`) are suspended, and restored in a
  // `finally`: the failing run keeps the cleanups it registered, and user
  // code that catches a throwing handler's error inside a run keeps tracking.
  const frame = _t.e
  const inner = _t.n
  const cleanupWindow = _c.o
  const cleanups = _c.c
  _t.e = null
  _t.n = null
  _c.o = false
  _c.c = null
  try {
    // 1. A `resetScope()` that is running: whatever fails then makes it fail.
    const isTaken = (globalThis as WithUsers).__PYREON_USERS__ !== false && _b.h?.(err, part, pass)
    // 2. The error boundary around it, which reports what it takes.
    if (!isTaken && part && _b.x?.(err, part, at)) return
    if ((globalThis as WithUsers).__PYREON_USERS__ !== false && part && !_b.h) _b.e = true
    // 3. User-set or default direct handler.
    if (!isTaken) (_userErrorHandler ?? _defaultErrorHandler)(err)
    // 4. Global telemetry bridge (installed by @pyreon/core's
    //    registerErrorHandler). Forwards effect errors into reportError so
    //    Sentry/Datadog wiring captures them alongside component errors.
    // `typeof`: page markup (`id="__pyreon_report_error__"`) is a truthy named
    // global in a browser, and calling it would throw out of the error path.
    const bridge = _errorBridge.__pyreon_report_error__
    if (typeof bridge === 'function') bridge(err, 'effect')
  } finally {
    _t.e = frame
    _t.n = inner
    _c.o = cleanupWindow
    _c.c = cleanups
  }
}

export function setErrorHandler(fn: (err: unknown) => void): void {
  _userErrorHandler = fn
}

/** Dev only: what the warning about an endless loop calls an effect (`reportDropped` in batch.ts). */
function nameRun(run: QueuedEffect, options: EffectOptions | undefined): void {
  const at = options?.__sourceLocation
  const label = options?.name ?? (at && `${at.file}:${at.line}`)
  if (label) run._label = label
}

/**
 * @internal `effect()` for a runtime-dom STRUCTURAL boundary (a reactive range,
 * a keyed list) whose disposer is RETURNED to an owning cleanup. Like
 * `_bind` / `_renderBind`, it does not register with the ambient
 * `EffectScope` (see "Template-owned bindings"): the returned cleanup is its
 * owner, and an open owner frame records it for the error path. Registering it
 * as well made the scope a redundant second owner, and inside a `<For>` row it
 * was the ONLY thing that registered, so every row holding a conditional cell
 * (`{done() ? <a/> : <b/>}`) kept an `EffectScope`, its array and a stop
 * closure for nothing. An enclosing effect run still collects it as an inner
 * effect, exactly as `effect()` does. Never use it for an effect whose
 * disposer is dropped.
 *
 * `keep` is for a boundary that can KEEP its content on a re-run (`_cond`): what
 * a run registers (inner effects, `onCleanup`s) belongs to the content it built,
 * so the next run does not end it. The boundary ends it with `dispose(true)`
 * before it builds other content; a run that throws and `dispose()` end it as
 * well. Its `fn` returns no cleanup: there is room for one only.
 */
export function _effectOwned(fn: () => (() => void) | void): Effect
export function _effectOwned(fn: () => void, keep: true): KeepingEffect
export function _effectOwned(fn: () => (() => void) | void, keep?: true): Effect {
  return effect(fn, keep ? KEEPING : OWNED)
}

/** @internal The handle of an effect whose runs keep what they registered. */
export interface KeepingEffect extends Effect {
  dispose(): void
  /** End only what the runs registered, and say whether there was anything. The effect stays. */
  dispose(contentOnly: true): boolean
}

/** The options identities `_effectOwned` passes; nothing reads their fields. */
const OWNED: EffectOptions = {}
const KEEPING: EffectOptions = {}

export function effect(
  fn: () => (() => void) | void,
  options?: EffectOptions,
): Effect {
  // Async effect callbacks: the tracking context is the synchronous frame around
  // fn's top half, so reads after the first `await` are never tracked. The
  // constructor-name check catches it at registration without invoking anything.
  if (process.env.NODE_ENV !== 'production') {
    if (fn.constructor && fn.constructor.name === 'AsyncFunction') {
      // oxlint-disable-next-line no-console
      console.warn(
        '[pyreon] effect() received an async function. Signal reads after the first `await` are NOT tracked — only the synchronous prefix is. ' +
          'Read every tracked signal BEFORE any await, or split into separate effects, or use `watch(source, asyncCb)` for async-in-callback patterns.',
      )
    }
  }

  // Capture the scope at creation time — remains correct during future re-runs
  // even after setCurrentScope(null) has been called post-setup.
  // Not `getCurrentScope()`: that PINS the scope (see scope.ts).
  const scope = _currentScope()
  // Capture the context owner + hook at SETUP; re-runs restore it before
  // invoking fn (see the module header).
  const snapshot = _c.s ? _c.s.capture() : null
  let disposed = false
  // Bit 1: the first run is not over. Bit 2: runs keep what earlier ones
  // registered (`_effectOwned`'s `keep`). Bit 4: the first run is going on. Bit 8:
  // it was asked for another one. One variable: each is a slot in every effect.
  let mode = options === KEEPING ? 3 : 1
  let cleanup: (() => void) | undefined
  // Local deps array — avoids WeakMap overhead (like renderEffect). `let`: the
  // first run re-points it at an exact-size copy (`exactDeps`).
  let deps: SubscriberHost[] = []

  let cleanups: (() => void)[] | undefined
  // Inner effects created during this effect's body — disposed on outer re-run
  // and on outer dispose, else they leak across outer lifecycle boundaries.
  let innerEffects: Effect[] | null = null

  const runCleanup = () => {
    // Taken first: a cleanup that disposes this effect (it unmounts the app)
    // comes back here, and must not run a second time.
    const inner = innerEffects
    const list = cleanups
    const last = cleanup
    innerEffects = null
    cleanups = cleanup = undefined
    if (inner) _disposeAll(inner)
    if (list) _disposeAll(list)
    if (last) _disposeAll([last])
  }

  // oxlint-disable-next-line complexity -- the body of every effect run: a split would add a call to each run, or a closure to each effect
  const body = () => {
    if (disposed) return
    if (mode & 1 && _b.f !== 3) {
      if (mode & 4) {
        mode |= 8
        return
      }
      mode |= 4
    } else if (_waits((run as QueuedEffect)._o, run, snapshot)) return
    // Most effects hold nothing to tear down between runs; skip the call.
    if (mode === 0 && (innerEffects || cleanups || cleanup)) {
      runCleanup()
      // A cleanup may dispose its own effect: then there is no next run.
      if (disposed) return
    }
    const owner = _b.o
    _b.o = run
    if (process.env.NODE_ENV !== 'production') {
      _countSink.__pyreon_count__?.('reactivity.effectRun')
      _rdRecordFire(run)
    }
    let end = false
    // Open LAZY inner-effect + onCleanup windows (nothing allocated until
    // actually used), saved/restored so nested runs can't clobber this one.
    const outerCollector = getInnerEffectCollector()
    setInnerEffectCollector(LAZY_INNER)
    const prevCleanupWindow = _c.o
    const prevCleanupCollector = _c.c
    _c.o = true
    _c.c = null
    try {
      // First run COLLECTS deps; re-runs VERIFY them positionally (zero Set ops
      // in the steady state). The first run is inside the synchronous mount where
      // the context stack is still intact, so it calls fn directly; re-runs happen
      // after mountReactive truncated the stack and need it restored.
      let ret: (() => void) | void
      if (mode & 1) {
        const collected = deps
        try {
          ret = runCollect(run, collected, fn)
        } finally {
          deps = exactDeps(collected)
        }
      } else {
        ret = runVerify(run, deps, fn, snapshot)
      }
      if (typeof ret === 'function') cleanup = ret
    } catch (err) {
      // Kept content that was not finished is never shown: end it below.
      end = (mode & 2) !== 0
      const pass = (run as QueuedEffect)._vg
      const tell = () => _errorHandler(err, run, disposed ? undefined : pass)
      // A boundary shows it only when the effect is still there after the update.
      if (_b.x) _reportLater(tell)
      else tell()
    } finally {
      _b.o = owner
      // What this run registered is APPENDED, never assigned: an effect that
      // keeps its content still holds what earlier runs registered. Assigning
      // dropped it: an inner effect nobody could dispose, not even
      // `scope.dispose()`. Cleanups registered before a throw are kept too.
      const own = _c.c
      _c.o = prevCleanupWindow
      _c.c = prevCleanupCollector
      if (own !== null) cleanups = cleanups === undefined ? own : cleanups.concat(own)
      const mine = getInnerEffectCollector()
      if (mine !== LAZY_INNER && mine !== null)
        innerEffects = innerEffects === null ? (mine as Effect[]) : innerEffects.concat(mine as Effect[])
      setInnerEffectCollector(outerCollector)
      // Disposed while this run was on the stack (by its own body, or by the
      // owning scope stopping): `dispose()` released what the effect held THEN,
      // but the run went on registering — inner effects, cleanups, the returned
      // cleanup, subscriptions from later reads. Nothing would dispose them
      // again, so release them now. Every registration channel of a run is
      // collected above, so this one check covers them all.
      if (disposed || end) runCleanup()
      if (disposed) cleanupLocalDeps(deps, run)
      // Notify scope after each reactive re-run (not the initial synchronous run)
      // so onUpdate hooks fire after the DOM has settled. In the `finally`: the
      // first run is over too when the app's error handler throws.
      if (mode & 1) mode &= ~5
      else scope?.notifyEffectRan()
    }
  }
  // What the sources call, and the identity they know this effect by.
  const run = _bound(body)

  let _effectId: number | undefined
  if (process.env.NODE_ENV !== 'production')
    // skipFrames=1: skip the `effect()` / `renderEffect()` frame, capture the user's call site.
    // Prefer build-time-injected location over the ~2.2µs stack-capture
    // fallback. @pyreon/vite-plugin's `injectSignalNames` rewrites
    // `effect(() => …)` to `effect(() => …, { __sourceLocation: {…} })`.
    _effectId = _rdRegister(
      run,
      'effect',
      null,
      run,
      options?.name,
      options?.__sourceLocation ?? _captureCallerLocation(1),
    )

  // Create the batch queue's intrusive flags (`_eq`, `_vg` — see batch.ts) up
  // front. Created lazily on first enqueue they cost the same bytes once an
  // effect has been queued, but V8 dispatched the queued runs measurably slower
  // (wide fan-out, 1 signal → 100 effects: ~2,090 → ~1,790 ns per write; either
  // flag alone recovers only half). The price is ~40 B on an effect that is
  // never queued — one whose signal writes all run it directly, outside a batch.
  // `_o` (the owner, see "Content waits for its owner" in batch.ts) is the third
  // slot of the same allocation, so it adds no bytes.
  const flags = run as QueuedEffect
  flags._eq = 0
  flags._vg = _b.f ? -_b.g : 0 // made in a flush, see `PASS_BUDGET`
  _b.p |= 8
  flags._o = _b.o
  if (process.env.NODE_ENV !== 'production') nameRun(flags, options)

  body()

  const e: Effect = {
    dispose(contentOnly?: unknown): unknown {
      // The teardown is not the disposer's code: it runs where the effect runs,
      // and its reads link to nobody. (`runCleanup` reports what throws; it does
      // not throw.) Same guard as `run`: most effects hold nothing to tear down.
      const holds = innerEffects || cleanups || cleanup
      // Only a keeping effect has this form. To any other, `true` is a value a
      // caller passed along (`saved.then(e.dispose)`), and the effect ends.
      const stays = contentOnly === true && (mode & 2) !== 0
      // Before the cleanups: one that writes what this effect reads must not run
      // it again.
      if (!stays) disposed = true
      if (holds) _tearDown(run, runCleanup)
      if (stays) return !!holds
      if ((globalThis as WithUsers).__PYREON_USERS__ !== false) _b.w?.(run)
      // Whoever still holds this effect (a detached inner one) must not hold
      // everything above it too.
      flags._o = null
      cleanupLocalDeps(deps, run)
    },
  }

  // Dev-only: mirror the reactive-graph node id onto the returned Effect handle
  // so `@pyreon/testing`'s `expectEffect(e)` can target this effect's fire count
  // (the internal `run` closure carries `__pxRdId` but isn't returned).
  if (process.env.NODE_ENV !== 'production') {
    Object.defineProperty(e, '__pxRdId', {
      value: _effectId,
      enumerable: false,
      configurable: true,
    })
  }

  // If we're inside another effect's run, register with it so the outer disposes
  // this inner automatically. The collector is `null` inside `runUntracked`, so
  // work that explicitly opted out of the outer reactive context falls through
  // to scope.add — that's what keeps child component effects mounted inside
  // `mountFor`'s `runUntracked` wrap alive across the For's next re-run.
  registerEffectHere(e, options === OWNED || options === KEEPING)
  // After that: a scope that the first run stopped ends the effect there.
  if (mode & 8) {
    mode &= 2
    askedRun(run)
  }

  return e
}

/**
 * The run that the first run of `run` asked for: it wrote what it had read. That
 * update can reach other readers, and one of them can throw. The error is
 * reported and not thrown at the creator, which would then have no disposer for
 * a run that stays subscribed.
 */
function askedRun(run: () => void): void {
  try {
    _b.a!(run)
  } catch (err) {
    _errorHandler(err)
  }
}

/** The binding whose requested run is going on, and what that run threw. */
let asked: (() => void) | null = null
let askedError: { err: unknown } | null = null

/**
 * `askedRun` for a binding, which has no error handler of its own: what its own run
 * throws ends it and is thrown at the creator, as by the first run. So the
 * `<ErrorBoundary>` around the creator catches it.
 */
function askedBinding(run: QueuedEffect): void {
  const outer = asked
  const outerError = askedError
  run._ag = false
  asked = run
  askedError = null
  askedRun(run)
  const own = askedError as { err: unknown } | null
  asked = outer
  askedError = outerError
  if (own !== null) throw own.err
}

/**
 * @internal Has the run that is going on written what it had read? Then another one
 * follows, and what this one returns is out of date already.
 */
export function _isAsked(): boolean {
  const run = _t.e as QueuedEffect | null

  return run !== null && (run._ag === true || run._eq === 1 || run._eq === 2)
}

/**
 * Register a new effect with the CURRENT frame: the enclosing run's inner
 * window, else the scope — or, for an `owned` effect, an open owner frame
 * instead of the scope (see `_effectOwned`).
 */
function registerEffectHere(e: Effect, owned = false): void {
  const collector = getInnerEffectCollector()
  if (collector !== null) {
    if (collector === LAZY_INNER) {
      // First nested effect of the enclosing run — materialize the real
      // array now (the lazy-window swap; the sentinel itself is never
      // mutated).
      setInnerEffectCollector([e])
    } else {
      ;(collector as Effect[]).push(e)
    }
  } else if (owned) {
    if (_of.d > 0) _of.l.push(e.dispose)
  } else {
    // Otherwise auto-register with the active EffectScope (if any)
    _ownerScope()?.add(e)
  }
}

/**
 * What a run captured with `_captureRun`: the effects it created and the
 * `onCleanup` callbacks it registered (`null` = none). It is also the owner of the
 * content that run built: it stands for the run that will take the content over.
 * @internal
 */
export interface RunCapture extends OwnerToBe {
  inner: Effect[] | null
  cleanups: (() => void)[] | null
}

/** @internal All fields at once: one shape, and no second allocation. */
export function _newRun(): RunCapture {
  return { inner: null, cleanups: null, _eq: 0, _o: _b.o }
}

/**
 * Run `fn` inside the same inner-effect and `onCleanup` windows an `effect()`
 * run opens, and record what it registered in `out` instead of letting it
 * reach the caller's frame. Pair with `_releaseRun` in whichever frame ends up
 * OWNING that work — so code evaluated once, before its owner is known (an
 * accessor child classified at mount), registers exactly where a call made in
 * that owner would have.
 * @internal
 */
export function _captureRun<T>(fn: () => T, out: RunCapture): T {
  const outerCollector = getInnerEffectCollector()
  setInnerEffectCollector(LAZY_INNER)
  const token = _enterCleanupFrame()
  const owner = _b.o
  _b.o = out
  try {
    return fn()
  } finally {
    _b.o = owner
    out.cleanups = _exitCleanupFrame(token)
    const mine = getInnerEffectCollector()
    out.inner = mine !== LAZY_INNER && mine !== null ? (mine as Effect[]) : null
    setInnerEffectCollector(outerCollector)
  }
}

/**
 * Register what `_captureRun` recorded with the CURRENT frame, in creation
 * order, as if it had been created here. From now on its content waits for what
 * is running here ("Content waits for its owner" in batch.ts): without that,
 * content built for a slot ran once more before the slot that removes it.
 * @internal
 */
export function _releaseRun(cap: RunCapture): void {
  cap._o = _b.o
  cap._eq = 0
  if (cap.inner !== null) {
    _b.p |= 8
    for (const e of cap.inner) registerEffectHere(e)
  }
  if (cap.cleanups !== null) for (const c of cap.cleanups) onCleanup(c)
  cap.inner = null
  cap.cleanups = null
}

/**
 * `call(at, read)`, the value of a text slot, called in the run of its binding: what
 * `read` builds is content of that slot and waits for it. The link from there to the
 * slot's own owner costs a binding memory, so a slot gets it only once `read` built
 * something. Almost every slot only ever reads text.
 * @internal
 */
export function _slotValue<A, R>(call: (at: A, read: () => R) => R, at: A, read: () => R): R {
  const slot = _t.e as QueuedEffect
  const owner = _b.o
  const did = _b.p
  _b.o = slot
  _b.p = 0
  try {
    return call(at, read)
  } finally {
    if (_b.p & 8 && slot._o === undefined) slot._o = owner
    _b.p |= did
    _b.o = owner
  }
}

/** @internal End what `_captureRun` recorded: nobody uses what that run returned. */
export function _dropRun({ inner, cleanups }: RunCapture): void {
  runUntracked(() => {
    if (inner) _disposeAll(inner)
    if (cleanups) _disposeAll(cleanups)
  })
}

/**
 * The disposer `renderEffect` and `_bind` return for a DEAD binding: one whose
 * first run tracked no dependency. Nothing can re-run such a binding (a re-run
 * is only ever scheduled by a tracked source), so it owns no subscription to
 * remove; keeping its closures, deps array and scope entry alive until unmount
 * would be pure waste. Compiled templates hit this for every binding that
 * reads only static props (`<FormRow label="Name" />` → `_bindProp(props,
 * 'label', …)`), which is most bindings on a design-system page.
 *
 * Shared and idempotent. Callers that layer their own teardown on top compare
 * against it (`dispose === _noopDispose`) to drop their wrapper too. Do not
 * store disposers keyed by identity: every dead binding returns this function.
 */
export const _noopDispose = (): void => {}

// ─── Template-owned bindings ─────────────────────────────────────────────────
// A render binding created by a compiled template or a runtime-dom mount
// helper has exactly ONE owner: the cleanup it is returned to (the template's
// `return () => { __d0(); … }`, an element's prop cleanup, a text binding's
// disposer). Registering it with the ambient `EffectScope` as well made the
// scope a redundant second owner and kept a `[dispose]` array (28 B, 100 B
// once it grows) alive per component for nothing.
//
// The one thing that second owner did was dispose bindings on an ERROR path:
// a setup or render that throws after building a template never hands the
// template's cleanup to anyone. An OWNER FRAME covers exactly that window.
// `mountComponent` (and a `<For>` row callback) opens one; every owned binding
// created while it is open is recorded; a throw disposes what was recorded
// since the frame opened, and a normal exit forgets it. Frames nest strictly
// (synchronous try/finally), so a frame owns `l[mark..]` — LIFO by mark, never
// by `pop()` — and the list is empty whenever no mount is on the stack.
// Nothing is retained past the frame: the list holds references only while a
// mount is running.
//
// What a write starts is no part of the build that wrote, so a flush closes the
// frame (`drainQueuesLocked`): another part of the page that a setup updates
// keeps its bindings when that setup throws.
interface OwnerFrame {
  /** Open frames. Bindings are recorded only while this is > 0. */
  d: number
  /** Disposers recorded by the open frames, oldest first. */
  l: (() => void)[]
}

/** @internal `_of.l.length` is the mark `_ownEnd` takes. */
export const _of: OwnerFrame = { d: 0, l: [] }

/**
 * @internal Open an owner frame (see above). Returns the mark to pass to
 * `_closeOwnerFrame` (or `_leaveOwnerFrame`) on a normal exit or `_abortOwnerFrame` on a throw —
 * exactly one of them, exactly once.
 */
export function _openOwnerFrame(): number {
  _of.d++
  return _of.l.length
}

/** @internal Normal exit: the bindings recorded since `mark` are owned by their cleanups now. */
export function _closeOwnerFrame(mark: number): void {
  _of.d--
  _of.l.length = mark
}

/**
 * @internal Normal exit into the frame around it, which still owns what was recorded. Without one it is forgotten, down
 * to `mark`: what is below belongs to a build that a flush has set aside.
 */
export function _leaveOwnerFrame(mark: number): void {
  if (--_of.d === 0) _of.l.length = mark
}

/** @internal Error exit: dispose every binding recorded since `mark`, oldest first. */
export function _abortOwnerFrame(mark: number): void {
  _of.d--
  const l = _of.l
  if (l.length <= mark) return
  const taken = l.splice(mark)
  for (const dispose of taken) dispose()
}

/**
 * @internal A finished part of the page (a component, a boundary) hands its END to the open frame: one entry in place
 * of everything recorded since `mark`, which that end covers. A throw later in the build then ends the part whole,
 * once, and its own content is never ended a second time. Returns `end`.
 */
export function _ownEnd<T extends () => void>(mark: number, end: T): T {
  if (_of.d > 0) {
    _of.l.length = mark
    _of.l.push(end)
  }

  return end
}

/**
 * @internal Record a disposer that is not a binding's own. Its owner runs it at
 * the unmount; the open frame runs it when the mount throws before that owner
 * has it. Outside a mount this does nothing.
 */
export function _recordOwned(dispose: () => void): void {
  if (_of.d > 0) _of.l.push(dispose)
}

/** The life of a binding, in one variable. */
const enum BIND {
  Live = 0,
  /** Its first run is going on. */
  First = 1,
  /** And something asked for another one. */
  Again = 2,
  Disposed = 3,
}

type BindState = BIND

/**
 * Static-dep binding — compiler helper for template expressions.
 *
 * Like renderEffect but assumes dependencies never change (true for all
 * compiler-emitted template bindings like `_tpl()` text/attribute updates).
 *
 * Tracks dependencies only on the first run. Re-runs skip cleanup, re-tracking,
 * and tracking context save/restore entirely — just calls `fn()` directly.
 *
 * Per re-run savings vs renderEffect:
 * - No tracking frame at all (renderEffect re-runs enter a `runVerify`
 *   frame — cheap, but still a save/restore + one compare per read)
 * - Signal reads hit `if (_t.e)` null check → instant return
 */
export function _bind(fn: () => void): () => void {
  let deps: SubscriberHost[] = []
  let state: BindState = BIND.First
  // Captured at SETUP: the provider chain is fixed then. The service itself is
  // read when a run needs it; it is installed once, before the first mount.
  const snapshot = _c.s ? _c.s.capture() : null
  // See "Content waits for its owner" in batch.ts. Let go of on dispose: a
  // disposer somebody keeps must not keep everything above the binding.
  _b.p |= 8 // a new run, see `PASS_BUDGET`
  let owner = _b.o
  const run: QueuedEffect = _bound((): void => {
    // Not live: a sibling disposed it during the flush that queued it, or its
    // first run is still going on (see `runAgain`).
    if (state !== BIND.Live && _b.f !== 3) {
      if (state === BIND.First) {
        state = BIND.Again
        run._ag = true
      }

      return
    }
    if (_waits(owner, run, snapshot)) return
    if (process.env.NODE_ENV !== 'production') _rdRecordFire(run)
    try {
      _inContext(snapshot, fn)
    } catch (err) {
      if (asked !== run) {
        _reportLater(
          _boundTo(run, () => {
            if (state === BIND.Live) _errorHandler(err, run)
          }),
        )
      } else {
        dispose()
        askedError = { err }
      }
    }
  })

  // First run: track deps so we know what to unsubscribe on dispose. We
  // intentionally call `fn` directly (not `run`) here — the synchronous
  // mount stack is already intact at this point, so restoring the captured
  // snapshot would just push the same frames again redundantly.
  // Dev: the first run is bracketed by the binding-label frame, so the DOM
  // setter it calls (`_setAttr(el, 'aria-busy', …)`) names the binding.
  if (process.env.NODE_ENV !== 'production') _rdOpenBindingFrame(run)
  const collected = deps
  try {
    runCollect(run, collected, fn)
  } catch (err) {
    // Nobody gets a disposer for a binding whose first run threw: unsubscribe
    // it now, or it stays linked and re-runs on every write as an orphan.
    state = BIND.Disposed
    cleanupLocalDeps(collected, run)
    throw err
  } finally {
    deps = exactDeps(collected)
    if (process.env.NODE_ENV !== 'production') _rdCloseBindingFrame()
  }

  const again = (state as BindState) === BIND.Again
  state = BIND.Live

  // Dead binding: the first run subscribed to nothing, so nothing can ever
  // re-run it. Drop the disposer and the scope entry (see `_noopDispose`).
  if (deps.length === 0) return _noopDispose

  // Dev: a LIVE binding is a reactive-graph node. skipFrames=1 skips `_bind`,
  // so the location is the compiled template that emitted the call. `_bind` is
  // only ever compiler-emitted for a DOM write, so it is a binding even when
  // its updater assigns the DOM without a setter (`dom`).
  if (process.env.NODE_ENV !== 'production')
    _rdRegisterBinding(run, _captureCallerLocation(1), 'dom')

  const dispose = () => {
    if (state === BIND.Disposed) return
    state = BIND.Disposed
    owner = null
    if (deps.length === 1) {
      removeSubscriber(deps[0] as SubscriberHost, run)
      deps.pop()
    } else {
      for (const h of deps) removeSubscriber(h, run)
      deps.length = 0
    }
  }
  if (process.env.NODE_ENV !== 'production') _rdTagHandle(dispose, run)

  // Template-owned: the compiled template's cleanup is the only owner, so this
  // does NOT register with the ambient scope (see "Template-owned bindings").
  if (_of.d > 0) _of.l.push(dispose)
  if (again) askedBinding(run)

  return dispose
}

/**
 * Lightweight effect for DOM render bindings.
 *
 * Differences from `effect()`: no error handler (errors propagate naturally),
 * no onUpdate notification, no onCleanup collection, no inner-effect window.
 * Re-runs use the same verify-mode dep reuse but skip that ceremony entirely.
 *
 * It DOES auto-register its disposer with the current `EffectScope`, so
 * template bindings tear down with the owning component. Returns a dispose
 * function rather than an Effect object — saves one allocation.
 */
export function renderEffect(fn: () => void): () => void {
  return renderEffectImpl(fn, false)
}

/**
 * @internal `renderEffect` for a binding whose disposer is RETURNED to an
 * owning cleanup — a compiled template's binding or a runtime-dom mount
 * helper's. It does not register with the ambient `EffectScope` (see
 * "Template-owned bindings" above); an open owner frame records it for the
 * error path instead. Never use it for an effect whose disposer is dropped.
 */
export function _renderBind(fn: () => void): () => void {
  return renderEffectImpl(fn, true)
}

function renderEffectImpl(fn: () => void, owned: boolean): () => void {
  // Same dev warning as `effect()` — signal reads after the first
  // await aren't tracked. See effect()'s docstring for full reasoning.
  if (process.env.NODE_ENV !== 'production') {
    if (fn.constructor && fn.constructor.name === 'AsyncFunction') {
      // oxlint-disable-next-line no-console
      console.warn(
        '[pyreon] renderEffect() received an async function. Signal reads after the first `await` are NOT tracked — only the synchronous prefix is. ' +
          'Read every tracked signal BEFORE any await, or split into separate effects, or use `watch(source, asyncCb)` for async-in-callback patterns.',
      )
    }
  }

  let deps: SubscriberHost[] = []
  let state: BindState = BIND.First

  // Same rationale as `_bind`: capture the external context snapshot at
  // SETUP and restore it on signal-driven re-runs so provider lookups stay
  // correct even after `mountReactive`'s cleanup truncates the global stack.
  const snapshot = _c.s ? _c.s.capture() : null
  // See "Content waits for its owner" in batch.ts. Let go of on dispose: a
  // disposer somebody keeps must not keep everything above the binding.
  _b.p |= 8 // a new run, see `PASS_BUDGET`
  let owner = _b.o

  const body = () => {
    // Not live: see `_bind`.
    if (state !== BIND.Live && _b.f !== 3) {
      if (state === BIND.First) {
        state = BIND.Again
        run._ag = true
      }

      return
    }
    if (_waits(owner, run, snapshot)) return
    // What this run creates is content of the same owner.
    const outer = _b.o
    _b.o = owner
    if (process.env.NODE_ENV !== 'production') _rdRecordFire(run)
    // Re-run: VERIFY the previous dep list positionally (zero Set ops in
    // the steady state) instead of the old cleanup-all + re-track pair.
    try {
      runVerify(run, deps, fn, snapshot)
    } catch (err) {
      if (asked !== run) {
        _reportLater(
          _boundTo(run, () => {
            if (state === BIND.Live) _errorHandler(err, run)
          }),
        )
      } else {
        dispose()
        askedError = { err }
      }
    } finally {
      _b.o = outer
      // Disposed during this run (see `effect`): reads after the dispose
      // re-subscribed it.
      if ((state as BindState) === BIND.Disposed) cleanupLocalDeps(deps, run)
    }
  }
  const run: QueuedEffect = _bound(body)

  // First run: `fn` directly, as in `_bind`. Dev: it is bracketed by the
  // binding-label frame (the DOM setter it calls names the binding), and only a
  // LIVE binding is registered, after the run, once its deps are known: a dead
  // one would stay in the graph as a node that never fires.
  if (process.env.NODE_ENV !== 'production') _rdOpenBindingFrame(run)
  const collected = deps
  try {
    runCollect(run, collected, fn)
  } catch (err) {
    // As `_bind`: a first run that threw leaves no subscribed orphan behind.
    state = BIND.Disposed
    cleanupLocalDeps(collected, run)
    throw err
  } finally {
    deps = exactDeps(collected)
    if (process.env.NODE_ENV !== 'production') _rdCloseBindingFrame()
  }
  const again = (state as BindState) === BIND.Again
  state = BIND.Live

  // Dead binding (see `_noopDispose`): no dependency was
  // tracked on the first run, so no signal can ever schedule `run` again.
  if (deps.length === 0) return _noopDispose

  // skipFrames=2: skip this frame and the `renderEffect()` / `_renderBind()`
  // wrapper, capture the caller's site.
  if (process.env.NODE_ENV !== 'production')
    _rdRegisterBinding(run, _captureCallerLocation(2))

  const dispose = () => {
    if (state === BIND.Disposed) return
    state = BIND.Disposed
    owner = null
    // Only a slot that built something has it.
    if (run._o) run._o = null
    if (deps.length === 1) {
      removeSubscriber(deps[0] as SubscriberHost, run)
      deps.pop()
    } else {
      for (const h of deps) removeSubscriber(h, run)
      deps.length = 0
    }
  }
  if (process.env.NODE_ENV !== 'production') _rdTagHandle(dispose, run)

  if (owned) {
    if (_of.d > 0) _of.l.push(dispose)
  } else {
    // Auto-register with scope so render effects are disposed during teardown
    _ownerScope()?.add(dispose)
  }
  if (again) askedBinding(run)

  return dispose
}
