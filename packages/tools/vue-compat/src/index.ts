/**
 * @pyreon/vue-compat
 *
 * Vue 3-compatible Composition API that runs on Pyreon's reactive engine,
 * using a hook-indexed re-render model.
 *
 * All stateful APIs (ref, computed, reactive, watch, lifecycle hooks, etc.)
 * use hook-indexing to persist state across re-renders. The component body
 * re-executes when state changes (driven by a version signal in the JSX
 * runtime), and hook-indexed calls return the same objects across renders.
 *
 * DIFFERENCES FROM VUE 3:
 *  - `readonly` returns a Proxy that THROWS on every write (set, delete, defineProperty,
 *    setPrototypeOf, preventExtensions) where Vue warns and ignores set/delete only.
 *  - `defineComponent` only supports Composition API (setup function), not Options API.
 *  - Components re-execute their body on state change (hook-indexed re-render model).
 *
 * USAGE:
 *   Replace `import { ref, computed, watch } from "vue"` with
 *             `import { ref, computed, watch } from "@pyreon/vue-compat"`
 */

import type { ComponentFn, Props, VNode, VNodeChild } from '@pyreon/core'
import {
  Fragment,
  nativeCompat,
  onMount,
  onUnmount,
  Portal,
  h as pyreonH,
  provide as pyreonProvide,
  Suspense as PyreonSuspense,
  SuspenseBoundaryContext,
  useContext,
} from '@pyreon/core'
import { _forInstance, _instanceScope, inElementRef } from '@pyreon/core/compat'
import { _loadOutsideRequest, _suspenseHydrating, ErrorBoundaryContext } from '@pyreon/core/internal'
import {
  batch,
  markRaw as markRawStore,
  effect,
  getContextOwner,
  computed as pyreonComputed,
  nextTick as pyreonNextTick,
  type Signal,
  isServer,
  runUntracked,
  signal,
} from '@pyreon/reactivity'
import { _disposeAll, _requestOwner, _sampleReads } from '@pyreon/reactivity/internal'
import {
  KeepAlive as PyreonKeepAlive,
  mount as pyreonMount,
  Transition as PyreonTransition,
  TransitionGroup as PyreonTransitionGroup,
} from '@pyreon/runtime-dom'
import { capturing, type ErrorCapturedHook, guarded, guardedHook, raise } from './errors'
import { getCurrentCtx, getHookIndex, type RenderContext, runPart, toCompatComponent } from './jsx-runtime'
import { ignoringOwnWrites } from './own-writes'
import {
  normalizeProps,
  type PropDeclarations,
  type PropsOption,
  resolveProps,
  type SetupProps,
  warnInvalidProps,
} from './prop-options'
import { Provided, type Provisions } from './provided'
import {
  homeOf,
  isProxy,
  isReactive,
  isRef,
  isShallow,
  type Ref,
  toReadonly,
  toShallowReadonly,
  V_IS_REF,
  V_IS_SHALLOW,
} from './reactive'
import { evaluate, isNodeOrNone, noteRead, renderNode } from './render-reads'

export { isProxy, isReactive, isReadonly, isRef, isShallow, markRaw, type Ref, toRaw } from './reactive'

// ─── Ref ──────────────────────────────────────────────────────────────────────

function createRef(given: unknown, shallow: boolean): Ref {
  if (isRef(given)) return given
  const ctx = getCurrentCtx()
  const s = signal(given)
  const node = ctx && renderNode()

  return markRawStore({
    [V_IS_REF]: true as const,
    [V_IS_SHALLOW]: shallow,
    get value() {
      if (node) noteRead(node)

      return s()
    },
    set value(next) {
      const old = s.peek()
      if (Object.is(next, old)) return
      // Every render writes its template refs, so a render for one that no
      // render has read would only write it again, without end. Any other
      // write asks for one, also a number that an element measures: a row
      // function that Pyreon calls from an effect reads without a trace, and
      // a render too many is better than old text.
      const byElement = inElementRef() && isNodeOrNone(next) && isNodeOrNone(old)
      s.set(next)
      if (node && (node.shown || !byElement)) ctx.scheduleRerender()
    },
    /** @internal — access underlying signal for triggerRef */
    _signal: s,
    _scheduleRerender: ctx?.scheduleRerender,
  })
}

/** What `make` returns, made once per component when it is called in one. */
function hooked<T>(make: () => T): T {
  const ctx = getCurrentCtx()
  if (!ctx) return make()
  const idx = getHookIndex()
  if (idx >= ctx.hooks.length) ctx.hooks[idx] = make()

  return ctx.hooks[idx] as T
}

/**
 * Creates a reactive ref. `.value` is read tracked, and a write triggers what
 * follows it. The value is kept as it is: a write inside an object is no change.
 * Replace the object, call `triggerRef()`, or use `reactive()`. Vue's own is
 * deep; here each change would render the component, and that builds the field
 * anew into which somebody is typing.
 *
 * Inside a component: hook-indexed. A write renders the component again, but
 * not when the value is the same, and not when an element stores itself in its
 * template ref and no render has read that.
 */
export function ref<T>(value: T): Ref<T>
export function ref<T = undefined>(): Ref<T | undefined>
export function ref(value?: unknown): Ref {
  return hooked(() => createRef(value, false))
}

/**
 * The same as `ref()` here, which keeps its value as it is too. `isShallow()`
 * tells the two apart.
 */
export function shallowRef<T>(value: T): Ref<T>
export function shallowRef<T = undefined>(): Ref<T | undefined>
export function shallowRef(value?: unknown): Ref {
  return hooked(() => createRef(value, true))
}

/**
 * Force trigger a ref's subscribers, even if the value hasn't changed.
 */
export function triggerRef<T>(r: Ref<T>): void {
  const internal = r as Ref<T> & { _signal: Signal<T>; _scheduleRerender?: () => void }
  if (internal._signal) {
    // Force a notification even when the value is unchanged. Pyreon signals
    // dedup on Object.is, so we bounce off a sentinel to defeat the dedup —
    // but inside a `batch()` so subscribers are coalesced and fire EXACTLY
    // ONCE, reading the final (restored) value. Without the batch the two
    // writes fire subscribers twice and expose the transient `undefined`
    // intermediate to anything that reads the ref synchronously during the
    // notification (real Vue's triggerRef notifies once with the unchanged
    // value).
    const current = internal._signal.peek()
    batch(() => {
      internal._signal.set(undefined as T)
      internal._signal.set(current)
    })
  }
  if (internal._scheduleRerender) {
    internal._scheduleRerender()
  }
}

/**
 * Unwraps a ref: if it has `.value`, return `.value`; otherwise return as-is.
 */
export function unref<T>(r: T | Ref<T>): T {
  return isRef(r) ? r.value : r
}

/**
 * Unwraps a ref, calls a getter, or returns the value as-is.
 * Vue 3.3+ API for normalizing ref/getter/value inputs.
 */
export function toValue<T>(source: Ref<T> | (() => T) | T): T {
  if (isRef(source)) return source.value
  if (typeof source === 'function') return (source as () => T)()
  return source
}

// ─── Computed ─────────────────────────────────────────────────────────────────

export interface ComputedRef<T = unknown> extends Ref<T> {
  readonly value: T
}

export interface WritableComputedRef<T = unknown> extends Ref<T> {
  value: T
}

/**
 * Run a watcher's getter or callback that is called on the spot (`immediate`,
 * `flush: 'sync'`), maybe by a component body: in a tracking frame of its own,
 * so its reads are neither a render's nor those of the effect around it. No
 * subscription is left behind.
 */
const inWatcher = <R>(fn: () => R): R => _sampleReads(() => runPart(fn), [])

/** The effect of a watcher. */
const watcherEffect = (run: () => void): ReturnType<typeof effect> => effect(() => runPart(run))

function computedSignal<T>(getter: () => T, ctx?: RenderContext): () => T {
  const node = renderNode()
  const run = () => runPart(getter)
  const make = () => pyreonComputed(() => evaluate(node, run))
  const value = ctx ? _forInstance(ctx, make) : make()

  return () => {
    noteRead(node)

    return value()
  }
}

function fails(getter: () => unknown): boolean {
  try {
    runUntracked(getter)

    return false
  } catch {
    return true
  }
}

/**
 * Creates a computed ref. Supports both readonly and writable forms.
 *
 * Inside a component: hook-indexed.
 */
export function computed<T>(getter: () => T): ComputedRef<T>
export function computed<T>(options: {
  get: () => T
  set: (value: T) => void
}): WritableComputedRef<T>
export function computed<T>(
  fnOrOptions: (() => T) | { get: () => T; set: (value: T) => void },
): ComputedRef<T> | WritableComputedRef<T> {
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length) return ctx.hooks[idx] as ComputedRef<T>

    const getter = typeof fnOrOptions === 'function' ? fnOrOptions : fnOrOptions.get
    const setter = typeof fnOrOptions === 'object' ? fnOrOptions.set : undefined
    const c = computedSignal(getter, ctx)
    const { scheduleRerender } = ctx
    // What a body has read last. If none has, a write does not read it either: the getter may not be ready.
    let shown: { value: T } | undefined
    const r = markRawStore({
      [V_IS_REF]: true as const,
      get value(): T {
        // The computed ends with its component. As in Vue, one that is still read afterwards calculates its value each time.
        if (ctx.unmounted) return getter()
        const value = c()
        if (getCurrentCtx()) shown = { value }

        return value
      },
      set value(v: T) {
        if (!setter) {
          throw new Error('[Pyreon] Cannot set value of a computed ref — computed refs are readonly')
        }
        setter(v)
        // A getter that fails now is a change. The body reports it if it still reads the value.
        if (shown && (fails(getter) || !Object.is(shown.value, runUntracked(c)))) scheduleRerender()
      },
    })
    ctx.hooks[idx] = r
    return r as ComputedRef<T>
  }

  // Outside component
  const getter = typeof fnOrOptions === 'function' ? fnOrOptions : fnOrOptions.get
  const setter = typeof fnOrOptions === 'object' ? fnOrOptions.set : undefined
  const c = computedSignal(getter)
  const r = markRawStore({
    [V_IS_REF]: true as const,
    get value(): T {
      return c()
    },
    set value(v: T) {
      if (!setter) {
        throw new Error('[Pyreon] Cannot set value of a computed ref — computed refs are readonly')
      }
      setter(v)
    },
  })
  return r as ComputedRef<T>
}

// ─── Reactive / Readonly ──────────────────────────────────────────────────────

/** What `reactive()` hands out as it is. */
type Kept =
  // oxlint-disable-next-line typescript/no-unsafe-function-type -- any callable is left untouched
  | Function
  | Date
  | Error
  | RegExp
  | Promise<unknown>
  | Map<unknown, unknown>
  | Set<unknown>
  | WeakMap<object, unknown>
  | WeakSet<object>
  | Node
  | Window
  | VNode
  | Ref

/**
 * The type of a value behind `reactive()`: a ref in a property reads as its
 * value, one in a list or a collection stays a ref.
 */
export type UnwrapNestedRefs<T> = T extends Kept
  ? T
  : T extends readonly unknown[]
    ? number extends T['length']
      ? // Written as an array, a type that holds itself ends here
        T extends unknown[]
        ? UnwrapNestedRefs<T[number]>[]
        : readonly UnwrapNestedRefs<T[number]>[]
      : { [K in keyof T]: UnwrapNestedRefs<T[K]> }
    : T extends object
      ? { [K in keyof T]: K extends symbol ? T[K] : UnwrapRef<T[K]> }
      : T

/** The type of a property behind `reactive()`. */
type UnwrapRef<T> = 0 extends 1 & T ? T : T extends Ref<infer V> ? V : UnwrapNestedRefs<T>

/**
 * Creates a proxy of an object, a list, a `Map` or a `Set` that is reactive at
 * every depth. An object has one in a component: `reactive(raw)` returns the
 * same one every time, and `reactive(proxy)` returns `proxy`.
 *
 * Inside a component: hook-indexed, and a write through it at any depth renders
 * the component again.
 */
export function reactive<T extends object>(obj: T): UnwrapNestedRefs<T> {
  return hooked(() => (isProxy(obj) ? obj : homeOf(getCurrentCtx()).wrap(obj))) as UnwrapNestedRefs<T>
}

/**
 * Creates a proxy that follows only the properties of the object itself. What
 * is in them stays as it is, refs too.
 */
export function shallowReactive<T extends object>(obj: T): T {
  return hooked(() => (isProxy(obj) ? obj : homeOf(getCurrentCtx()).wrapShallow(obj))) as T
}

/**
 * Returns a proxy that throws on every write, at every depth. Reads of a
 * `reactive()` source are followed as usual.
 */
export function readonly<T extends object>(obj: T): Readonly<UnwrapNestedRefs<T>> {
  return hooked(() => toReadonly(obj)) as Readonly<UnwrapNestedRefs<T>>
}

/**
 * Returns a proxy that throws on a write to the properties of the object
 * itself. What is in them stays as it is.
 */
export function shallowReadonly<T extends object>(obj: T): Readonly<T> {
  return hooked(() => toShallowReadonly(obj)) as Readonly<T>
}

// ─── toRef / toRefs ───────────────────────────────────────────────────────────

/**
 * Creates a ref linked to a property of a reactive object.
 * Reading/writing the ref's `.value` reads/writes the original property.
 *
 * Inside a component: hook-indexed.
 */
export function toRef<T extends object, K extends keyof T>(obj: T, key: K): Ref<T[K]> {
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length) return ctx.hooks[idx] as Ref<T[K]>

    const r = _createToRef(obj, key)
    ctx.hooks[idx] = r
    return r
  }

  return _createToRef(obj, key)
}

function _createToRef<T extends object, K extends keyof T>(obj: T, key: K): Ref<T[K]> {
  const r = markRawStore({
    [V_IS_REF]: true as const,
    get value(): T[K] {
      return obj[key]
    },
    set value(newValue: T[K]) {
      obj[key] = newValue
    },
  })
  return r as Ref<T[K]>
}

/**
 * Converts all properties of a reactive object into individual refs.
 * Each ref is linked to the original property (not a copy).
 *
 * Inside a component: hook-indexed (the entire result, not individual refs).
 */
export function toRefs<T extends object>(obj: T): { [K in keyof T]: Ref<T[K]> } {
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length) return ctx.hooks[idx] as { [K in keyof T]: Ref<T[K]> }

    const result = {} as { [K in keyof T]: Ref<T[K]> }
    for (const key of Object.keys(obj) as (keyof T)[]) {
      // Create refs directly (not via exported toRef) to avoid extra hook index consumption
      result[key] = _createToRef(obj, key)
    }
    ctx.hooks[idx] = result
    return result
  }

  const result = {} as { [K in keyof T]: Ref<T[K]> }
  for (const key of Object.keys(obj) as (keyof T)[]) {
    result[key] = _createToRef(obj, key)
  }
  return result
}

// ─── Watch ────────────────────────────────────────────────────────────────────

export interface WatchOptions {
  /** Call the callback immediately with current value. Default: false */
  immediate?: boolean
  /**
   * Follow every nested property of what the source returns, or as many levels
   * as the number says. A `reactive()` source is deep unless this is `false`.
   */
  deep?: boolean | number
  /** `'sync'` calls back on every change; `'pre'` (default) and `'post'` batch the changes of one tick into one call, as in Vue. */
  flush?: 'pre' | 'post' | 'sync'
}

type WatchSource<T> = Ref<T> | (() => T)

/**
 * Starts a watcher by Vue's rule for `setup` during a server render, where no
 * later flush exists: one that runs at once (`watchEffect`, `immediate`) runs
 * once and is stopped, `flush: 'sync'` follows every change until the request
 * ends, and any other never starts. Everywhere else it just starts.
 */
function startWatcher(
  start: () => () => void,
  flush: WatchOptions['flush'],
  runsAtOnce: boolean,
): () => void {
  const owner = getCurrentCtx() && _requestOwner()
  if (!owner) return start()
  if (flush !== 'sync' && !runsAtOnce) return () => {}
  const stop = start()
  if (flush === 'sync') owner.add(stop)
  else stop()

  return stop
}

/**
 * Watches a reactive source (or array of sources) and calls `cb` when it changes.
 *
 * Inside a component: hook-indexed, created once. Disposed on unmount.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function watch<T>(
  source: WatchSource<T>,
  cb: (newValue: T, oldValue: T | undefined, onCleanup: (fn: () => void) => void) => void,
  options?: WatchOptions,
): () => void
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function watch<T extends readonly WatchSource<any>[]>(
  sources: [...T],
  cb: (
    newValues: { [K in keyof T]: T[K] extends WatchSource<infer V> ? V : never },
    oldValues: { [K in keyof T]: T[K] extends WatchSource<infer V> ? V | undefined : never },
    onCleanup: (fn: () => void) => void,
  ) => void,
  options?: WatchOptions,
): () => void
/** A `reactive()` object: watched deeply, as in Vue. */
export function watch<T extends object>(
  source: T,
  cb: (newValue: T, oldValue: T | undefined, onCleanup: (fn: () => void) => void) => void,
  options?: WatchOptions,
): () => void
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function watch<T>(
  source: WatchSource<T> | WatchSource<T>[] | T,
  cb: (newValue: T, oldValue: T | undefined, onCleanup: (fn: () => void) => void) => void,
  options?: WatchOptions,
): () => void {
  const callback = getCurrentCtx() ? guardedHook('watcher callback', cb) : cb

  return startWatcher(
    () =>
      // Array of sources — multi-watch. A `reactive([])` is ONE deep source.
      Array.isArray(source) && !isReactive(source)
        ? _watchArray(
            source as WatchSource<unknown>[],
            callback as (newValue: unknown, oldValue: unknown) => void,
            options,
          )
        : _watchSingle(source as WatchSource<T>, callback, options),
    options?.flush,
    options?.immediate === true,
  )
}

/**
 * Read `depth` levels of `value` inside the current tracking frame, so a
 * watcher subscribes to all of it (Vue's `traverse`). Returns `value`.
 */
function _traverse<T>(value: T, depth = Infinity, seen: Map<unknown, number> = new Map()): T {
  if (value === null || typeof value !== 'object' || depth <= 0 || (seen.get(value) ?? 0) >= depth) return value
  seen.set(value, depth)
  const next = (nested: unknown): void => {
    _traverse(nested, depth - 1, seen)
  }
  if (isRef(value)) next(value.value)
  else if (Array.isArray(value) || value instanceof Map || value instanceof Set) value.forEach(next)
  else if (Object.prototype.toString.call(value) === '[object Object]') {
    for (const key in value) next(value[key])
  }

  return value
}

/**
 * The tracked getter for one watch source, with Vue's rules:
 * - a ref reads `.value`; a function is called;
 * - a `reactive()` object is watched DEEPLY (Vue's default for that source),
 *   so `watch(state, cb)` fires on any nested mutation, a `shallowReactive()`
 *   one at its own properties;
 * - `deep: true` traverses whatever the ref/getter returns.
 * A `reactive()` source used to be called as a function — the watcher threw
 * "getter is not a function" inside its effect and never fired.
 */
function _watchGetter(source: unknown, deep: WatchOptions['deep']): () => unknown {
  const depth = deep === true ? Infinity : deep || 0
  if (isRef(source)) {
    const r = source as Ref
    return deep ? () => _traverse(r.value, depth) : () => r.value
  }
  if (typeof source === 'function') {
    const fn = source as () => unknown
    return deep ? () => _traverse(fn(), depth) : fn
  }
  if (isReactive(source)) {
    // Never less than its own properties, or the watcher would follow nothing
    const levels = deep === undefined && !isShallow(source) ? Infinity : depth || 1

    return () => _traverse(source, levels)
  }
  if (process.env.NODE_ENV !== 'production') {
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] vue-compat watch(): invalid source — pass a ref, a getter function, a reactive() object, or an array of these. The watcher will never fire.',
    )
  }
  return () => source
}

/**
 * Delivery of a watcher's callback, by `flush` (https://vuejs.org/guide/essentials/watchers.html#callback-flush-timing).
 * `'sync'` calls it on every change. The default (`'pre'`, and `'post'`) batches:
 * every change in the same tick collapses into ONE call with the latest value
 * and the value from before the first change, and no call at all when the
 * value is back where it started — Vue's scheduler. It used to fire once per
 * write: `c.value = 1; c.value = 2; c.value = 3` called back three times.
 */
function _watchDispatch(
  flush: WatchOptions['flush'],
  changed: (n: unknown, o: unknown) => boolean,
  fire: (n: unknown, o: unknown) => void,
): ((n: unknown, o: unknown) => void) & { cancel: () => void } {
  // Untracked, as Vue tracks only the source: the sync callback runs inside
  // the watcher's effect, so a value it reads would otherwise re-run it.
  if (flush === 'sync') {
    const call = (n: unknown, o: unknown): void => {
      if (changed(n, o)) inWatcher(() => fire(n, o))
    }

    return Object.assign(call, { cancel: () => {} })
  }
  let pending = false
  let active = true
  // A write the callback makes to its own source does not call it again (the
  // guard the synchronous version had; without it a normalising callback
  // re-queues itself on every write).
  let firing = false
  let first: unknown
  let latest: unknown
  const d = (n: unknown, o: unknown) => {
    if (firing) return
    latest = n
    if (pending) return
    pending = true
    first = o
    queueMicrotask(() => {
      pending = false
      if (!active || !changed(latest, first)) return
      firing = true
      try {
        fire(latest, first)
      } finally {
        firing = false
      }
    })
  }
  return Object.assign(d, {
    cancel: () => {
      active = false
    },
  })
}

/**
 * Whether a watcher calls back when its source gives the same value again: the
 * change is inside that value, or `triggerRef()` asked for it.
 */
const _watchesInside = (source: unknown, deep: WatchOptions['deep'], value: unknown): boolean =>
  !!deep || isReactive(source) || isShallow(source) || (isRef(source) && value !== null && typeof value === 'object')

/**
 * What a watcher's callback gives to `onCleanup`, and the call that runs it:
 * before the next callback and when the watcher stops. All of them run, in
 * order, also after one that throws.
 */
function watcherCleanups(): [onCleanup: (fn: () => void) => void, runCleanups: () => void] {
  const call = (fn: () => void): void => fn()
  const guardedCall = getCurrentCtx() ? guardedHook('watcher cleanup function', call) : call
  let cleanups: (() => void)[] = []

  return [
    (fn) => {
      cleanups.push(() => guardedCall(fn))
    },
    () => {
      if (cleanups.length === 0) return
      const due = cleanups
      cleanups = []
      runUntracked(() => _disposeAll(due))
    },
  ]
}

function _watchArray(
  sources: WatchSource<unknown>[],
  cb: (newValues: unknown, oldValues: unknown, onCleanup: (fn: () => void) => void) => void,
  options?: WatchOptions,
): () => void {
  const getters = sources.map((s) => {
    const getter = _watchGetter(s, options?.deep)

    return getCurrentCtx() ? guarded('watcher getter', getter) : getter
  })

  const [onCleanup, runCleanup] = watcherCleanups()

  const changed = (n: unknown, o: unknown): boolean =>
    (n as unknown[]).some((value, i) => _watchesInside(sources[i], options?.deep, value) || !Object.is(value, (o as unknown[])[i]))
  const dispatch = _watchDispatch(options?.flush, changed, (n: unknown, o: unknown) => {
    runCleanup()
    ;(cb as (n: unknown, o: unknown, c: (fn: () => void) => void) => void)(n, o, onCleanup)
  })

  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length) return ctx.hooks[idx] as () => void

    let oldValues: unknown[] | undefined
    let initialized = false

    let skipFirstRun = false
    if (options?.immediate) {
      const current = inWatcher(() => getters.map((g) => g()))
      inWatcher(() => cb(current, getters.map(() => undefined), onCleanup))
      oldValues = current
      initialized = true
    // Vue fires an `immediate` watcher EXACTLY once at setup. The effect's
    // first run re-evaluates the same sources, so without this flag it
    // reports that evaluation a second time — `(5, undefined)` followed by a
    // spurious `(5, 5)`. Any immediate watcher with a side effect (a fetch, an
    // analytics event, a DOM write) therefore did it twice on mount.
      skipFirstRun = true
    }

    let running = false
    const combined = _forInstance(ctx, () => pyreonComputed(() => getters.map((g) => g())))
    const watcher = () => {
      if (running) return
      running = true
      try {
        const newValues = combined()
        if (skipFirstRun) {
          skipFirstRun = false
        } else if (initialized) {
          dispatch([...newValues], oldValues ? [...oldValues] : getters.map(() => undefined))
        }
        oldValues = [...newValues]
        initialized = true
      } finally {
        running = false
      }
    }
    const e = _forInstance(ctx, () => watcherEffect(watcher))

    const stop = () => {
      dispatch.cancel()
      runCleanup()
      e.dispose()
    }
    ctx.hooks[idx] = stop
    ctx.unmountCallbacks.push(stop)
    return stop
  }

  // Outside component
  let oldValues: unknown[] | undefined
  let initialized = false

  let skipFirstRun = false
  if (options?.immediate) {
    const current = getters.map((g) => g())
    cb(current, getters.map(() => undefined), onCleanup)
    oldValues = current
    initialized = true
  // Vue fires an `immediate` watcher EXACTLY once at setup. The effect's
  // first run re-evaluates the same sources, so without this flag it
  // reports that evaluation a second time — `(5, undefined)` followed by a
  // spurious `(5, 5)`. Any immediate watcher with a side effect (a fetch, an
  // analytics event, a DOM write) therefore did it twice on mount.
    skipFirstRun = true
  }

  let running = false
  const combined = pyreonComputed(() => getters.map((g) => g()))
  const e = watcherEffect(() => {
    if (running) return
    running = true
    try {
      const newValues = combined()
      if (skipFirstRun) {
        skipFirstRun = false
      } else if (initialized) {
        dispatch([...newValues], oldValues ? [...oldValues] : getters.map(() => undefined))
      }
      oldValues = [...newValues]
      initialized = true
    } finally {
      running = false
    }
  })

  const stop = () => {
    dispatch.cancel()
    runCleanup()
    e.dispose()
  }
  if (_currentEffectScope) {
    ;(
      _currentEffectScope as EffectScopeCompat & { _cleanups: (() => void)[] }
    )._cleanups.push(stop)
  }
  return stop
}

function _watchSingle<T>(
  source: WatchSource<T>,
  cb: (newValue: T, oldValue: T | undefined, onCleanup: (fn: () => void) => void) => void,
  options?: WatchOptions,
): () => void {
  const [onCleanup, runCleanup] = watcherCleanups()

  const changed = (n: unknown, o: unknown): boolean => _watchesInside(source, options?.deep, n) || !Object.is(n, o)
  const dispatch = _watchDispatch(options?.flush, changed, (n: unknown, o: unknown) => {
    runCleanup()
    ;(cb as (n: unknown, o: unknown, c: (fn: () => void) => void) => void)(n, o, onCleanup)
  })

  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length) return ctx.hooks[idx] as () => void

    const getter = guarded('watcher getter', _watchGetter(source, options?.deep)) as () => T
    let oldValue: T | undefined
    let initialized = false

    let skipFirstRun = false
    if (options?.immediate) {
      oldValue = undefined
      const current = inWatcher(getter)
      inWatcher(() => cb(current, oldValue, onCleanup))
      oldValue = current
      initialized = true
    // Vue fires an `immediate` watcher EXACTLY once at setup; the effect's
    // first run would otherwise report the same evaluation a second time.
      skipFirstRun = true
    }

    let running = false
    const watcher = () => {
      if (running) return
      running = true
      try {
        const newValue = ignoringOwnWrites(getter)
        if (skipFirstRun) {
          skipFirstRun = false
        } else if (initialized) {
          dispatch(newValue, oldValue)
        }
        oldValue = newValue
        initialized = true
      } finally {
        running = false
      }
    }
    const e = _forInstance(ctx, () => watcherEffect(watcher))

    const stop = () => {
      dispatch.cancel()
      runCleanup()
      e.dispose()
    }
    ctx.hooks[idx] = stop
    ctx.unmountCallbacks.push(stop)
    return stop
  }

  // Outside component
  const getter = _watchGetter(source, options?.deep) as () => T
  let oldValue: T | undefined
  let initialized = false

  let skipFirstRun = false
  if (options?.immediate) {
    oldValue = undefined
    const current = getter()
    cb(current, oldValue, onCleanup)
    oldValue = current
    initialized = true
    // Vue fires an `immediate` watcher EXACTLY once at setup; the effect's
    // first run would otherwise report the same evaluation a second time.
    skipFirstRun = true
  }

  let running = false
  const e = watcherEffect(() => {
    if (running) return
    running = true
    try {
      const newValue = ignoringOwnWrites(getter)
      if (skipFirstRun) {
        skipFirstRun = false
      } else if (initialized) {
        dispatch(newValue, oldValue)
      }
      oldValue = newValue
      initialized = true
    } finally {
      running = false
    }
  })

  const stop = () => {
    dispatch.cancel()
    runCleanup()
    e.dispose()
  }
  if (_currentEffectScope) {
    ;(
      _currentEffectScope as EffectScopeCompat & { _cleanups: (() => void)[] }
    )._cleanups.push(stop)
  }
  return stop
}

/**
 * Runs the given function reactively — re-executes whenever its tracked
 * dependencies change. Passes an `onCleanup` registration function to the
 * callback, matching Vue 3's `watchEffect((onCleanup) => { ... })` API.
 *
 * Inside a component: hook-indexed, created once. Disposed on unmount.
 * `flush` decides what a server render does (see `startWatcher`); in a browser
 * the effect runs at once on every change, whatever it says.
 */
export function watchEffect(
  fn: (onCleanup: (fn: () => void) => void) => void,
  options?: Pick<WatchOptions, 'flush'>,
): () => void {
  return startWatcher(() => _watchEffect(fn), options?.flush, options?.flush !== 'post')
}

function _watchEffect(fn: (onCleanup: (fn: () => void) => void) => void): () => void {
  const ctx = getCurrentCtx()
  const idx = ctx ? getHookIndex() : 0
  if (ctx && idx < ctx.hooks.length) return ctx.hooks[idx] as () => void

  const run = ctx ? guardedHook('watcher callback', fn) : fn
  const [onCleanup, runCleanup] = watcherCleanups()

  let running = false
  const watcher = () => {
    if (running) return
    running = true
    try {
      ignoringOwnWrites(() => {
        runCleanup()
        run(onCleanup)
      })
    } finally {
      running = false
    }
  }
  const e = ctx ? _forInstance(ctx, () => watcherEffect(watcher)) : watcherEffect(watcher)
  const stop = () => {
    runCleanup()
    e.dispose()
  }
  if (ctx) {
    ctx.hooks[idx] = stop
    ctx.unmountCallbacks.push(stop)
  } else if (_currentEffectScope) {
    // Register with current effect scope if one is active
    ;(
      _currentEffectScope as EffectScopeCompat & { _cleanups: (() => void)[] }
    )._cleanups.push(stop)
  }
  return stop
}

// ─── Lifecycle ────────────────────────────────────────────────────────────────

/**
 * Registers a callback to run after the component is mounted.
 * Hook-indexed: only registered on first render.
 */
export function onMounted(fn: () => void): void {
  whenMounted('mounted hook', fn)
}

function whenMounted(from: string, fn: () => void): void {
  const ctx = getCurrentCtx()
  if (!ctx) {
    // Fallback: use Pyreon's lifecycle directly (e.g., inside defineComponent without jsx-runtime)
    onMount(() => {
      fn()
    })
    return
  }
  const idx = getHookIndex()
  // A body that threw before the page showed anything asks for it again
  if (idx < ctx.hooks.length && ctx.isMounted) return
  const run = runnerAt(ctx, idx)
  const hook = guardedHook(from, fn)
  // Schedule to run after render via microtask
  ctx.pendingEffects.push({ fn: () => run(hook), deps: [], cleanup: undefined })
}

type HookRunner = (hook: () => void) => void

/** Runs the hook of a slot. What it makes ends with the component, as in Vue: watchers, their cleanups, a computed's sources. */
function runnerAt(ctx: RenderContext, idx: number): HookRunner {
  if (idx >= ctx.hooks.length) {
    const made = effectScope(true)
    ctx.unmountCallbacks.push(() => made.stop())
    ctx.hooks[idx] = ((hook) => {
      _instanceScope(ctx).runInScope(() => made.run(hook))
    }) satisfies HookRunner
  }

  return ctx.hooks[idx] as HookRunner
}

/**
 * Registers a callback to run when the component is unmounted.
 * Hook-indexed: only registered on first render.
 */
export function onUnmounted(fn: () => void): void {
  whenUnmounted('unmounted hook', fn)
}

function whenUnmounted(from: string, fn: () => void): void {
  const ctx = getCurrentCtx()
  if (!ctx) {
    onUnmount(fn)
    return
  }
  const idx = getHookIndex()
  if (idx < ctx.hooks.length) return // Already registered
  ctx.hooks[idx] = true
  ctx.unmountCallbacks.push(guardedHook(from, fn))
}

/**
 * Registers a callback to run after a reactive update (not on initial mount).
 * Hook-indexed: registered once, fires on each re-render.
 */
export function onUpdated(fn: () => void): void {
  const ctx = getCurrentCtx()
  if (!ctx) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        '[Pyreon] onUpdated() was called outside the setup of a component, so nothing calls it. ' +
          'Call it in `setup()`, before the first `await`. In a component of Pyreon itself, use an `effect()`.',
      )
    }

    return
  }
  const idx = getHookIndex()
  const isNew = idx >= ctx.hooks.length
  const run = runnerAt(ctx, idx)
  // The first render updates nothing
  if (isNew || !ctx.isMounted) return
  const hook = guardedHook('updated', fn)
  ctx.pendingEffects.push({ fn: () => run(hook), deps: undefined, cleanup: undefined })
}

/**
 * Registers a callback to run before the component updates, when the page still
 * shows what it showed. What it writes is in the render that follows.
 * Hook-indexed: registered once, fires on each re-render.
 */
export function onBeforeUpdate(fn: () => void): void {
  const ctx = getCurrentCtx()
  if (!ctx) return
  const idx = getHookIndex()
  if (idx < ctx.hooks.length) return // Already registered
  ctx.hooks[idx] = true
  ctx.beforeUpdate ??= []
  ctx.beforeUpdate.push(guardedHook('beforeUpdate hook', fn))
}

/**
 * Registers a callback to run before mount.
 * In Pyreon there is no pre-mount phase — maps to `onMounted()`.
 */
export function onBeforeMount(fn: () => void): void {
  whenMounted('beforeMount hook', fn)
}

/**
 * Registers a callback to run before unmount.
 * In Pyreon there is no pre-unmount phase — maps to `onUnmounted()`.
 */
export function onBeforeUnmount(fn: () => void): void {
  whenUnmounted('beforeUnmount hook', fn)
}

/**
 * Registers a callback, usually `async`, that a server render waits for before
 * it renders the component. All callbacks of a component run together. One that
 * fails is logged, and the component renders without its data. A browser never
 * calls it, so load there what the server did not send, e.g. in `onMounted`.
 */
export function onServerPrefetch(fn: () => unknown): void {
  const ctx = getCurrentCtx()
  if (!ctx) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        '[Pyreon] onServerPrefetch() was called outside the setup of a component, so no render waits for it. ' +
          'Call it in `setup()`, before the first `await`.',
      )
    }
    return
  }
  const idx = getHookIndex()
  if (idx < ctx.hooks.length) return // Already registered
  ctx.hooks[idx] = true
  if (_requestOwner()) (ctx.prefetches ??= []).push(fn)
}

// ─── nextTick ─────────────────────────────────────────────────────────────────

/**
 * Returns a Promise that resolves after all pending reactive updates have
 * flushed, with a callback after that callback and with what it returned.
 */
export function nextTick(): Promise<void>
export function nextTick<R>(fn: () => R | Promise<R>): Promise<R>
export function nextTick(fn?: () => unknown): Promise<unknown> {
  return fn ? pyreonNextTick().then(fn) : pyreonNextTick()
}

// ─── Provide / Inject ─────────────────────────────────────────────────────────

/** What `inject()` gets when no component above and no app provided the key: `undefined` can be provided too. */
const NOT_PROVIDED = Symbol('vue-compat-not-provided')

/**
 * Provides a value to all descendant components. The component itself and its
 * siblings do not see it.
 */
export function provide<T>(key: string | symbol, value: T): void {
  const ctx = getCurrentCtx()
  if (ctx) {
    ctx.provided ??= new Map()
    ctx.provided.set(key, value)
    return
  }
  // Not in a component of this layer: Pyreon's own rule
  pyreonProvide({ id: key as symbol, defaultValue: undefined }, value)
}

/**
 * Injects a value provided by an ancestor component.
 * Supports Vue 3's factory default pattern: `inject(key, () => expensiveDefault, true)`.
 */
export function inject<T>(
  key: string | symbol,
  defaultValue?: T | (() => T),
  treatDefaultAsFactory?: boolean,
): T | undefined {
  const value = useContext<T | undefined | typeof NOT_PROVIDED>({ id: key as symbol, defaultValue: NOT_PROVIDED })
  if (value !== NOT_PROVIDED) return value
  if (treatDefaultAsFactory && typeof defaultValue === 'function') {
    return (defaultValue as () => T)()
  }

  return defaultValue as T | undefined
}

/**
 * Whether `inject()` can be used here: in the setup, render function or
 * lifecycle hook of a component, and in all of a server render.
 */
export function hasInjectionContext(): boolean {
  return (getCurrentCtx() ?? getContextOwner() ?? _requestOwner()) !== null
}

// ─── defineComponent ──────────────────────────────────────────────────────────

interface ComponentOptions<P extends object = Props> {
  /** The setup function — called once during component initialization. */
  setup: (props: P, ctx: SetupContext) => (() => VNodeChild) | VNodeChild
  /** Optional name for debugging. */
  name?: string
  /**
   * Prop declarations, as Vue's `props` option: an array of names, or an
   * object of types / `{ type, required, default, validator }`. Declared
   * names are excluded from `attrs`; `default` and Boolean casting apply;
   * `required`, `type` and `validator` warn in development.
   */
  props?: PropsOption
}

/**
 * Computes Vue's fallthrough `attrs` — every passed prop that is NOT a
 * declared prop (and not the internal `children` slot payload). When the
 * component declared no props (`declared` undefined) the split is unknowable,
 * so the full props object is returned (honest back-compat — matches the
 * pre-split behavior rather than guessing).
 */
function splitVueAttrs(
  props: Record<string, unknown>,
  declared: string[] | undefined,
): Record<string, unknown> {
  if (!declared) return props
  const declaredSet = new Set(declared)
  const attrs: Record<string, unknown> = {}
  for (const key of Object.keys(props)) {
    if (key === 'children' || declaredSet.has(key)) continue
    attrs[key] = props[key]
  }
  return attrs
}

/**
 * The per-instance store for resolved prop defaults: a hook slot, so a
 * default factory's object survives re-renders (vue-compat re-runs the
 * component function on each). Outside a render context, a fresh store.
 */
function instanceDefaults(): Map<string, unknown> {
  const ctx = getCurrentCtx()
  if (!ctx) return new Map()
  const idx = getHookIndex()
  if (idx >= ctx.hooks.length) ctx.hooks[idx] = new Map<string, unknown>()

  return ctx.hooks[idx] as Map<string, unknown>
}

/** What a parent may pass: the props that `setup` names itself, or anything. */
type PassedProps<P extends object> = string extends keyof P ? Props : P

/**
 * Defines a component using Vue 3 Composition API style.
 * Only supports the `setup()` function — Options API is not supported.
 *
 * `setup` gets the types of its props from the `props` option, as in Vue:
 * `{ label: { type: String, required: true } }` makes `props.label` a `string`.
 */
// `Name` keeps the names of `props: ['label']`. `defineComponent<Props>()`, with one type argument, means the second signature.
export function defineComponent<
  Name extends string,
  O extends readonly Name[] | PropDeclarations,
  Result extends VNodeChild | (() => VNodeChild),
  P extends object = SetupProps<O>,
>(
  options: Omit<ComponentOptions, 'props' | 'setup'> & { props: O; setup: (props: P, ctx: SetupContext) => Result },
): ComponentFn<PassedProps<P>>
export function defineComponent<P extends object = Props>(
  options: ComponentOptions<P> | ((props: P) => VNodeChild),
): ComponentFn<P>
export function defineComponent<P extends object = Props>(
  options: ComponentOptions<P> | ((props: P) => VNodeChild),
): ComponentFn<P> {
  if (typeof options === 'function') {
    return options as ComponentFn<P>
  }
  const normalized = options.props ? normalizeProps(options.props) : undefined
  const declaredProps = normalized?.names
  const comp = (rawProps: P) => {
    const props = (
      normalized?.resolves
        ? resolveProps(rawProps as Record<string, unknown>, normalized, instanceDefaults())
        : rawProps
    ) as P
    if (process.env.NODE_ENV !== 'production' && normalized) {
      warnInvalidProps(props as Record<string, unknown>, normalized, options.name ?? '')
    }
    // Extract children from props for slots
    const children = (props as Record<string, unknown>).children as VNodeChild | undefined
    // Publish the declared-prop names on the active render context so the
    // standalone useAttrs() / getCurrentInstance() can compute the Vue
    // declared-vs-fallthrough split (Vue's `attrs` excludes declared props).
    const rc = getCurrentCtx()
    if (rc && declaredProps) rc._declaredProps = declaredProps
    // Create a minimal SetupContext
    const setupCtx: SetupContext = {
      emit: (event: string, ...args: unknown[]) => {
        const handlerKey = `on${event.charAt(0).toUpperCase()}${event.slice(1)}`
        const handler = (props as Record<string, unknown>)[handlerKey]
        if (typeof handler === 'function') (handler as (...a: unknown[]) => void)(...args)
      },
      slots: {
        default: children !== undefined ? (() => children) : undefined,
      } as Record<string, (() => VNodeChild) | undefined>,
      attrs: splitVueAttrs(props as Record<string, unknown>, declaredProps),
    }
    if (rc) rc.inSetup = true
    const result = options.setup(props, setupCtx)
    if (rc) rc.inSetup = false
    if (typeof result !== 'function') return result
    if (rc?.prefetches) {
      // The data is not there yet: the server render calls it when it is
      rc.renderLater = result as () => VNodeChild

      return null
    }

    return (result as () => VNodeChild)()
  }
  if (options.name) {
    Object.defineProperty(comp, 'name', { value: options.name })
  }
  return comp as ComponentFn<P>
}

// ─── defineAsyncComponent ───────────────────────────────────────────────────

/** What an async loader may resolve to — an ES module or the component itself, as in Vue. */
export type AsyncComponentLoader<P extends object = Props> = () => Promise<
  ComponentFn<P> | { default: ComponentFn<P> }
>

/** Vue 3's `defineAsyncComponent` options object. */
export interface AsyncComponentOptions<P extends object = Props> {
  loader: AsyncComponentLoader<P>
  /** Rendered while loading, once `delay` has elapsed. Ignored while a `<Suspense>` controls the component. */
  loadingComponent?: ComponentFn
  /** Rendered with `{ error }` when the load fails or times out. Without one, the error is thrown to the nearest `<ErrorBoundary>`. */
  errorComponent?: ComponentFn<{ error: Error }>
  /** Milliseconds before `loadingComponent` is shown. Default `200`, as in Vue. */
  delay?: number
  /** Milliseconds after which a still-pending load becomes an error. Default: no timeout. */
  timeout?: number
  /**
   * `false` opts out of `<Suspense>` control: the component renders its own
   * `loadingComponent` / `errorComponent` even as the direct child of a
   * `<Suspense>`. Default `true`.
   */
  suspensible?: boolean
  /**
   * Called when the loader rejects. Call `retry()` to load again, or `fail()`
   * to give up; `attempts` counts the attempts so far (the first is `1`).
   */
  onError?: (error: Error, retry: () => void, fail: () => void, attempts: number) => void
}

/** The lazy-protocol members `defineAsyncComponent` adds (see `@pyreon/core`'s `lazy()`). */
export type AsyncComponent<P extends object = Props> = ComponentFn<P> & {
  __loading: () => boolean
  __load: () => Promise<void>
  __pending: () => boolean
  __view: () => () => VNode | true | null
}

const toError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)))

const loadFailed = (error: Error): null => raise(error, 'async component loader')

/** Mounted where a failed async component stood: its setup throws, so the error reaches the nearest `<ErrorBoundary>` exactly like any component that throws while mounting. */
const AsyncComponentError = /* @__PURE__ */ nativeCompat((props: { error: Error }): VNodeChild => loadFailed(props.error))

/**
 * Defines an async component that lazily loads on first use — Vue 3's
 * `defineAsyncComponent`, including every option of its options form
 * (`loadingComponent`, `errorComponent`, `delay`, `timeout`, `suspensible`,
 * `onError`).
 *
 * **`<Suspense>`.** A suspensible component (the default) implements
 * `@pyreon/core`'s lazy protocol: `__loading()` drives `<Suspense>`'s fallback
 * and `__load()` settles once the load has settled. Pyreon's `<Suspense>`
 * tracks its DIRECT child, so that is the case in which the boundary takes
 * over and the loading/error/delay/timeout options are ignored, as in Vue. An
 * async component anywhere else renders its own loading and error states.
 *
 * **SSR.** The server always waits for the load and renders the real content
 * (or `errorComponent`) — for a non-suspensible component too, since Vue's
 * server renderer also awaits every async component regardless of
 * `suspensible`. `delay` and `timeout` are client-only, as in Vue.
 *
 * **Errors.** A rejected load goes to `onError` first (which may `retry()`),
 * then renders `errorComponent` with `{ error }`, or — without one — is thrown
 * to the nearest `<ErrorBoundary>`. As in Vue, a failed load is retried by
 * the NEXT mount (or the next `<Suspense>` / SSR render that asks for it),
 * while an instance already showing the error keeps showing it; `onError`'s
 * `retry` retries within the same load.
 * A load that finishes AFTER its `timeout` still replaces the error with the
 * component, as in Vue.
 */
export function defineAsyncComponent<P extends object = Props>(
  source: AsyncComponentLoader<P> | AsyncComponentOptions<P>,
): AsyncComponent<P> {
  const opts: AsyncComponentOptions<P> = typeof source === 'function' ? { loader: source } : source
  const { loader, delay = 200, timeout, suspensible = true, onError: userOnError } = opts
  // Converted ONCE: `jsx()` would wrap a framework-style component the same way,
  // and doing it per render would mint a new wrapper each time.
  const loadingComponent = opts.loadingComponent ? toCompatComponent(opts.loadingComponent) : null
  const errorComponent = opts.errorComponent
    ? toCompatComponent(opts.errorComponent as ComponentFn)
    : null

  // Definition-level, like Vue's `resolvedComp` / `pendingRequest`: every
  // instance shares one request and one resolved component.
  const resolved = signal<ComponentFn | null>(null)
  let pendingRequest: Promise<ComponentFn> | null = null
  let retries = 0

  const retry = (): Promise<ComponentFn> => {
    retries++
    pendingRequest = null
    return request()
  }

  // Vue's `load()`: a rejection goes to `onError`, whose `retry` swaps in a new
  // request that this one then resolves with.
  const request = (): Promise<ComponentFn> => {
    if (pendingRequest) return pendingRequest
    const thisRequest: Promise<ComponentFn> = (pendingRequest = _loadOutsideRequest(loader)
      .catch((raw: unknown) => {
        const err = toError(raw)
        if (!userOnError) throw err
        return new Promise<ComponentFn<P> | { default: ComponentFn<P> }>((resolve, reject) => {
          userOnError(
            err,
            () => resolve(retry() as Promise<ComponentFn<P>>),
            () => reject(err),
            retries + 1,
          )
        })
      })
      .then((mod): ComponentFn | Promise<ComponentFn> => {
        if (thisRequest !== pendingRequest && pendingRequest) return pendingRequest
        const comp = typeof mod === 'function' ? mod : mod?.default
        if (typeof comp !== 'function') {
          throw new Error(
            `[Pyreon] defineAsyncComponent: the loader resolved to ${String(comp)}, not a component. ` +
              'Resolve to a component, or to a module whose `default` export is one.',
          )
        }
        return comp as ComponentFn
      }))
    return thisRequest
  }

  // One ATTEMPT = one load that every instance created while it runs shares.
  // Vue keeps the resolved component per definition but the error per instance:
  // its `onError` clears `pendingRequest`, so the NEXT mount starts a new load
  // while an instance already showing the error keeps showing it. The attempt
  // is that per-instance error, captured by each instance at setup.
  //
  // `shown` is what makes "the next mount" precise. A `<Suspense>` holding a
  // still-loading component does not mount it; when the load fails, the
  // boundary re-renders and mounts it for the FIRST time. That instance is,
  // in Vue terms, the one whose load failed — it must render the error, not
  // retry. Retrying there would loop forever on a permanently failing loader
  // (fail → boundary mounts child → child retries → boundary shows fallback →
  // fail → …). So an attempt is retried only once its failure has been SHOWN
  // by some instance; after that, a new consumer starts over.
  interface Attempt {
    readonly settled: Promise<void>
    readonly error: Signal<Error | null>
    shown: boolean
  }
  const attempt = signal<Attempt | null>(null)

  const startAttempt = (): Attempt => {
    const error = signal<Error | null>(null)
    const a: Attempt = {
      error,
      shown: false,
      // Settles, never rejects — the `__load` contract the SSR renderers await.
      settled: request().then(
        (comp) => resolved.set(toCompatComponent(comp)),
        (err: unknown) => {
          // Vue's per-instance `onError`: the failed request is dropped, so the
          // next load is a new one.
          pendingRequest = null
          error.set(toError(err))
        },
      ),
    }
    attempt.set(a)
    return a
  }

  /** The attempt a new consumer joins: the running one, or a fresh one when there is none or the last failure was already shown. */
  const joinAttempt = (): Attempt => {
    const a = attempt.peek()
    if (a && (a.error.peek() === null || !a.shown)) return a
    return startAttempt()
  }

  const startLoad = (): Promise<void> => joinAttempt().settled

  const renderError = (error: Error): VNode =>
    errorComponent
      ? pyreonH(errorComponent, { error })
      : pyreonH(AsyncComponentError as ComponentFn, { error })

  const AsyncComp = ((props: P): VNodeChild => {
    const ready = resolved.peek()
    // An accessor even when ready: the server always renders this branch (it
    // waited for the load), and the accessor's `<!--$-->` range is what lets a
    // client whose load is still pending keep the server's nodes standing.
    if (ready) return () => pyreonH(ready, props as Props)
    const mine = joinAttempt()
    const early = mine.error.peek()
    // Kept as a setup-time throw so a `<Suspense>`-controlled failure behaves
    // exactly like core's `lazy()` (the boundary's error path, SSR included).
    // Reached only by the instance that shows a failure no instance has shown
    // yet (see `Attempt`); any later mount starts a new load instead.
    if (early) {
      mine.shown = true
      if (errorComponent) return pyreonH(errorComponent, { error: early })

      return loadFailed(early)
    }

    // A suspensible component below a `<Suspense>` — at any depth, not only as
    // its direct child — makes that boundary show its fallback until the load
    // settles, as Vue's does. Its own loading state is then hidden with the
    // rest of the boundary's content.
    if (suspensible) useContext(SuspenseBoundaryContext)?.register(mine.settled)

    // Still loading, and not held back by a `<Suspense>`: this instance shows
    // its own loading state. Timers are per instance, as in Vue, and client-only
    // (the server has already waited on `__load`).
    const delayed = signal(!isServer && delay > 0)
    const timedOut = signal<Error | null>(null)
    let delayTimer: ReturnType<typeof setTimeout> | undefined
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined
    const clearTimers = () => {
      clearTimeout(delayTimer)
      clearTimeout(timeoutTimer)
      delayTimer = timeoutTimer = undefined
    }
    if (!isServer) {
      if (delay > 0) delayTimer = setTimeout(() => delayed.set(false), delay)
      if (timeout != null) {
        timeoutTimer = setTimeout(() => {
          if (resolved.peek() === null && mine.error.peek() === null) {
            timedOut.set(new Error(`Async component timed out after ${timeout}ms.`))
          }
        }, timeout)
      }
      // Leak class I: a settled load must not leave its timers (and the
      // closures they hold) pending; nor must an unmount.
      mine.settled.then(clearTimers)
      onUnmount(clearTimers)
    }

    return (): VNode | null => {
      // This instance's own failure wins over a component a LATER attempt
      // loaded: in Vue the errored instance keeps its error.
      const failure = mine.error()
      if (failure) {
        mine.shown = true
        return renderError(failure)
      }
      const comp = resolved()
      if (comp) return pyreonH(comp, props as Props)
      const error = timedOut()
      if (error) return renderError(error)
      return loadingComponent && !delayed() ? pyreonH(loadingComponent, null) : null
    }
  }) as AsyncComponent<P>

  AsyncComp.__loading = () => {
    if (resolved() !== null) return false
    // Joining may START a new attempt (a shown failure is retried by the next
    // consumer, `<Suspense>` included), so it runs untracked; the reads below
    // are what subscribe.
    runUntracked(joinAttempt)
    const a = attempt()
    const isLoading = a !== null && a.error() === null
    // A non-suspensible component must not put a client `<Suspense>` into its
    // fallback — it renders its own loading state. The server still waits.
    return isLoading && (suspensible || isServer)
  }
  // One boundary's own attempt, as an instance has its own (`mine`): several
  // boundaries wait for the same load, and each has to show its failure. Asked
  // through `__loading` alone, the second finds it already shown and loads
  // again because the load failed, without end.
  AsyncComp.__view = () => {
    let mine: Attempt | null = null
    // Hydration holds every place back until the load ends, so each needs the failure of the load that it waited for.
    const isHeldBack = suspensible || isServer || _suspenseHydrating()

    return () => {
      // Not suspensible: the component itself shows how its load goes.
      if (!isHeldBack) return null
      if (resolved() !== null) return null
      mine ??= runUntracked(joinAttempt)
      const failure = mine.error()
      if (failure === null) return true
      mine.shown = true
      // What this boundary does next is a new use.
      mine = null

      return renderError(failure)
    }
  }
  AsyncComp.__load = startLoad
  // Hydration waits for the real content regardless of `suspensible` (as Vue
  // does: its hydration awaits every async wrapper's loader), so the pending
  // state it reads is not the `<Suspense>`-facing `__loading`. Unlike
  // `__loading` this never calls `joinAttempt` itself — a pure check, since
  // whoever asks (`pendingLazyContent`) calls `__load()` right after, which
  // joins (or starts) the attempt on its own. No attempt yet is still
  // "pending" (nothing has failed); an attempt that already errored is not
  // (hydration should proceed and let the component render the error).
  AsyncComp.__pending = () => {
    if (resolved() !== null) return false
    const a = attempt()
    return a === null || a.error() === null
  }

  return nativeCompat(AsyncComp)
}

// ─── h ────────────────────────────────────────────────────────────────────────

/**
 * Re-export of Pyreon's `h()` function for creating VNodes.
 */
export { Fragment }
/** Vue's `h()` — builds a vnode; a component goes through the compat wrapper (see `createElement` in `./jsx-runtime`). */
export { createElement as h } from './jsx-runtime'

// ─── createApp ────────────────────────────────────────────────────────────────

interface App {
  /** Mount the application into a DOM element. Returns an unmount function. */
  mount(el: string | Element): () => void
  /** Install a plugin. */
  use(plugin: { install: (app: App) => void }): App
  /** Provide a value to the entire app tree. */
  provide<T>(key: string | symbol, value: T): App
}

/**
 * Creates a Pyreon application instance — Vue 3 `createApp()` compatible.
 */
export function createApp(component: ComponentFn, props?: Props): App {
  const provisions: Provisions = new Map()

  const app: App = {
    mount(el: string | Element): () => void {
      const container = typeof el === 'string' ? document.querySelector(el) : el
      if (!container) {
        throw new Error(`[Pyreon] Cannot find mount target: ${el}`)
      }
      // The root goes through the compat wrapper like every JSX-rendered
      // component: built with core's `h()` it never re-rendered when its
      // state changed (the wrapper is what re-runs a Vue-style component).
      const vnode = pyreonH(toCompatComponent(component), props ?? null)

      return pyreonMount(provisions.size > 0 ? pyreonH(Provided, { values: provisions }, vnode) : vnode, container)
    },
    use(plugin: { install: (app: App) => void }): App {
      plugin.install(app)
      return app
    },
    provide<T>(key: string | symbol, value: T): App {
      provisions.set(key, value)
      return app
    },
  }

  return app
}

// ─── effectScope / getCurrentScope / onScopeDispose ──────────────────────────

export interface EffectScopeCompat {
  /** Run a function within this scope. Returns undefined if scope is stopped. */
  run<T>(fn: () => T): T | undefined
  /** Stop the scope and dispose all collected effects/cleanups. */
  stop(): void
  /** Whether the scope is still active. */
  active: boolean
}

let _currentEffectScope: EffectScopeCompat | null = null

/**
 * Creates an effect scope that collects reactive effects for grouped disposal.
 *
 * @param detached - If true, the scope is not collected by a parent scope.
 */
export function effectScope(detached?: boolean): EffectScopeCompat {
  const cleanups: (() => void)[] = []
  let active = true

  const scope: EffectScopeCompat = {
    get active() {
      return active
    },
    run<T>(fn: () => T): T | undefined {
      if (!active) return undefined
      const prev = _currentEffectScope
      _currentEffectScope = scope
      try {
        return fn()
      } finally {
        _currentEffectScope = prev
      }
    },
    stop() {
      if (!active) return
      active = false
      for (const fn of cleanups) fn()
      cleanups.length = 0
    },
  }

  // Auto-collect in parent scope unless detached
  if (!detached && _currentEffectScope) {
    const parentCleanups = (_currentEffectScope as EffectScopeCompat & { _cleanups?: (() => void)[] })
      ._cleanups
    if (parentCleanups) parentCleanups.push(() => scope.stop())
  }
  ;(scope as EffectScopeCompat & { _cleanups: (() => void)[] })._cleanups = cleanups

  return scope
}

/**
 * Returns the current active effect scope, or undefined if none.
 */
export function getCurrentScope(): EffectScopeCompat | undefined {
  return _currentEffectScope ?? undefined
}

/**
 * Registers a cleanup function on the current effect scope.
 */
export function onScopeDispose(fn: () => void): void {
  if (_currentEffectScope) {
    ;(
      _currentEffectScope as EffectScopeCompat & { _cleanups: (() => void)[] }
    )._cleanups.push(fn)
  }
}

// ─── onErrorCaptured / onRenderTracked / onRenderTriggered ───────────────────

/**
 * Registers a callback for errors of the components below this one: in their
 * setup, render function, lifecycle hooks and watchers, and in an async
 * component that does not load. The nearest component is asked first. `false`
 * stops the error: the component it came from shows nothing until it renders
 * again. Otherwise the error goes on, up to an `<ErrorBoundary>`.
 */
export function onErrorCaptured<TError = Error>(hook: ErrorCapturedHook<TError>): void {
  const ctx = getCurrentCtx()
  if (!ctx) return
  const idx = getHookIndex()
  if (idx < ctx.hooks.length) return // Already registered
  ctx.hooks[idx] = true
  if (!ctx.captured) {
    ctx.captured = []
    ctx.provided ??= new Map()
    ctx.provided.set(ErrorBoundaryContext.id, capturing(ctx.captured))
  }
  ctx.captured.push(hook as ErrorCapturedHook)
}

/**
 * Dev-only lifecycle hook — no-op in Pyreon.
 */
export function onRenderTracked(
  _fn: (event: { key: string; type: string }) => void,
): void {
  // Dev-only hook — no equivalent in Pyreon
}

/**
 * Dev-only lifecycle hook — no-op in Pyreon.
 */
export function onRenderTriggered(
  _fn: (event: { key: string; type: string }) => void,
): void {
  // Dev-only hook — no equivalent in Pyreon
}

// ─── Teleport / KeepAlive ────────────────────────────────────────────────────

/**
 * Teleport — renders children into a different DOM element.
 * Maps to Pyreon's Portal.
 */
function TeleportImpl(props: {
  to: string | Element
  children?: VNodeChild
}): VNodeChild {
  // The server has no document to look the target up in, and renders nothing for a Portal.
  if (isServer) return null
  const target =
    typeof props.to === 'string' ? document.querySelector(props.to) : props.to
  if (!target) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(`[Pyreon] <Teleport> found no element for to="${String(props.to)}", so it renders nothing. The target must be in the document before the Teleport mounts.`)
    }

    return null
  }

  return Portal({ target, children: props.children ?? null })
}

/**
 * KeepAlive — mounts its children once and keeps them alive (state preserved)
 * even when hidden, instead of destroying/recreating them.
 *
 * Wraps `@pyreon/runtime-dom`'s real KeepAlive. Vue's `<KeepAlive>` keeps a
 * cache of inactive component instances; this maps the common single-slot
 * usage to Pyreon's `active`-accessor model.
 *
 * LIMITATIONS vs Vue 3:
 *  - Vue's `include` / `exclude` / `max` props are NOT supported. Pyreon's
 *    KeepAlive is a single always-mounted slot toggled by an `active`
 *    accessor — there is no per-component LRU cache to filter or bound.
 *    These props are accepted (so existing Vue code typechecks) but ignored.
 *  - Vue toggles activation via the dynamic child (`<component :is>`); here
 *    you pass an `active` accessor (`() => boolean`). When omitted, children
 *    are always mounted and visible (a faithful default — nothing is
 *    destroyed, matching KeepAlive's core guarantee).
 *
 * @example
 * import { KeepAlive, ref } from "@pyreon/vue-compat"
 *
 * function App() {
 *   const showA = ref(true)
 *   return (
 *     <KeepAlive active={() => showA.value}>
 *       <ExpensiveTab />
 *     </KeepAlive>
 *   )
 * }
 */
function KeepAliveImpl(props: {
  active?: () => boolean
  /** Accepted for Vue compatibility — ignored (no per-instance cache). */
  include?: string | RegExp | (string | RegExp)[]
  /** Accepted for Vue compatibility — ignored (no per-instance cache). */
  exclude?: string | RegExp | (string | RegExp)[]
  /** Accepted for Vue compatibility — ignored (no per-instance cache). */
  max?: number
  children?: VNodeChild
}): VNodeChild {
  return PyreonKeepAlive({
    ...(props.active !== undefined ? { active: props.active } : {}),
    children: props.children ?? null,
  })
}

// ─── Transition / TransitionGroup ────────────────────────────────────────────

/**
 * Transition — adds CSS enter/leave animation classes to a single child,
 * controlled by a reactive `show` accessor.
 *
 * Wraps `@pyreon/runtime-dom`'s Transition. Vue's class-name conventions
 * (`enter-from-class`, `enter-active-class`, …) are mapped onto Pyreon's
 * (`enterFrom`, `enterActive`, …), and Vue's `@before-enter` / `@after-enter`
 * style hooks are mapped onto Pyreon's `onBeforeEnter` / `onAfterEnter`.
 *
 * LIMITATIONS vs Vue 3:
 *  - Vue's `<Transition>` infers visibility from a `v-if` / `v-show` on its
 *    child. Pyreon has no template directives, so you MUST pass an explicit
 *    `show: () => boolean` accessor. Without it the child is shown
 *    unconditionally (no enter/leave is ever triggered).
 *  - `mode` ("out-in" / "in-out"), `css: false`, and JS-only hook-driven
 *    transitions are NOT supported — Pyreon's Transition is CSS-class based.
 *    The props are accepted for typechecking but ignored.
 *  - The Vue `name` convention (`name="fade"` → `fade-enter-from` …) is
 *    preserved 1:1 (Pyreon uses the identical class-name scheme).
 *
 * @example
 * import { Transition, ref } from "@pyreon/vue-compat"
 *
 * function App() {
 *   const visible = ref(false)
 *   return (
 *     <Transition name="fade" show={() => visible.value}>
 *       <div class="modal">Hello</div>
 *     </Transition>
 *   )
 * }
 * // CSS:
 * //   .fade-enter-from, .fade-leave-to     { opacity: 0; }
 * //   .fade-enter-active, .fade-leave-active { transition: opacity 300ms; }
 */
function TransitionImpl(props: {
  name?: string
  show?: () => boolean
  appear?: boolean
  /** Vue class-name prop — mapped to Pyreon's `enterFrom`. */
  enterFromClass?: string
  /** Vue class-name prop — mapped to Pyreon's `enterActive`. */
  enterActiveClass?: string
  /** Vue class-name prop — mapped to Pyreon's `enterTo`. */
  enterToClass?: string
  /** Vue class-name prop — mapped to Pyreon's `leaveFrom`. */
  leaveFromClass?: string
  /** Vue class-name prop — mapped to Pyreon's `leaveActive`. */
  leaveActiveClass?: string
  /** Vue class-name prop — mapped to Pyreon's `leaveTo`. */
  leaveToClass?: string
  /** Accepted for Vue compatibility — ignored (CSS-class transitions only). */
  mode?: 'in-out' | 'out-in' | 'default'
  /** Accepted for Vue compatibility — ignored (CSS-class transitions only). */
  css?: boolean
  onBeforeEnter?: (el: HTMLElement) => void
  onAfterEnter?: (el: HTMLElement) => void
  onBeforeLeave?: (el: HTMLElement) => void
  onAfterLeave?: (el: HTMLElement) => void
  children?: VNodeChild
}): VNodeChild {
  return PyreonTransition({
    show: props.show ?? (() => true),
    ...(props.name !== undefined ? { name: props.name } : {}),
    ...(props.appear !== undefined ? { appear: props.appear } : {}),
    ...(props.enterFromClass !== undefined ? { enterFrom: props.enterFromClass } : {}),
    ...(props.enterActiveClass !== undefined ? { enterActive: props.enterActiveClass } : {}),
    ...(props.enterToClass !== undefined ? { enterTo: props.enterToClass } : {}),
    ...(props.leaveFromClass !== undefined ? { leaveFrom: props.leaveFromClass } : {}),
    ...(props.leaveActiveClass !== undefined ? { leaveActive: props.leaveActiveClass } : {}),
    ...(props.leaveToClass !== undefined ? { leaveTo: props.leaveToClass } : {}),
    ...(props.onBeforeEnter !== undefined ? { onBeforeEnter: props.onBeforeEnter } : {}),
    ...(props.onAfterEnter !== undefined ? { onAfterEnter: props.onAfterEnter } : {}),
    ...(props.onBeforeLeave !== undefined ? { onBeforeLeave: props.onBeforeLeave } : {}),
    ...(props.onAfterLeave !== undefined ? { onAfterLeave: props.onAfterLeave } : {}),
    children: props.children ?? null,
  })
}

/**
 * TransitionGroup — animates a keyed reactive list with CSS enter/leave plus
 * FLIP move animations.
 *
 * Wraps `@pyreon/runtime-dom`'s TransitionGroup. Vue's class-name props are
 * mapped onto Pyreon's, same as {@link Transition}.
 *
 * LIMITATIONS vs Vue 3:
 *  - Vue's `<TransitionGroup>` renders its children via slots and reads keys
 *    from the child VNode `key`. Pyreon's API is explicit: pass `items`
 *    (a reactive accessor), `by` (stable key extractor), and `render`
 *    (returns one DOM-element VNode per item). This is the faithful Pyreon
 *    shape — the animation behavior (enter/leave/FLIP-move) is identical.
 *  - `mode` and `css: false` are NOT supported (CSS-class transitions only).
 *
 * @example
 * import { TransitionGroup, ref } from "@pyreon/vue-compat"
 *
 * function App() {
 *   const items = ref([{ id: 1 }, { id: 2 }])
 *   return (
 *     <TransitionGroup
 *       tag="ul"
 *       name="list"
 *       items={() => items.value}
 *       by={(it) => it.id}
 *       render={(it) => <li class="item">{it.id}</li>}
 *     />
 *   )
 * }
 */
function TransitionGroupImpl<T = unknown>(props: {
  tag?: string
  name?: string
  appear?: boolean
  enterFromClass?: string
  enterActiveClass?: string
  enterToClass?: string
  leaveFromClass?: string
  leaveActiveClass?: string
  leaveToClass?: string
  /** Vue class-name prop — mapped to Pyreon's `moveClass`. */
  moveClass?: string
  items: () => T[]
  by: (item: T, index: number) => string | number
  render: (item: T, index: number) => ReturnType<typeof pyreonH>
  onBeforeEnter?: (el: HTMLElement) => void
  onAfterEnter?: (el: HTMLElement) => void
  onBeforeLeave?: (el: HTMLElement) => void
  onAfterLeave?: (el: HTMLElement) => void
}): VNodeChild {
  return PyreonTransitionGroup<T>({
    items: props.items,
    by: props.by,
    render: props.render,
    ...(props.tag !== undefined ? { tag: props.tag } : {}),
    ...(props.name !== undefined ? { name: props.name } : {}),
    ...(props.appear !== undefined ? { appear: props.appear } : {}),
    ...(props.enterFromClass !== undefined ? { enterFrom: props.enterFromClass } : {}),
    ...(props.enterActiveClass !== undefined ? { enterActive: props.enterActiveClass } : {}),
    ...(props.enterToClass !== undefined ? { enterTo: props.enterToClass } : {}),
    ...(props.leaveFromClass !== undefined ? { leaveFrom: props.leaveFromClass } : {}),
    ...(props.leaveActiveClass !== undefined ? { leaveActive: props.leaveActiveClass } : {}),
    ...(props.leaveToClass !== undefined ? { leaveTo: props.leaveToClass } : {}),
    ...(props.moveClass !== undefined ? { moveClass: props.moveClass } : {}),
    ...(props.onBeforeEnter !== undefined ? { onBeforeEnter: props.onBeforeEnter } : {}),
    ...(props.onAfterEnter !== undefined ? { onAfterEnter: props.onAfterEnter } : {}),
    ...(props.onBeforeLeave !== undefined ? { onBeforeLeave: props.onBeforeLeave } : {}),
    ...(props.onAfterLeave !== undefined ? { onAfterLeave: props.onAfterLeave } : {}),
  })
}

// ─── Suspense ────────────────────────────────────────────────────────────────

/**
 * Suspense — shows `fallback` content while an async (lazy) child is loading.
 *
 * Re-exports `@pyreon/core`'s Suspense. Vue 3's `<Suspense>` uses named
 * `#default` / `#fallback` slots; this maps the `fallback` slot to Pyreon
 * Suspense's `fallback` prop and the default slot to `children`.
 *
 * LIMITATIONS vs Vue 3:
 *  - Vue resolves `<Suspense>` against any `async setup()` in the subtree and
 *    supports `@resolve` / `@pending` / `@fallback` events plus the `timeout`
 *    prop. Pyreon's Suspense resolves against components carrying a
 *    `__loading` accessor (e.g. {@link defineAsyncComponent} output) and does
 *    not emit those events. The events / `timeout` prop are accepted for
 *    typechecking but ignored.
 *
 * @example
 * import { Suspense, defineAsyncComponent } from "@pyreon/vue-compat"
 *
 * const AsyncPage = defineAsyncComponent(() => import("./Page"))
 *
 * function App() {
 *   return (
 *     <Suspense fallback={<div>Loading…</div>}>
 *       <AsyncPage />
 *     </Suspense>
 *   )
 * }
 */
function VueSuspense(props: {
  fallback?: VNodeChild
  /** Accepted for Vue compatibility — ignored (no timeout phase). */
  timeout?: number
  children?: VNodeChild
}): VNodeChild {
  // Render core's Suspense as a CHILD vnode rather than calling it: the SSR
  // renderers recognise a boundary by `vnode.type === Suspense` (core's), both
  // to stream it and to wait for a still-loading lazy child. Called directly,
  // the boundary's type was this function and a pending
  // `defineAsyncComponent` rendered the fallback on the server forever.
  return pyreonH(PyreonSuspense, {
    fallback: props.fallback ?? null,
    children: props.children ?? null,
  })
}
// Native so `jsx()` does not wrap it — the boundary has no Vue-style render
// semantics, and wrapping only adds a compat render frame around it.
export const Suspense = /* @__PURE__ */ nativeCompat(VueSuspense)

// Framework components built on Pyreon's own runtime components (Portal,
// KeepAlive, Transition, TransitionGroup) are `nativeCompat`, like `Suspense`:
// the compat wrapper would run their bodies inside a Vue-style render frame
// (untracked, re-run on every state change), where `<KeepAlive>` rendered its
// children as nothing. Assignment + PURE keeps them tree-shakeable.
export const Teleport = /* @__PURE__ */ nativeCompat(TeleportImpl)
export const KeepAlive = /* @__PURE__ */ nativeCompat(KeepAliveImpl)
export const Transition = /* @__PURE__ */ nativeCompat(TransitionImpl)
export const TransitionGroup = /* @__PURE__ */ nativeCompat(TransitionGroupImpl)

// ─── getCurrentInstance / useSlots / useAttrs ────────────────────────────────

/**
 * Vue-compatible component-instance handle.
 *
 * Backed by the compat hook-context. Only the fields commonly read by
 * composable libraries are populated. See {@link getCurrentInstance}.
 */
export interface ComponentInternalInstance {
  /** Monotonic per-instance id. */
  uid: number
  /**
   * Vue's `proxy` — the component public instance. In this shim it is an
   * empty object (Pyreon components are plain functions; there is no
   * `this`-bound options instance). Present so `inst.proxy` access doesn't
   * throw; do not rely on reading reactive state off it.
   */
  proxy: Record<string, unknown>
  /** Slots derived from the current component's children. */
  slots: Record<string, (() => VNodeChild) | undefined>
  /** Fallthrough attrs (declared props excluded — mirrors `useAttrs()`). */
  attrs: Record<string, unknown>
  /**
   * Emits an event by invoking the matching `on{Event}` prop handler —
   * same behavior as the `emit` on `defineComponent`'s setup context.
   * Libraries that call `instance.emit(...)` (vee-validate, etc.) work.
   */
  emit: (event: string, ...args: unknown[]) => void
  /** `true` — present for libraries that branch on `isMounted`-like flags. */
  isMounted: boolean
  /** @internal — the underlying compat render context. */
  _ctx: ReturnType<typeof getCurrentCtx>
}

let _instanceUid = 0

/**
 * Returns a handle to the current component instance, or `null` if called
 * outside a component setup.
 *
 * Vue 3's `getCurrentInstance()` is an internal API many composable libraries
 * (vee-validate, vue-i18n, pinia plugins, …) read for `uid`, `proxy`, `slots`,
 * `attrs`. This shim returns a minimal stable object with those fields so such
 * libraries don't crash.
 *
 * LIMITATIONS vs Vue 3:
 *  - `proxy` is an empty object — Pyreon components are plain functions with
 *    no `this`-bound Options instance. Code that reads reactive state off
 *    `instance.proxy.$data` / `.$props` will not work; use `props` directly.
 *  - `instance.emit(event, ...args)` IS provided (invokes the matching
 *    `on{Event}` prop handler). `instance.attrs` is the fallthrough split
 *    (declared props excluded) when the component used `defineComponent({
 *    props })`; otherwise it is the full props object.
 *  - `appContext`, `parent`, `vnode`, `expose`, render internals are NOT
 *    provided. Libraries that walk the parent chain are not supported.
 *  - The same `uid` is stable across re-renders of the same instance
 *    (hook-indexed), matching Vue's per-instance-id guarantee.
 *
 * @example
 * import { getCurrentInstance } from "@pyreon/vue-compat"
 *
 * function useUid() {
 *   const inst = getCurrentInstance()
 *   return inst ? inst.uid : -1
 * }
 */
export function getCurrentInstance(): ComponentInternalInstance | null {
  const ctx = getCurrentCtx()
  if (!ctx) return null

  const idx = getHookIndex()
  if (idx < ctx.hooks.length) {
    return ctx.hooks[idx] as ComponentInternalInstance
  }

  const props = ctx._props ?? {}
  const children = (props as Record<string, unknown>).children as VNodeChild | undefined
  const instance: ComponentInternalInstance = {
    uid: _instanceUid++,
    proxy: {},
    slots: {
      default: children !== undefined ? () => children : undefined,
    },
    attrs: splitVueAttrs(props, ctx._declaredProps),
    emit: (event: string, ...args: unknown[]) => {
      const handlerKey = `on${event.charAt(0).toUpperCase()}${event.slice(1)}`
      const handler = (props as Record<string, unknown>)[handlerKey]
      if (typeof handler === 'function') (handler as (...a: unknown[]) => void)(...args)
    },
    isMounted: true,
    _ctx: ctx,
  }
  ctx.hooks[idx] = instance
  return instance
}

/**
 * Returns the current component's slots — a map of slot-name → render
 * function. Only the `default` slot is populated (derived from `children`),
 * matching how `@pyreon/vue-compat` models slots elsewhere
 * ({@link defineComponent}'s setup context).
 *
 * LIMITATIONS vs Vue 3:
 *  - Vue supports arbitrary named + scoped slots resolved from the parent
 *    template. Pyreon passes a single `children` payload, so only
 *    `slots.default` is available. Named/scoped slots are not modeled.
 *  - Returns an empty object (no `default`) when there are no children or
 *    when called outside a component.
 *
 * @example
 * import { useSlots } from "@pyreon/vue-compat"
 *
 * function Wrapper() {
 *   const slots = useSlots()
 *   return <div class="box">{slots.default?.()}</div>
 * }
 */
export function useSlots(): Record<string, (() => VNodeChild) | undefined> {
  const ctx = getCurrentCtx()
  if (!ctx) return {}
  const props = ctx._props ?? {}
  const children = (props as Record<string, unknown>).children as VNodeChild | undefined
  if (children === undefined) return {}
  return { default: () => children }
}

/**
 * Returns the current component's non-prop attributes.
 *
 * In Vue, `useAttrs()` is the fallthrough attributes NOT declared in `props`.
 * `@pyreon/vue-compat` does not do declared-prop separation (components are
 * plain functions receiving one `props` object), so this returns the full
 * props object — every consumer-supplied attribute is present.
 *
 * LIMITATIONS vs Vue 3:
 *  - No declared-vs-fallthrough split: `useAttrs()` here === the full props
 *    object (including any that Vue would have consumed as declared props).
 *    Read the specific keys you need; don't assume the result excludes
 *    declared props.
 *  - Returns an empty object when called outside a component.
 *
 * @example
 * import { useAttrs } from "@pyreon/vue-compat"
 *
 * function Passthrough() {
 *   const attrs = useAttrs()
 *   return <input {...attrs} />
 * }
 */
export function useAttrs(): Record<string, unknown> {
  const ctx = getCurrentCtx()
  if (!ctx) return {}
  // Vue's `attrs` = fallthrough props (declared props excluded). The split is
  // known when the component used `defineComponent({ props })`; otherwise the
  // full props object is returned (honest — the split is unknowable).
  return splitVueAttrs(ctx._props ?? {}, ctx._declaredProps)
}

// ─── watchPostEffect / watchSyncEffect ───────────────────────────────────────

/**
 * Runs a watchEffect that flushes after DOM updates.
 * In Pyreon, same as `watchEffect()`; never on a server, as in Vue.
 */
export function watchPostEffect(
  fn: (onCleanup: (fn: () => void) => void) => void,
): () => void {
  return watchEffect(fn, { flush: 'post' })
}

/**
 * Runs a watchEffect that flushes synchronously.
 * In Pyreon, same as `watchEffect()`; on a server it follows every change, as in Vue.
 */
export function watchSyncEffect(
  fn: (onCleanup: (fn: () => void) => void) => void,
): () => void {
  return watchEffect(fn, { flush: 'sync' })
}

// ─── customRef ───────────────────────────────────────────────────────────────

/**
 * Creates a customized ref with explicit control over dependency tracking
 * and update triggering.
 *
 * Inside a component: hook-indexed. `trigger` tells the watchers and what reads
 * the ref in a function, like `{() => search.value}`. It does not render the
 * component again: a debounced field would be replaced while the user types.
 */
export function customRef<T>(
  factory: (
    track: () => void,
    trigger: () => void,
  ) => { get: () => T; set: (v: T) => void },
): Ref<T> {
  return hooked(() => {
    const s = signal(0)
    const { get, set } = factory(
      () => { s(); return undefined as never }, // track — reading the signal subscribes
      () => s.set(s.peek() + 1), // trigger — bump version to re-notify
    )

    return markRawStore({
      [V_IS_REF]: true as const,
      get value(): T {
        return get()
      },
      set value(v: T) {
        set(v)
      },
    }) as Ref<T>
  })
}

// ─── version ─────────────────────────────────────────────────────────────────

/**
 * Compatibility version string — indicates Vue 3 API compatibility.
 */
export const version = '3.5.0-pyreon'

// ─── Type exports ────────────────────────────────────────────────────────────

export type { ComponentFn as Component } from '@pyreon/core'
export type {
  ExtractPropTypes,
  ExtractPublicPropTypes,
  PropConstructor,
  PropOptions,
  PropsOption,
  PropType,
  PropTypeOption,
} from './prop-options'
export type { VNodeChild as VNode } from '@pyreon/core'

/** Vue-compatible emits options type. */
export type EmitsOptions = Record<string, (...args: unknown[]) => void>

/** Vue-compatible setup context. */
export type SetupContext = {
  emit: (event: string, ...args: unknown[]) => void
  slots: Record<string, (() => VNodeChild) | undefined>
  attrs: Record<string, unknown>
}

/** Vue-compatible plugin interface. */
export type Plugin = { install: (app: App) => void }

/** Vue-compatible directive type (stub). */
export type Directive = Record<string, unknown>

/** Vue-compatible injection key with type branding. */
export type InjectionKey<T> = symbol & { __type: T }

// ─── Additional re-exports ────────────────────────────────────────────────────

export { batch } from '@pyreon/reactivity'
