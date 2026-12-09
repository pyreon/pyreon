import {
  _captureCallerLocation,
  _rdCloseBindingFrame,
  _rdOpenBindingFrame,
  _rdRecordFire,
  _rdRegister,
  _rdRegisterBinding,
  _rdTagHandle,
} from './reactive-devtools'
import { _errorHandler, setErrorHandler } from './errors'
import {
  F_DIRTY,
  F_DISPOSED,
  F_PENDING,
  F_QUEUED,
  F_RUNNING,
  F_STATIC,
  type Link,
  type WatcherNode,
  _b,
  _cx,
  _disposerOf,
  _owner,
  type Owned,
  _report,
  _t,
  endBatch,
  purgeDeps,
  settleFirstRun,
  settleUnread,
  unconfirmed,
  unlinkAllDeps,
} from './graph'
import { type EffectScope, _currentScope, _ownerScope } from './scope'

export { _errorHandler, setErrorHandler }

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


// Inner-effect collector state lives on `_t` (graph.ts) so `runUntracked` can
// suspend it in lock-step with `_t.e`.

/**
 * An `effect()`: the node in the graph, the handle `effect()` returns, and
 * what the scope (or the enclosing effect) stores to dispose it. Methods live
 * on the prototype; per effect there is this one object plus one `Link` per
 * dependency.
 */
class EffectNode implements WatcherNode, Effect {
  // Property names do not minify, and this class is on every page that runs an
  // effect, so the fields and methods only this class touches have short
  // names (each documented here). The fields without an initializer are
  // `declare`d: the constructor assigns them, so a class field would only add
  // a redundant `undefined` define (and its bytes) first.
  declare _f: number
  _dh: Link | null = null
  _dt: Link | null = null
  declare _fn: () => (() => void) | void
  /** `ret`: the cleanup the last run returned. */
  _ret: (() => void) | undefined = undefined
  /** `onc`: the `onCleanup` callbacks registered by the last run. */
  _onc: (() => void)[] | null = null
  /** `in`: inner effects, created by the last run (disposed before the next one). */
  _in: Effect[] | null = null
  /** The scope current at creation: `onUpdate` hooks after each re-run. */
  declare _scope: EffectScope | null
  /** Context snapshot captured at creation, restored around re-runs. */
  declare _sn: unknown
  /** The run this effect was created in (see OWNERSHIP in graph.ts). */
  declare _o: Owned | null

  constructor(fn: () => (() => void) | void, scope: EffectScope | null, snap: unknown) {
    this._f = 0
    // The run this effect is created in owns it (see OWNERSHIP in graph.ts).
    this._o = (_t.e ?? _t.u) as Owned | null
    this._fn = fn
    this._scope = scope
    this._sn = snap
  }

  /** At its queue turn: run if a source it read changed. */
  run(): void {
    const f = this._f
    if ((f & F_DISPOSED) !== 0) return
    if ((f & F_DIRTY) !== 0 || ((f & F_PENDING) !== 0 && _cx.k(this))) this._x(false)
    else this._f &= ~F_PENDING
  }

  _x(first: boolean): void {
    if (process.env.NODE_ENV !== 'production') {
      _countSink.__pyreon_count__?.('reactivity.effectRun')
      _rdRecordFire(this)
    }
    // Most effects hold nothing to tear down between runs; skip the call.
    if (this._in !== null || this._onc !== null || this._ret !== undefined) this._td()
    // Open LAZY inner-effect + onCleanup windows (nothing allocated until
    // actually used), saved/restored so nested runs can't clobber this one.
    const outerCollector = _t.n
    _t.n = LAZY_INNER
    const prevCleanupWindow = _c.o
    const prevCleanupCollector = _c.c
    _c.o = true
    _c.c = null
    const prevSub = _t.e
    _t.e = this
    this._dt = null
    this._f = (this._f & ~(F_DIRTY | F_PENDING)) | F_RUNNING
    let ok = false
    try {
      // The first run is inside the synchronous mount where the context stack
      // is still intact, so it calls fn directly; re-runs happen after
      // mountReactive truncated the stack and need it restored.
      const snap = this._sn
      const cap = _c.s
      const fn = this._fn
      const ret = !first && snap !== null && cap !== null ? cap.restore(snap, fn) : fn()
      ok = true
      // `_td` above emptied `_ret`, `_onc` and `_in`, and a node's run never
      // re-enters (a re-queue waits for the flush or `settleFirstRun`), so this
      // run's registrations are assigned, not merged.
      if (typeof ret === 'function') this._ret = ret
    } catch (err) {
      _report(err)
    } finally {
      _t.e = prevSub
      const f = this._f & ~F_RUNNING
      this._f = f
      // Disposed by its own run: drop what the run linked. A run that THREW
      // keeps its unconfirmed dependency tail (a later change to it re-runs),
      // with any stale marks on it resolved (`settleUnread`).
      if ((f & F_DISPOSED) !== 0) unlinkAllDeps(this)
      else if (ok) purgeDeps(this)
      else settleUnread(unconfirmed(this))
      this._cw(prevCleanupWindow, prevCleanupCollector, outerCollector)
      // Disposed by its own run: `_dispose` already ran the PREVIOUS run's
      // teardown, and nothing will ever run this one's — so the inner effects,
      // `onCleanup` callbacks and returned cleanup registered after the dispose
      // are torn down now instead of leaking (the inner effects stay live).
      if ((f & F_DISPOSED) !== 0) this._td()
    }
    // Notify scope after each reactive re-run (not the initial synchronous run)
    // so onUpdate hooks fire after the DOM has settled.
    if (!first) this._scope?.notifyEffectRan()
  }

  /**
   * `cw` (close windows): close the run's `onCleanup` and inner-effect
   * windows and restore the caller's, keeping what the run registered
   * (cleanups registered before a throw are kept too). Both fields are empty
   * here (see `_x`).
   */
  _cw(prevOpen: boolean, prevCollector: (() => void)[] | null, outerCollector: unknown[] | null): void {
    const own = _c.c
    _c.o = prevOpen
    _c.c = prevCollector
    if (own !== null) this._onc = own
    const mine = _t.n
    if (mine !== LAZY_INNER && mine !== null) this._in = mine as Effect[]
    _t.n = outerCollector
  }

  /** `td` (tear down): dispose the inner effects, then run the cleanups, in registration order. */
  _td(): void {
    // Teardown is not part of any run: a cleanup's reads (and an inner
    // effect's) must not link to whatever run disposed this effect. Nothing
    // here throws (each cleanup's error is reported), so no `finally`.
    const prevSub = _t.e
    _t.e = null
    const inner = this._in
    if (inner !== null) {
      this._in = null
      // Inner entries are EffectNodes (only `effect()` registers into a run's
      // window), and `_dispose` reports its cleanups' errors itself.
      for (const ie of inner) (ie as EffectNode)._dispose()
    }
    const cleanups = this._onc
    if (cleanups !== null) {
      this._onc = null
      for (const c of cleanups) {
        try {
          c()
        } catch (err) {
          _errorHandler(err)
        }
      }
    }
    const cleanup = this._ret
    if (cleanup !== undefined) {
      this._ret = undefined
      try {
        cleanup()
      } catch (err) {
        _errorHandler(err)
      }
    }
    _t.e = prevSub
  }

  _dispose(): void {
    if ((this._f & F_DISPOSED) !== 0) return
    this._td()
    this._f |= F_DISPOSED
    // Running right now (it disposed itself): the run's `finally` unlinks
    // whatever it linked after this point.
    unlinkAllDeps(this)
  }

  /**
   * The public disposer. A getter returning a bound function, because the
   * handle's `dispose` has always worked DETACHED (`onUnmount(e.dispose)`,
   * `const stop = effect(…).dispose`). Framework code calls `_dispose()`.
   */
  get dispose(): () => void {
    return _disposerOf(this)
  }

  /** Assigning `handle.dispose` (as on the old plain-object handle) shadows it. */
  set dispose(fn: () => void) {
    Object.defineProperty(this, 'dispose', { value: fn, writable: true, configurable: true, enumerable: true })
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
 */
export function _effectOwned(fn: () => (() => void) | void): () => void {
  const node = startEffect(
    fn,
    process.env.NODE_ENV !== 'production' ? { loc: _captureCallerLocation(1) } : undefined,
  )
  // One disposer, made once: the owner frame records it and the owning
  // cleanup calls it. Reading `dispose` on the node instead allocates a fresh
  // closure per read (it is a getter, so a detached `e.dispose` still works),
  // which put one allocation per row into every `<For>` clear.
  const dispose = (): void => node._dispose()
  if (process.env.NODE_ENV !== 'production') _rdTagHandle(dispose, node)
  registerEffectHere(node, dispose)
  return dispose
}

export function effect(
  fn: () => (() => void) | void,
  options?: EffectOptions,
): Effect {
  // skipFrames=1: skip the `effect()` frame, capture the user's call site.
  // Prefer build-time-injected location over the ~2.2µs stack-capture
  // fallback. @pyreon/vite-plugin's `injectSignalNames` rewrites
  // `effect(() => …)` to `effect(() => …, { __sourceLocation: {…} })`.
  const node = startEffect(
    fn,
    process.env.NODE_ENV !== 'production'
      ? { loc: options?.__sourceLocation ?? _captureCallerLocation(1), name: options?.name }
      : undefined,
  )
  // If we're inside another effect's run, register with it so the outer disposes
  // this inner automatically. The collector is `null` inside `runUntracked`, so
  // work that explicitly opted out of the outer reactive context falls through
  // to scope.add — that's what keeps child component effects mounted inside
  // `mountFor`'s `runUntracked` wrap alive across the For's next re-run.
  registerEffectHere(node, null)
  return node
}

/**
 * Create an effect node and run it the first time. `dev` (development builds
 * only, `undefined` in production): the call site and debug name to register.
 * One argument for both, so a production call passes no extra `undefined`.
 */
function startEffect(
  fn: () => (() => void) | void,
  dev: { loc: Parameters<typeof _rdRegister>[5]; name?: string | undefined } | undefined,
): EffectNode {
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

  // Capture the scope and the context owner at creation — both stay correct
  // during future re-runs (see the module header). Not `getCurrentScope()`:
  // that PINS the scope (see scope.ts).
  const cap = _c.s
  const node = new EffectNode(fn, _currentScope(), cap ? cap.capture() : null)

  if (process.env.NODE_ENV !== 'production') _rdRegister(node, 'effect', null, node, dev?.name, dev?.loc)

  // The first run happens inside a batch window, so a write it makes to a
  // signal it already read RE-QUEUES this effect instead of re-running it
  // nested inside itself (design D9). `settleFirstRun` then re-runs it right
  // after the first run returns — synchronously, before `effect()` returns,
  // counted by MAX_PASSES. Other effects the first run's writes reached run
  // when the outermost window closes.
  _b.d++
  try {
    node._x(true)
    if ((node._f & (F_QUEUED | F_DISPOSED)) === F_QUEUED) settleFirstRun(node)
  } finally {
    // The flush closing the window threw (another queued entry threw):
    // `effect()` throws before returning or registering the handle, so
    // nothing could ever dispose the new effect: dispose it now, as a
    // binding is.
    try {
      endBatch()
    } catch (err) {
      node._dispose()
      // oxlint-disable-next-line no-unsafe-finally -- rethrows the flush's error after disposing; the try's own completion is a plain return
      throw err
    }
  }
  return node
}

/**
 * Register a new effect with the CURRENT frame: the enclosing run's inner
 * window, else the scope — or, for an owned effect (`owned` is its disposer),
 * an open owner frame instead of the scope (see `_effectOwned`).
 */
function registerEffectHere(e: Effect, owned: (() => void) | null): void {
  const collector = _t.n
  if (collector !== null) {
    if (collector === LAZY_INNER) {
      // First nested effect of the enclosing run — materialize the real
      // array now (the lazy-window swap; the sentinel itself is never
      // mutated).
      _t.n = [e]
    } else {
      ;(collector as Effect[]).push(e)
    }
  } else if (owned !== null) {
    if (_of.d > 0) _of.l.push(owned)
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
  const outerCollector = _t.n
  _t.n = LAZY_INNER
  const token = _enterCleanupFrame()
  try {
    return fn()
  } finally {
    out.cleanups = _exitCleanupFrame(token)
    const mine = _t.n
    out.inner = mine !== LAZY_INNER && mine !== null ? (mine as Effect[]) : null
    _t.n = outerCollector
  }
}

/**
 * Register what `_captureRun` recorded with the CURRENT frame, in creation
 * order, as if it had been created here.
 * @internal
 */
export function _releaseRun(cap: RunCapture): void {
  if (cap.inner !== null) {
    for (const e of cap.inner) {
      // Created before its owner existed (a sampled first run): the run
      // releasing it owns it.
      ;(e as unknown as Owned)._o = _owner()
      registerEffectHere(e, null)
    }
  }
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
 * A render binding (`renderEffect` / `_bind`): a graph subscriber with the
 * smallest possible run — no error handler (errors propagate), no `onUpdate`
 * notification, no `onCleanup` / inner-effect windows. `_bind` bindings carry
 * `F_STATIC`: re-runs skip tracking entirely (the compiler guarantees their
 * dependencies never change).
 */
class BindingNode implements WatcherNode {
  declare _f: number
  _dh: Link | null = null
  _dt: Link | null = null
  declare _fn: () => void
  /** Context snapshot captured at creation, restored around re-runs. */
  declare _sn: unknown

  /** The run this binding was created in (see OWNERSHIP in graph.ts). */
  declare _o: Owned | null

  constructor(fn: () => void, snap: unknown, flags: number) {
    this._fn = fn
    this._sn = snap
    this._f = flags
    this._o = _owner()
  }

  run(): void {
    const f = this._f
    if ((f & F_DISPOSED) !== 0) return
    if ((f & F_DIRTY) !== 0 || ((f & F_PENDING) !== 0 && _cx.k(this))) {
      if (process.env.NODE_ENV !== 'production') _rdRecordFire(this)
      if ((f & F_STATIC) !== 0) {
        // Static deps: no tracking frame (reads see `_t.e === null` in the flush).
        this._f = (this._f & ~(F_DIRTY | F_PENDING)) | F_RUNNING
        let ok = false
        try {
          this._call()
          ok = true
        } finally {
          this._f &= ~F_RUNNING
          // A throw may have skipped reading some of its (static) deps.
          if (!ok) settleUnread(this._dh)
        }

        return
      }
      this._track()
    } else this._f &= ~F_PENDING
  }

  /** Call the body inside the setup-time context snapshot (a re-run). */
  _call(): void {
    const fn = this._fn
    const snap = this._sn
    const cap = _c.s
    if (snap !== null && cap !== null) cap.restore(snap, fn)
    else fn()
  }

  /** A tracked re-run: reset the cursor, run, drop what this run did not read. */
  _track(): void {
    const prevSub = _t.e
    _t.e = this
    this._dt = null
    this._f = (this._f & ~(F_DIRTY | F_PENDING)) | F_RUNNING
    let ok = false
    try {
      this._call()
      ok = true
    } finally {
      _t.e = prevSub
      const f = this._f & ~F_RUNNING
      this._f = f
      if ((f & F_DISPOSED) !== 0) unlinkAllDeps(this)
      else if (ok) purgeDeps(this)
      else settleUnread(unconfirmed(this))
    }
  }

  _dispose(): void {
    if ((this._f & F_DISPOSED) !== 0) return
    this._f |= F_DISPOSED
    unlinkAllDeps(this)
  }
}

/**
 * First run of a binding: tracked, inside a batch window (see `effect()`).
 *
 * One frame for what a re-run splits over `_track` / `_call`, because a first
 * run is the mount's hot path (one per text/attribute binding) and has less
 * to do: no context snapshot to restore (the mount stack is intact), and no
 * previous dependencies — every edge it links is inserted at the cursor's end,
 * so nothing sits past the cursor afterwards (`purgeDeps` would find nothing)
 * and a throw leaves nothing unconfirmed (`settleUnread` would find nothing).
 * A node disposed by its own first run drops what the run linked.
 */
function firstRun(node: BindingNode): void {
  _b.d++
  try {
    const prevSub = _t.e
    _t.e = node
    node._f |= F_RUNNING
    let ok = false
    try {
      node._fn()
      ok = true
    } finally {
      _t.e = prevSub
      const f = node._f & ~F_RUNNING
      // A first run that THREW never hands its disposer to anyone (the error
      // leaves the mount), so nothing could ever unsubscribe it: dispose it
      // here, or it stays linked and re-runs on every write as an orphan.
      node._f = ok ? f : f | F_DISPOSED
      if (!ok || (f & F_DISPOSED) !== 0) unlinkAllDeps(node)
    }
    // Re-queued by its own write (it wrote a signal it had read): settle now.
    if ((node._f & (F_QUEUED | F_DISPOSED)) === F_QUEUED) settleFirstRun(node)
  } finally {
    // When the flush closing the window throws (another queued entry threw),
    // the caller never gets the disposer, so nothing could ever unsubscribe
    // the binding: dispose it before the error leaves. (The same for an
    // effect, in `startEffect`.)
    try {
      endBatch()
    } catch (err) {
      node._dispose()
      // oxlint-disable-next-line no-unsafe-finally -- rethrows the flush's error after disposing; the try's own completion is a plain return
      throw err
    }
  }
}

/**
 * Static-dep binding — compiler helper for template expressions.
 *
 * Like renderEffect but assumes dependencies never change (true for all
 * compiler-emitted template bindings like `_tpl()` text/attribute updates).
 *
 * Tracks dependencies only on the first run. Re-runs skip tracking and the
 * tracking-frame save/restore entirely — just call `fn()` directly.
 */
export function _bind(fn: () => void): () => void {
  // Capture the snapshot at SETUP; re-runs restore it.
  const cap = _c.s
  const node = new BindingNode(fn, cap ? cap.capture() : null, F_STATIC)

  // First run: track deps so we know what to unsubscribe on dispose. The
  // synchronous mount stack is intact here, so `fn` runs without the snapshot.
  // Dev: the first run is bracketed by the binding-label frame, so the DOM
  // setter it calls (`_setAttr(el, 'aria-busy', …)`) names the binding.
  if (process.env.NODE_ENV !== 'production') _rdOpenBindingFrame(node)
  try {
    firstRun(node)
  } finally {
    if (process.env.NODE_ENV !== 'production') _rdCloseBindingFrame()
  }

  // Dead binding: the first run subscribed to nothing, so nothing can ever
  // re-run it. Drop the disposer and the scope entry (see `_noopDispose`).
  if (node._dh === null) return _noopDispose

  // Dev: a LIVE binding is a reactive-graph node. skipFrames=1 skips `_bind`,
  // so the location is the compiled template that emitted the call. `_bind` is
  // only ever compiler-emitted for a DOM write, so it is a binding even when
  // its updater assigns the DOM without a setter (`dom`).
  if (process.env.NODE_ENV !== 'production')
    _rdRegisterBinding(node, _captureCallerLocation(1), 'dom')

  const dispose = (): void => node._dispose()
  if (process.env.NODE_ENV !== 'production') _rdTagHandle(dispose, node)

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
 * Re-runs re-track (dynamic dependencies) but skip that ceremony entirely.
 *
 * It DOES auto-register its disposer with the current `EffectScope`, so
 * template bindings tear down with the owning component. Returns a dispose
 * function rather than an Effect object.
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

  // Same rationale as `_bind`: capture the external context snapshot at
  // SETUP and restore it on signal-driven re-runs so provider lookups stay
  // correct even after `mountReactive`'s cleanup truncates the global stack.
  const cap = _c.s
  const node = new BindingNode(fn, cap ? cap.capture() : null, 0)

  // Dev: bracket the first run with the binding-label frame (the DOM setter it
  // calls names the binding), and register only a LIVE binding — after the
  // run, once its deps are known. The frame closes in a `finally`, so a first
  // run that throws does not leave it open to collect later, unrelated writes.
  // The try/finally sits in the dev branch only: Bun's minifier keeps an
  // emptied `finally {}`, so a shared body would change the production output,
  // which stays the bare `firstRun(node)`.
  if (process.env.NODE_ENV !== 'production') {
    _rdOpenBindingFrame(node)
    try {
      firstRun(node)
    } finally {
      _rdCloseBindingFrame()
    }
  } else firstRun(node)

  // Dead binding (see `_noopDispose`): no dependency was tracked on the first
  // run, so no signal can ever schedule a re-run.
  if (node._dh === null) return _noopDispose

  // skipFrames=2: skip this frame and the `renderEffect()` / `_renderBind()`
  // wrapper, capture the caller's site.
  if (process.env.NODE_ENV !== 'production')
    _rdRegisterBinding(node, _captureCallerLocation(2))

  const dispose = (): void => node._dispose()
  if (process.env.NODE_ENV !== 'production') _rdTagHandle(dispose, node)

  if (owned) {
    if (_of.d > 0) _of.l.push(dispose)
  } else {
    // Auto-register with scope so render effects are disposed during teardown
    _ownerScope()?.add(dispose)
  }

  return dispose
}
