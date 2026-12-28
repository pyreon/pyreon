import { _b, _ownContent } from './batch'
import { _enterCleanupFrame, _errorHandler, _exitCleanupFrame } from './effect'
import type { RequestComputeds } from './request-computeds'
import { _rdSetOwnerReader } from './reactive-devtools'
import { _t, runUntracked } from './tracking'
/** @internal Run the disposers of something that ends; one that throws is reported and never stops the rest. */
export function _disposeAll(effects: ({ dispose(): void } | (() => void))[]): void {
  for (const e of effects) {
    try {
      if (typeof e === 'function') e()
      else e.dispose()
    } catch (err) {
      _errorHandler(err)
    }
  }
}

export class EffectScope {
  // A registered effect, or a BARE disposer function: render bindings register
  // their dispose function directly instead of wrapping it in `{ dispose }`
  // (one 16 B object per binding, kept for the binding's lifetime).
  /** @internal Compat instances read its length: did a body register something? */
  _effects: ({ dispose(): void } | (() => void))[] | null = null
  private _active = true
  private _updateHooks: (() => void)[] | null = null
  private _updatePending = false

  // ─── Context ownership ──────────────────────────────────────────────────
  // A scope doubles as the component's CONTEXT OWNER: `provide()` writes into
  // `_contexts`; `useContext()` walks `_parent` up the OWNER chain (which
  // mirrors the component tree, set by the renderer during mount). Context
  // lives with the scope and dies with it, so there is nothing to leak and no
  // frame to orphan. Both fields are null until first used.
  /** Parent owner in the component tree — set by the renderer, NOT effect nesting. */
  _parent: EffectScope | null = null
  /** Contexts provided at this scope, keyed by context id. */
  _contexts: Map<symbol, unknown> | null = null
  /**
   * Something outside this scope's own registrations holds it: the public
   * `getCurrentScope()` handed it out, or it became a context owner. A
   * component scope that is empty at the end of its mount is DROPPED (never
   * retained) unless pinned, because a holder could still register into it.
   */
  _pinned = false
  /** @internal Only the scope of a body that runs again has it: see {@link _lasting}. */
  declare _last?: <A, T>(hook: unknown, now: A, make: (now: () => A) => T) => T
  /** @internal As `_last`: see {@link _lastingWith}. */
  declare _lastWith?: <O, T>(hook: unknown, options: O, make: (options: O, now: () => O) => T) => T
  /** @internal As `_last`: see {@link _lastingOn}. */
  declare _lastOn?: <O, T>(hook: unknown, options: () => O, make: (options: () => O | undefined) => readonly [T, () => void]) => T

  /** Provide a context value at this owner. */
  provideContext(id: symbol, value: unknown): void {
    if (this._contexts === null) this._contexts = new Map()
    this._contexts.set(id, value)
  }

  /**
   * Resolve a context id by walking this owner then its ancestors. Returns
   * `found` so the caller can distinguish "provided as undefined" from "not
   * provided" (and fall back to the context's default value).
   */
  lookupContext(id: symbol): { found: boolean; value: unknown } {
    for (let s: EffectScope | null = this; s !== null; s = s._parent) {
      const c = s._contexts
      if (c !== null && c.has(id)) return { found: true, value: c.get(id) }
    }

    return { found: false, value: undefined }
  }

  /**
   * @internal Whether nothing has registered with this scope yet. Lets a caller
   * run code under a pooled collector scope and keep it only when something
   * actually registered (see `@pyreon/runtime-dom`'s `<For>` rows).
   */
  _isEmpty(): boolean {
    return this._effects === null
  }

  /**
   * @internal Whether a component may drop this scope once its mount finished:
   * nothing registered (effects, disposers, onUpdate hooks), it never became a
   * context owner, and nobody was handed it through `getCurrentScope()`.
   */
  _isDroppable(): boolean {
    return this._effects === null && this._updateHooks === null && !this._pinned
  }

  /** @internal Whether this scope has not been stopped. A stopped one released its values: nothing resolves context in it. */
  _isLive(): boolean {
    return this._active
  }

  /**
   * Register an effect/computed to be disposed when this scope stops. A computed says so in the second argument: a scope of
   * another kind can give it another owner (see `BodyScope` in `@pyreon/runtime-dom`).
   */
  add(e: { dispose(): void } | (() => void), _isComputed?: boolean): void {
    if (!this._active) {
      // A plain function is a cleanup, not a node: nothing is lost by running it.
      if (process.env.NODE_ENV !== 'production' && typeof e !== 'function') _stoppedAddHook?.(this)
      // A stopped scope never disposes anything again, so dropping the
      // registration left it live with no owner — e.g. an effect whose FIRST
      // run stopped its own scope (registration happens after that run).
      // Release it now instead.
      _disposeAll([e])

      return
    }
    // `[e]`, not `[]` + push: V8's first push reserves 16 slots, which a
    // scope holding one or two disposers would carry for its lifetime.
    if (this._effects === null) this._effects = [e]
    else this._effects.push(e)
  }

  /**
   * Temporarily re-activate this scope so effects created inside `fn` are
   * auto-tracked and will be disposed when the scope stops.
   * Used to ensure effects created in `onMount` callbacks belong to their
   * component's scope rather than leaking as global effects.
   */
  runInScope<T>(fn: () => T): T {
    const prev = _sc.s
    _sc.s = this
    // `onCleanup()` called in `fn` (outside any effect it creates) belongs to
    // THIS scope and runs on `dispose()` — the same ownership rule as effects. It
    // must not inherit an enclosing effect run's window (a store first created
    // inside a component would otherwise hand its cleanups to that component)
    // nor vanish when no window is open (onCleanup inside onMount).
    const token = _enterCleanupFrame()
    // A component's scope has a parent. One without lives on its own (a store, a
    // shared theme): its effects are not content of the boundary that happened to
    // use it first, neither for the order of a flush nor for the memory they hold.
    const owner = _b.o
    if (this._parent === null) _b.o = null
    try {
      return fn()
    } finally {
      _b.o = owner
      _sc.s = prev
      const collected = _exitCleanupFrame(token)
      if (collected !== null) for (const c of collected) this.add(c)
    }
  }

  /** Register a callback to run after any reactive update in this scope. */
  addUpdateHook(fn: () => void): void {
    // Mirror `add()`'s behavior: silently no-op when scope is stopped.
    // Without this, hooks pushed after `dispose()` would leak into a freshly-
    // allocated `_updateHooks` array and never fire (because `notifyEffectRan`
    // checks `_active` first), giving the caller no feedback that the
    // registration was futile.
    if (!this._active) return
    if (this._updateHooks === null) this._updateHooks = []
    this._updateHooks.push(fn)
  }

  /**
   * Called by effects after each non-initial re-run.
   * Schedules onUpdate hooks via microtask so all synchronous effects settle first.
   */
  notifyEffectRan(): void {
    if (!this._active || !this._updateHooks || this._updateHooks.length === 0 || this._updatePending) return
    this._updatePending = true
    queueMicrotask(() => {
      this._updatePending = false
      if (!this._active || !this._updateHooks) return
      for (const fn of this._updateHooks) {
        try {
          fn()
        } catch (err) {
          console.error('[pyreon] onUpdate hook error:', err)
        }
      }
    })
  }

  /** Dispose all tracked effects. */
  dispose(): void {
    if (!this._active) return
    const effects = this._effects
    if (effects) {
      // A registered cleanup is user code (an `onCleanup` in `onMount`, a
      // `runInScope` callback's): one that throws is reported like any effect
      // error and never stops the rest of the scope's teardown — nor the
      // component unmount around it, which left a `<For>` row on screen.
      // The teardown is not the stopper's code: run it with no tracking frame,
      // once per stop, so its reads link to nobody (a scope stopped inside an
      // effect's run used to subscribe that run to them). Saved and restored
      // in place: no closure, no extra call.
      const frame = _t.e
      const inner = _t.n
      _t.e = _t.n = null
      try {
        _disposeAll(effects)
      } finally {
        _t.e = frame
        _t.n = inner
      }
    }
    this._effects = null
    this._updateHooks = null
    this._updatePending = false
    // Release the owner-chain + context references so a disposed scope doesn't
    // retain its parent chain (and the parent's `_contexts` Map) when a
    // descendant outlives it. A stopped scope is never walked as a context
    // owner, so dropping these is pure cleanup that breaks upward refs for GC.
    this._contexts = null
    this._parent = null
    this._active = false
  }
}

// A field on a `const` object rather than a module-level `let` — see the V8
// measurement on `TrackingFrame` in tracking.ts.
interface ScopeFrame {
  s: EffectScope | null
  /** The active context owner (see `getContextOwner`). */
  o: EffectScope | null
  /** The server request-owner reader (see `_setRequestOwnerReader`). */
  r: (() => EffectScope | undefined) | null
  /** Server only: what a computed asks of it (see ./request-computeds). */
  q: RequestComputeds | null
  /** Server only: see `_bound`. */
  b: CallbackBinder | null
  /**
   * The scope of the component whose setup (or onMount) is running and that
   * has NOT become a context owner yet — `provide()` claims it (see
   * `_claimContextOwner`). Null outside a component, or once claimed.
   */
  p: EffectScope | null
}

/** @internal Written directly only where a call would cost a stack frame per computed (see `createComputed`). */
export const _sc: ScopeFrame = {
  s: null,
  o: null,
  r: null,
  q: null,
  b: null,
  p: null,
}

/**
 * The current `EffectScope`. Handing the scope out PINS it: a component scope
 * is otherwise dropped at the end of its mount when nothing registered with it,
 * and a caller holding it could register later (`runWithOwner`, a deferred
 * `scope.add`). Framework code that only registers synchronously reads
 * `_currentScope()` instead.
 */
export function getCurrentScope(): EffectScope | null {
  const s = _sc.s
  if (s !== null) s._pinned = true
  return s
}

/** @internal The current scope WITHOUT pinning it — see `getCurrentScope`. */
export function _currentScope(): EffectScope | null {
  return _sc.s
}

/**
 * @internal The part of a hook that lasts as long as its component: a timer, a place in an order, a connection, what it found.
 *
 * The body of a component runs once, so `make` does too, and `now()` is what the hook got. A layer of React or Preact runs the
 * body again with every state change. Then the part is made in the first run that calls `hook`, every run after it gets the same
 * one, and it ends with the component or with the first run that does not call `hook`. `now()` is what the last run on the page
 * has given to the hook, and tells an effect of the part when that changes. Two calls of one hook are told apart by their order.
 * `hook` is also a list of the hook and what the part is for (an editor and its signal): another member is another part.
 */
export function _lasting<A, T>(hook: unknown, now: A, make: (now: () => A) => T): T {
  const scope = _currentScope()

  return scope?._last ? scope._last(hook, now, make) : make(() => now)
}

/**
 * @internal A hook that is one lasting part as a whole: a form, a query, a table. `make` gets the `options` in such a way that they
 * are always those of the last run: a function calls the newest one, and an object answers with what is in the newest one. So
 * `make` reads an option where it uses it, and copies only what it starts with. Such a read is not tracked. `now()` is: an effect
 * that has to run again when a run gave other options calls it, and nothing that a body may call does, or that body never rests.
 */
export function _lastingWith<O, T>(hook: unknown, options: O, make: (options: O, now: () => O) => T): T {
  const scope = _currentScope()

  return scope?._lastWith ? scope._lastWith(hook, options, make) : make(options, () => options)
}

/**
 * @internal {@link _lastingWith} for a hook that follows its options, a function: a query, a table. `make` gives back what the hook
 * returns, and how to bring that in line with what `options()` answers now, which is `undefined` when it has given the same ones
 * already. The next run of a body does so where it calls the hook. So the body reads what follows from its own options, and one
 * that brings new objects in each run (`data: []`) does not ask for another run.
 */
export function _lastingOn<O, T>(
  hook: unknown,
  options: () => O,
  make: (options: () => O | undefined) => readonly [T, follow: () => void],
): T {
  const scope = _currentScope()

  return scope?._lastOn ? scope._lastOn(hook, options, make) : make(options)[0]
}

// ─── Lazy context owner ──────────────────────────────────────────────────────
// A component's scope becomes its children's context owner only when the
// component calls `provide()`. Until then the owner stays the parent's, so a
// non-providing component's children chain straight to the nearest PROVIDER
// and nothing retains the component's scope as `_parent`.

/**
 * @internal Dev only (null in production): `late` — a claim of the pending
 * scope now would be LATE (its children already mounted under the parent's
 * owner), so `_claimContextOwner` reports it and `provide()` warns. Set and
 * restored per component by runtime-dom's mount.
 */
// The production arm (null) is taken only in a production build.
/* v8 ignore next 2 */
export const _devOwner: { late: boolean } | null =
  process.env.NODE_ENV !== 'production' ? { late: false } : null

/**
 * @internal Enter a component's pending-owner frame (see `ScopeFrame.p`):
 * set it to `scope` (null to clear) and return the previous one, which the
 * caller restores with `_swapPendingOwner(prev)` on every exit. One call, so
 * the mount hot path pays a single cross-module call per component.
 */
export function _swapPendingOwner(scope: EffectScope | null): EffectScope | null {
  const prev = _sc.p
  _sc.p = scope

  return prev
}

/**
 * @internal Called by `provide()`: make the pending component scope the
 * context owner. Returns 0 when nothing was pending (already the owner, or no
 * component setup running), 1 for a claim, 2 (dev only) for a LATE claim —
 * children were already mounted under the parent's owner and will not see
 * the value through their deferred lookups.
 */
export function _claimContextOwner(): 0 | 1 | 2 {
  const s = _sc.p
  if (s === null) return 0
  _sc.p = null
  s._pinned = true
  _sc.o = s

  return process.env.NODE_ENV !== 'production' && _devOwner!.late ? 2 : 1
}

export function setCurrentScope(scope: EffectScope | null): void {
  _sc.s = scope
}

// ─── Request owner (server rendering) ───────────────────────────────────────
// On a client every component setup runs under its own scope, so an effect or
// computed always has an owner that disposes it. A server render never mounts:
// nothing sets `_sc.s`, and without an owner each node a component creates over
// a signal that outlives the request (module state, `systemColorMode()`) kept
// one subscriber — and everything its closure held — per request, forever.
//
// `@pyreon/runtime-server` installs a reader that returns the scope of the
// request in the current ASYNC context (AsyncLocalStorage), and stops that scope
// when the request ends. It is consulted only where a node REGISTERS and only
// when no scope is current, so the client path pays one null check on the
// already-rare ownerless branch. It is deliberately not a module-level "current
// scope" a renderer sets: renders interleave across `await`s, and a slot held
// over an await hands one request's nodes to another. Nor does it change
// `getCurrentScope()`, which save/restore pairs read — returning the request
// scope there would let a restore park it in `_sc.s` past its synchronous
// section.
/** Dev only: told when a node registers with an already-stopped scope. */
let _stoppedAddHook: ((scope: EffectScope) => void) | null = null

/**
 * @internal Dev only: `@pyreon/runtime-server` installs this to warn when an
 * effect / computed is created under a server request scope that already
 * ended (it is disposed at once and never re-runs).
 */
export function _setStoppedScopeAddHook(fn: ((scope: EffectScope) => void) | null): void {
  _stoppedAddHook = fn
}

/** Waiting for a request-owner reader (see `_onRequestOwnerReader`). One-shot: emptied when a reader is installed. */
const _readerWaiters: Array<() => void> = []

/** @internal What the callbacks of a source ask of a server. */
export interface CallbackBinder {
  /** `fn`, a function made for this, bound to the request that is active now. */
  bind<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void
  /** The same for a function of the application: given twice, it is still one listener. */
  listen<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void
  /** `listen` returns `fn` itself. */
  leave(fn: () => void): void
  /** Run `fn` where `bound`, a result of `bind`, runs. */
  within(bound: object, fn: () => void): void
}

/**
 * @internal What a source calls for `fn`. On a server a callback never runs in
 * another request: it runs in the one that created it; if there is none, or it
 * has ended, it runs in no request. In a browser this is `fn` itself.
 */
export function _bound<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
  return _sc.b === null ? fn : _sc.b.bind(fn)
}

/** @internal `_bound` for a listener the application gives, which it may give twice. */
export function _boundListener<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
  return _sc.b === null ? fn : _sc.b.listen(fn)
}

/** @internal `fn` runs where the write is: it only calls listeners that are bound themselves. */
export function _unbound(fn: () => void): () => void {
  _sc.b?.leave(fn)

  return fn
}

/** @internal `fn` for a call that comes later: it runs where `run` (see `_bound`) runs. */
export function _boundTo(run: () => void, fn: () => void): () => void {
  return _sc.b === null ? fn : () => _sc.b?.within(run, fn)
}

/** @internal Run the clean-up of an effect, untracked, where `run` (see `_bound`) runs. */
export function _tearDown(run: () => void, cleanUp: () => void): void {
  runUntracked(_boundTo(run, cleanUp))
}

/**
 * @internal Installed once by `@pyreon/runtime-server`: `fn` reads the
 * request's scope, `computeds` answers for a computed that reads the request,
 * `binder` binds a callback to its request.
 */
export function _setRequestOwnerReader(
  fn: (() => EffectScope | undefined) | null,
  computeds: RequestComputeds | null = null,
  binder: CallbackBinder | null = null,
): void {
  _sc.r = fn
  _sc.q = computeds
  _sc.b = binder
  if (fn !== null && _readerWaiters.length > 0) {
    // Every waiter runs even if one throws (a waiter is a safety hook: one
    // package's failure must not skip another's); the first error is then
    // rethrown, so the renderer's load fails loudly rather than silently.
    let failed: { error: unknown } | undefined
    for (const waiter of _readerWaiters.splice(0)) {
      try {
        waiter()
      } catch (error) {
        failed ??= { error }
      }
    }
    if (failed !== undefined) throw failed.error
  }
}

/**
 * @internal Run `fn` once a request-owner reader is installed: now if one is,
 * otherwise when `@pyreon/runtime-server` installs it. One-shot: a waiter runs
 * at most once and is dropped when it runs, so the list never grows past the
 * registrations made before the first reader (a package registers once at
 * load; on a client, where no reader is ever installed, that one entry stays).
 * Lets a package that must not run unprotected on a server (`@pyreon/query`'s
 * browser build) notice the server renderer loading after it.
 */
export function _onRequestOwnerReader(fn: () => void): void {
  if (_sc.r !== null) fn()
  else _readerWaiters.push(fn)
}

/**
 * @internal The active server request's owner scope — one per request, the
 * same object for every render inside it — or `null` outside a request (always
 * on a client, where no reader is installed). An identity token for "which
 * request is this?": a package that must notice one object reaching two
 * requests (`@pyreon/query`'s shared-`QueryClient` warning) compares these.
 */
export function _requestOwner(): EffectScope | null {
  const r = _sc.r

  return r === null ? null : (r() ?? null)
}

/**
 * @internal Whether a request-owner reader is installed: `true` in a process
 * that renders server requests (`@pyreon/runtime-server` is loaded), whether or
 * not a request is active right now; `false` on a client. Lets a package tell
 * "on a server, but outside any request" from "in a browser".
 */
export function _hasRequestOwnerReader(): boolean {
  return _sc.r !== null
}

/** @internal See `ScopeFrame.q`. Null in a browser. */
export function _requestComputeds(): RequestComputeds | null {
  return _sc.q
}

/**
 * @internal Wrap an accessor an application installs to answer from a request
 * it tracks itself. A module-level computed over it has one value per request of
 * the renderer; outside those it is evaluated on every read.
 */
export function _ownRequestSource<T>(read: () => T): () => T {
  return () => {
    _sc.q?.noteOwnSource()

    return read()
  }
}

/**
 * @internal The scope a node created NOW registers with: the current scope, or
 * else the active server request's scope (see `_setRequestOwnerReader`).
 */
export function _ownerScope(): EffectScope | null {
  const s = _sc.s
  if (s !== null) return s
  const r = _sc.r

  return r === null ? null : (r() ?? null)
}

// Dev only: the reactive devtools record which scope created each node (a
// component's owned signals / computeds / effects) through this reader.
if (process.env.NODE_ENV !== 'production') _rdSetOwnerReader(_currentScope)

export function effectScope(): EffectScope {
  return new EffectScope()
}

// ─── Current context owner ───────────────────────────────────────────────────
// DELIBERATELY SEPARATE from `_sc.s` (the effect-TRACKING scope). The
// renderer sets this to the component's scope while mounting that component's
// subtree, so a child's owner chains to its parent; deferred boundaries capture
// it at setup and restore it when they later mount children inside an effect.
// Keeping the two distinct means restoring the owner for a deferred mount does
// NOT perturb which scope new effects are tracked by.

export function getContextOwner(): EffectScope | null {
  return _sc.o
}

/** Set the current context owner, returning the previous one (for restore). */
export function setContextOwner(owner: EffectScope | null): EffectScope | null {
  const prev = _sc.o
  _sc.o = owner
  return prev
}

/** Run `fn` with `owner` as the current context owner, then restore. */
export function runWithContextOwner<T>(owner: EffectScope | null, fn: () => T): T {
  const prev = _sc.o
  // No component is pending inside `fn`: it runs under a RESTORED owner (an
  // effect re-run, a deferred mount), so a `provide()` there must write onto
  // `owner`, never claim whichever component happens to be mid-setup when the
  // scheduler fires. A component mounted inside enters its own frame.
  const prevPending = _sc.p
  _sc.o = owner
  _sc.p = null
  try {
    return fn()
  } finally {
    _sc.o = prev
    _sc.p = prevPending
  }
}

/**
 * @internal For a mount that happens later (an async component, a lazy one that
 * hydrates when its chunk is there): capture both owners at SETUP and return
 * what runs the mount under them. The CONTEXT owner, so `useContext()` finds the
 * providers above; the CONTENT owner, so what is mounted waits for the
 * condition around it like everything mounted at once ("Content waits for its
 * owner" in batch.ts).
 */
export function _captureOwners(): <T>(mount: () => T) => T {
  const context = getContextOwner()
  const content = _b.o

  return (mount) => _ownContent(content, () => runWithContextOwner(context, mount))
}

/**
 * Register a callback to run when the current `EffectScope` stops. Vue 3
 * parity. Must be called inside `scope.runInScope(fn)` — the registration
 * captures the ambient scope, so calling outside any scope is a no-op (with
 * a dev warning to surface the missing scope).
 *
 * Use to clean up resources tied to a scope's lifetime: timers, listeners,
 * external subscriptions. Equivalent to calling `getCurrentScope()?.add({
 * dispose: fn })` but with the scope capture handled.
 *
 * @example
 * scope.runInScope(() => {
 *   const ws = new WebSocket(url)
 *   onScopeDispose(() => ws.close())
 *   // ws.close() runs when scope.dispose() is called
 * })
 */
export function onScopeDispose(fn: () => void): void {
  const scope = _sc.s
  if (!scope) {
    if (process.env.NODE_ENV !== 'production') {
      // oxlint-disable-next-line no-console
      console.warn(
        '[pyreon] onScopeDispose() called without an active EffectScope — callback will never run. ' +
          'Wrap the call in `scope.runInScope(() => { ... })` or check `getCurrentScope()` before calling.',
      )
    }

    return
  }
  scope.add(fn)
}
