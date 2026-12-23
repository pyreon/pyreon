import {
  _captureCallerLocation,
  _rdCloseBindingFrame,
  _rdOpenBindingFrame,
  _rdRecordFire,
  _rdRegister,
  _rdRegisterBinding,
  _rdTagHandle,
} from './reactive-devtools'
import { _bound, _currentScope, _disposeAll, _ownerScope, _tearDown } from './scope'
import {
  exactDeps,
  getInnerEffectCollector,
  removeSubscriber,
  runCollect,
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
// useMode/useTheme/useRouter on every update. reactivity sits below core, so
// core registers the capture/restore pair via `setSnapshotCapture`; when unset,
// effects skip context handling entirely.
export interface ReactiveSnapshotCapture {
  capture: () => unknown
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

// Global handler for unhandled errors thrown inside effects; defaults to
// console.error so failures are never silently swallowed. Two surfaces fire on
// every error: the legacy `setErrorHandler` handler, and a globalThis bridge
// `__pyreon_report_error__` that `@pyreon/core` installs so effect errors reach
// the same telemetry pipeline as component errors. globalThis-based to avoid an
// upward import. New consumers should prefer core's `registerErrorHandler`.

interface PyreonErrorBridge {
  __pyreon_report_error__?: (err: unknown, phase: 'effect') => void
}

const _errorBridge = globalThis as PyreonErrorBridge

function _defaultErrorHandler(err: unknown): void {
  // Last-resort reporter — MUST fire in production too. Silently swallowing an
  // uncaught effect error is a serious bug; React/Vue/Solid all log in prod.
  // pyreon-lint-disable-next-line pyreon/dev-guard-warnings
  console.error('[pyreon] Unhandled effect error:', err)
}

let _userErrorHandler: ((err: unknown) => void) | undefined

export const _errorHandler: (err: unknown) => void = (err) => {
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
    // 1. User-set or default direct handler.
    ;(_userErrorHandler ?? _defaultErrorHandler)(err)
    // 2. Global telemetry bridge (installed by @pyreon/core's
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

/** Two returned cleanups of one effect (a run re-entered by its own write): run both. */
function chainCleanup(first: () => void, second: () => void): () => void {
  return () => {
    try {
      first()
    } catch (err) {
      _errorHandler(err)
    }
    second()
  }
}

/** Remove an effect from all dependency subscriber sets (local deps array). */
function cleanupLocalDeps(deps: SubscriberHost[], fn: () => void): void {
  if (deps.length === 1) {
    removeSubscriber(deps[0] as SubscriberHost, fn)
    deps.pop()
  } else if (deps.length > 1) {
    for (let i = 0; i < deps.length; i++) removeSubscriber(deps[i] as SubscriberHost, fn)
    deps.length = 0
  }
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
 * well.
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
  const cap = _c.s
  const snapshot = cap ? cap.capture() : null
  // Pre-build the restore wrapper ONCE at setup instead of allocating a
  // `() => restore(...)` closure on every non-first run.
  const fnToRunReplay: () => (() => void) | void =
    snapshot !== null && cap ? () => cap.restore(snapshot, fn) : fn
  let disposed = false
  // Bit 1: the first run is still to come. Bit 2: runs keep what earlier ones
  // registered (`_effectOwned`'s `keep`). One variable: each is a slot in every effect.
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
    if (process.env.NODE_ENV !== 'production') {
      _countSink.__pyreon_count__?.('reactivity.effectRun')
      _rdRecordFire(run)
    }
    // Most effects hold nothing to tear down between runs; skip the call.
    if (mode < 2 && (innerEffects || cleanups || cleanup)) runCleanup()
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
        ret = runVerify(run, deps, fnToRunReplay)
      }
      if (typeof ret === 'function') cleanup = cleanup === undefined ? ret : chainCleanup(cleanup, ret)
    } catch (err) {
      // Kept content that was not finished is never shown: end it below.
      end = mode > 1
      _errorHandler(err)
    } finally {
      // What this run registered is APPENDED, never assigned: a run can be
      // re-entered (an effect that writes a signal it read during its first
      // run re-runs nested inside it), and the nested run has already stored
      // its own inner effects and cleanups here. Assigning dropped them — an
      // inner effect nobody could dispose, not even `scope.stop()`. Cleanups
      // registered before a throw are kept too (they used to be dropped).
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
    }
    // Notify scope after each reactive re-run (not the initial synchronous run)
    // so onUpdate hooks fire after the DOM has settled.
    if (mode & 1) mode--
    else scope?.notifyEffectRan()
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
  ;(run as { _eq?: number; _vg?: number })._eq = 0
  ;(run as { _eq?: number; _vg?: number })._vg = 0

  body()

  const e: Effect = {
    dispose(contentOnly?: unknown): unknown {
      // The teardown is not the disposer's code: it runs where the effect runs,
      // and its reads link to nobody. (`runCleanup` reports what throws; it does
      // not throw.) Same guard as `run`: most effects hold nothing to tear down.
      const holds = innerEffects || cleanups || cleanup
      // Only a keeping effect has this form. To any other, `true` is a value a
      // caller passed along (`saved.then(e.dispose)`), and the effect ends.
      const stays = contentOnly === true && mode > 1
      // Before the cleanups: one that writes what this effect reads must not run
      // it again.
      if (!stays) disposed = true
      if (holds) _tearDown(run, runCleanup)
      if (stays) return !!holds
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

  return e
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
 * `onCleanup` callbacks it registered (`null` = none).
 * @internal
 */
export interface RunCapture {
  inner: Effect[] | null
  cleanups: (() => void)[] | null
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
  try {
    return fn()
  } finally {
    out.cleanups = _exitCleanupFrame(token)
    const mine = getInnerEffectCollector()
    out.inner = mine !== LAZY_INNER && mine !== null ? (mine as Effect[]) : null
    setInnerEffectCollector(outerCollector)
  }
}

/**
 * Register what `_captureRun` recorded with the CURRENT frame, in creation
 * order, as if it had been created here.
 * @internal
 */
export function _releaseRun(cap: RunCapture): void {
  if (cap.inner !== null) for (const e of cap.inner) registerEffectHere(e)
  if (cap.cleanups !== null) for (const c of cap.cleanups) onCleanup(c)
  cap.inner = null
  cap.cleanups = null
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
interface OwnerFrame {
  /** Open frames. Bindings are recorded only while this is > 0. */
  d: number
  /** Disposers recorded by the open frames, oldest first. */
  l: (() => void)[]
}

const _of: OwnerFrame = { d: 0, l: [] }

/**
 * @internal Open an owner frame (see above). Returns the mark to pass to
 * `_closeOwnerFrame` on a normal exit or `_abortOwnerFrame` on a throw —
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

/** @internal Error exit: dispose every binding recorded since `mark`, oldest first. */
export function _abortOwnerFrame(mark: number): void {
  _of.d--
  const l = _of.l
  if (l.length <= mark) return
  const taken = l.splice(mark)
  for (const dispose of taken) dispose()
}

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
  let disposed = false

  // Capture the snapshot AND the hook reference at SETUP, so re-runs dispatch
  // directly instead of re-checking the module-level hook. `cap` is a stable
  // closure capture for this binding's lifetime — a later
  // `setSnapshotCapture(null)` doesn't disturb it, matching setup-time
  // semantics (the provider chain is fixed at setup).
  const cap = _c.s
  const snapshot = cap ? cap.capture() : null

  // Pre-pick the run body at setup so re-runs do a disposed-check + direct
  // dispatch only, with no per-fire branch. The `if (disposed) return` guard
  // covers the narrow window where a sibling disposes this effect during the
  // same flush (dispose normally removes the notify before its run).
  const run = _bound(
    snapshot !== null && cap
      ? () => {
          /* v8 ignore next */
          if (disposed) return
          if (process.env.NODE_ENV !== 'production') _rdRecordFire(run)
          cap.restore(snapshot, fn)
        }
      : () => {
          /* v8 ignore next */
          if (disposed) return
          if (process.env.NODE_ENV !== 'production') _rdRecordFire(run)
          fn()
        },
  )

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
    disposed = true
    cleanupLocalDeps(collected, run)
    throw err
  } finally {
    deps = exactDeps(collected)
    if (process.env.NODE_ENV !== 'production') _rdCloseBindingFrame()
  }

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
    if (disposed) return
    disposed = true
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
  let disposed = false
  let isFirstRun = true

  // Same rationale as `_bind`: capture the external context snapshot at
  // SETUP and restore it on signal-driven re-runs so provider lookups stay
  // correct even after `mountReactive`'s cleanup truncates the global stack.
  const snapshot = _c.s ? _c.s.capture() : null

  const trackedFn =
    snapshot !== null && _c.s
      ? () => (_c.s as ReactiveSnapshotCapture).restore(snapshot, fn)
      : fn

  const body = () => {
    if (disposed) return
    if (isFirstRun) {
      isFirstRun = false
      // First run: stack is still intact (we're inside the synchronous
      // mount), so call fn directly to avoid pushing the snapshot frames
      // a second time.
      const collected = deps
      try {
        runCollect(run, collected, fn)
      } finally {
        deps = exactDeps(collected)
      }
    } else {
      if (process.env.NODE_ENV !== 'production') _rdRecordFire(run)
      // Re-run: VERIFY the previous dep list positionally (zero Set ops in
      // the steady state) instead of the old cleanup-all + re-track pair.
      try {
        runVerify(run, deps, trackedFn)
      } finally {
        // Disposed during this run (see `effect`): reads after the dispose
        // re-subscribed it.
        if (disposed) cleanupLocalDeps(deps, run)
      }
    }
  }
  const run = _bound(body)

  // Dev: bracket the first run with the binding-label frame (the DOM setter it
  // calls names the binding), and register only a LIVE binding — after the
  // run, once its deps are known. Registering before the run (as this did)
  // left every dead binding in the graph as a never-fired node, and coverage
  // reported each as "created but never executed".
  // The frame closes in a `finally`, so a first run that throws does not leave
  // it open to collect later, unrelated writes. That try/finally sits in the
  // dev branch only: Bun's minifier keeps an emptied `finally {}`. The outer
  // try/catch runs in both builds: a first run that throws disposes the
  // binding before the error leaves.
  try {
    if (process.env.NODE_ENV !== 'production') {
      _rdOpenBindingFrame(run)
      try {
        body()
      } finally {
        _rdCloseBindingFrame()
      }
    } else body()
  } catch (err) {
    // As `_bind`: a first run that threw leaves no subscribed orphan behind.
    disposed = true
    cleanupLocalDeps(deps, run)
    throw err
  }

  // Dead binding (see `_noopDispose`): no dependency was
  // tracked on the first run, so no signal can ever schedule `run` again.
  if (deps.length === 0) return _noopDispose

  // skipFrames=2: skip this frame and the `renderEffect()` / `_renderBind()`
  // wrapper, capture the caller's site.
  if (process.env.NODE_ENV !== 'production')
    _rdRegisterBinding(run, _captureCallerLocation(2))

  const dispose = () => {
    if (disposed) return
    disposed = true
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

  return dispose
}
