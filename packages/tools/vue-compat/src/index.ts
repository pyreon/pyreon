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
 *  - `deep` option in watch() is ignored — Pyreon tracks dependencies automatically.
 *  - `shallowReactive` uses per-property signals (still shallow, but Pyreon-flavored).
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
  createContext,
  Fragment,
  nativeCompat,
  onMount,
  onUnmount,
  onUpdate,
  Portal,
  pushContext,
  h as pyreonH,
  Suspense as PyreonSuspense,
  SuspenseBoundaryContext,
  useContext,
} from '@pyreon/core'
import {
  removeContextFrame,
} from '@pyreon/core/internal'
import {
  batch,
  createStore,
  markRaw as markRawStore,
  effect,
  computed as pyreonComputed,
  nextTick as pyreonNextTick,
  type Signal,
  isServer,
  runUntracked,
  signal,
} from '@pyreon/reactivity'
import {
  KeepAlive as PyreonKeepAlive,
  mount as pyreonMount,
  Transition as PyreonTransition,
  TransitionGroup as PyreonTransitionGroup,
} from '@pyreon/runtime-dom'
import { getCurrentCtx, getHookIndex, toCompatComponent } from './jsx-runtime'
import { normalizeProps, type PropsOption, resolveProps, warnInvalidProps } from './prop-options'

// ─── Internal symbols ─────────────────────────────────────────────────────────

const V_IS_REF = Symbol.for('__v_isRef')
const V_IS_READONLY = Symbol('__v_isReadonly')
const V_SKIP = Symbol('__v_skip')
const V_RAW = Symbol('__v_raw')

// ─── Ref ──────────────────────────────────────────────────────────────────────

export interface Ref<T = unknown> {
  value: T
  readonly [V_IS_REF]: true
}

/**
 * Creates a reactive ref wrapping the given value.
 * Access via `.value` — reads track, writes trigger.
 *
 * Inside a component: hook-indexed. The setter also calls `scheduleRerender()`.
 * Outside a component: creates a standalone reactive ref.
 */
export function ref<T>(value: T): Ref<T> {
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length) return ctx.hooks[idx] as Ref<T>

    const s = signal(value)
    const { scheduleRerender } = ctx
    const r = markRawStore({
      [V_IS_REF]: true as const,
      get value(): T {
        return s()
      },
      set value(v: T) {
        s.set(v)
        scheduleRerender()
      },
      /** @internal — access underlying signal for triggerRef */
      _signal: s,
      _scheduleRerender: scheduleRerender,
    })
    ctx.hooks[idx] = r
    return r as Ref<T>
  }

  // Outside component
  const s = signal(value)
  const r = markRawStore({
    [V_IS_REF]: true as const,
    get value(): T {
      return s()
    },
    set value(v: T) {
      s.set(v)
    },
    /** @internal — access underlying signal for triggerRef */
    _signal: s,
  })
  return r as Ref<T>
}

/**
 * Creates a shallow ref — same as `ref()` in Pyreon since signals are inherently shallow.
 */
export function shallowRef<T>(value: T): Ref<T> {
  return ref(value)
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
 * Returns `true` if the value is a ref (created by `ref()` or `computed()`).
 */
export function isRef(val: unknown): val is Ref {
  return (
    val !== null && typeof val === 'object' && (val as Record<symbol, unknown>)[V_IS_REF] === true
  )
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
    const c = pyreonComputed(getter)
    const { scheduleRerender } = ctx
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
        scheduleRerender()
      },
    })
    ctx.hooks[idx] = r
    return r as ComputedRef<T>
  }

  // Outside component
  const getter = typeof fnOrOptions === 'function' ? fnOrOptions : fnOrOptions.get
  const setter = typeof fnOrOptions === 'object' ? fnOrOptions.set : undefined
  const c = pyreonComputed(getter)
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

// WeakMap to track raw objects behind reactive proxies
const rawMap = new WeakMap<object, object>()
/**
 * raw object → its component-free `reactive()` proxy, so `reactive(raw)` is
 * the SAME proxy every time (Vue's `reactiveMap`). Weak on the raw object: an
 * entry lives exactly as long as the object it describes, so no eviction policy
 * is needed (not a class-C cache).
 */
const reactiveCache = new WeakMap<object, object>()

function isCollection(v: object): v is Map<unknown, unknown> | Set<unknown> {
  return v instanceof Map || v instanceof Set
}

function isIntegerKey(key: PropertyKey): boolean {
  return typeof key === 'string' && key !== '' && String(Math.trunc(Number(key))) === key
}

/**
 * Wrap a `createStore` proxy (or a raw Map/Set) with the Vue-specific layer:
 * - a ref stored in an object property is UNWRAPPED on read and written
 *   THROUGH on assignment (Vue does this for object properties, not array
 *   indexes);
 * - a Map/Set is made reactive (`createStore` leaves collections raw, so
 *   `map.set` used to notify nobody);
 * - nested values get the same layer (cached per target, so identity is stable);
 * - `onWrite` (a component's re-render) fires on writes at ANY depth.
 */
function makeVueReactive<T extends object>(
  target: T,
  raw: object,
  onWrite: (() => void) | null,
  cache: WeakMap<object, object>,
): T {
  const hit = cache.get(target)
  if (hit) return hit as T
  const proxy = isCollection(target)
    ? makeCollection(target, onWrite, cache)
    : new Proxy(target, {
        get(t, key, receiver) {
          const v = Reflect.get(t, key, receiver)
          if (typeof key === 'symbol') return v
          if (isRef(v)) {
            return Array.isArray(t) && isIntegerKey(key) ? v : (v as Ref).value
          }
          if (v !== null && typeof v === 'object' && !(v as Record<symbol, boolean>)[V_SKIP]) {
            const inner = rawMap.get(v as object) ?? (v as object)
            return makeVueReactive(v as object, inner, onWrite, cache)
          }
          return v
        },
        set(t, key, value, receiver) {
          const old = Reflect.get(t, key, receiver)
          const next = value !== null && typeof value === 'object' ? (rawMap.get(value) ?? value) : value
          let result = true
          if (!Array.isArray(t) && isRef(old) && !isRef(next)) {
            ;(old as Ref).value = next
          } else {
            result = Reflect.set(t, key, next, receiver)
          }
          onWrite?.()
          return result
        },
        deleteProperty(t, key) {
          const result = Reflect.deleteProperty(t, key)
          onWrite?.()
          return result
        },
      })
  cache.set(target, proxy)
  rawMap.set(proxy, raw)
  return proxy as T
}

/**
 * Reactive Map/Set: one version signal per collection, read by every query
 * method and bumped by every mutation that changes something. Coarser than
 * Vue's per-key tracking (a `get('a')` re-runs on `set('b', …)`), but never
 * stale. Object values come back through the reactive layer, as in Vue.
 */
function makeCollection(
  target: Map<unknown, unknown> | Set<unknown>,
  onWrite: (() => void) | null,
  cache: WeakMap<object, object>,
): object {
  const version = signal(0)
  const bump = () => {
    version.set(version.peek() + 1)
    onWrite?.()
  }
  const wrap = (v: unknown): unknown =>
    v !== null && typeof v === 'object' && !(v as Record<symbol, boolean>)[V_SKIP]
      ? makeVueReactive(isCollection(v as object) ? (v as object) : createStore(v as object), v as object, onWrite, cache)
      : v
  const unwrapArg = (v: unknown): unknown =>
    v !== null && typeof v === 'object' ? (rawMap.get(v as object) ?? v) : v
  const isMap = target instanceof Map
  const proxyRef: object = new Proxy(target, {
    get(t, key) {
      if (key === 'size') {
        version()
        return t.size
      }
      switch (key) {
        case 'get':
          return (k: unknown) => {
            version()
            return wrap((t as Map<unknown, unknown>).get(unwrapArg(k)))
          }
        case 'has':
          return (k: unknown) => {
            version()
            return t.has(unwrapArg(k))
          }
        case 'set':
          return (k: unknown, v: unknown) => {
            const m = t as Map<unknown, unknown>
            const rk = unwrapArg(k)
            const rv = unwrapArg(v)
            const changed = !m.has(rk) || !Object.is(m.get(rk), rv)
            m.set(rk, rv)
            if (changed) bump()
            return proxyRef
          }
        case 'add':
          return (v: unknown) => {
            const rv = unwrapArg(v)
            if (!(t as Set<unknown>).has(rv)) {
              ;(t as Set<unknown>).add(rv)
              bump()
            }
            return proxyRef
          }
        case 'delete':
          return (k: unknown) => {
            const removed = t.delete(unwrapArg(k))
            if (removed) bump()
            return removed
          }
        case 'clear':
          return () => {
            if (t.size === 0) return
            t.clear()
            bump()
          }
        case 'forEach':
          return (cb: (v: unknown, k: unknown, c: unknown) => void, thisArg?: unknown) => {
            version()
            t.forEach((v, k) => cb.call(thisArg, wrap(v), isMap ? wrap(k) : wrap(v), proxyRef))
          }
        case 'keys':
        case 'values':
        case 'entries':
        case Symbol.iterator:
          return () => {
            version()
            const kind =
              key === Symbol.iterator ? (isMap ? 'entries' : 'values') : (key as 'keys' | 'values' | 'entries')
            const it = (t as Map<unknown, unknown>)[kind]() as Iterator<unknown>
            return {
              next() {
                const r = it.next()
                if (r.done) return r
                const value =
                  kind === 'entries'
                    ? [wrap((r.value as unknown[])[0]), wrap((r.value as unknown[])[1])]
                    : wrap(r.value)
                return { done: false, value }
              },
              [Symbol.iterator]() {
                return this
              },
            }
          }
        default: {
          const v = Reflect.get(t, key, t)
          return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v
        }
      }
    },
  })
  return proxyRef
}

/**
 * Creates a deeply reactive proxy from a plain object (or a Map / Set).
 * Backed by Pyreon's `createStore()`, with Vue's ref unwrapping on top.
 *
 * - `reactive(raw)` returns the same proxy for the same raw object, and
 *   `reactive(proxy)` returns `proxy` (Vue's identity rules).
 * - Inside a component: hook-indexed, and a write at any depth schedules the
 *   component's re-render.
 */
/**
 * Vue's `UnwrapNestedRefs`: a ref stored in an object property reads as its
 * value. Collections, functions and built-ins are left as they are; array
 * elements keep their refs (Vue does not unwrap array indexes).
 */
export type UnwrapNestedRefs<T> =
  T extends Ref<infer V>
    ? V
    : // oxlint-disable-next-line typescript/no-unsafe-function-type -- any callable is left untouched
      T extends Function | Map<unknown, unknown> | Set<unknown> | WeakMap<object, unknown> | WeakSet<object> | Date | RegExp | Promise<unknown>
      ? T
      : T extends readonly unknown[]
        ? T
        : T extends object
          ? { [K in keyof T]: UnwrapNestedRefs<T[K]> }
          : T

export function reactive<T extends object>(obj: T): UnwrapNestedRefs<T> {
  if ((obj as Record<symbol, boolean>)[V_SKIP]) return obj as UnwrapNestedRefs<T>
  // Already reactive: Vue returns the proxy itself.
  if (rawMap.has(obj)) return obj as UnwrapNestedRefs<T>

  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length) return ctx.hooks[idx] as UnwrapNestedRefs<T>

    const base = isCollection(obj) ? obj : createStore(obj)
    const wrapped = makeVueReactive(base, obj, ctx.scheduleRerender, new WeakMap())
    ctx.hooks[idx] = wrapped
    return wrapped as UnwrapNestedRefs<T>
  }

  // Outside component — one proxy per raw object.
  const cached = reactiveCache.get(obj)
  if (cached) return cached as UnwrapNestedRefs<T>
  const base = isCollection(obj) ? obj : createStore(obj)
  const proxy = makeVueReactive(base, obj, null, new WeakMap())
  reactiveCache.set(obj, proxy)
  return proxy as UnwrapNestedRefs<T>
}

/**
 * Creates a shallow reactive proxy — same as `reactive()` in Pyreon.
 */
export function shallowReactive<T extends object>(obj: T): T {
  return reactive(obj) as unknown as T
}

/**
 * Returns a readonly proxy that throws on mutation attempts.
 *
 * Inside a component: hook-indexed.
 */
export function readonly<T extends object>(obj: T): Readonly<T> {
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length) return ctx.hooks[idx] as Readonly<T>

    const proxy = _createReadonlyProxy(obj)
    ctx.hooks[idx] = proxy
    return proxy
  }

  return _createReadonlyProxy(obj)
}

/**
 * Returns a shallow readonly proxy — only top-level properties throw on set.
 * Nested objects are NOT wrapped in readonly (unlike `readonly()`).
 */
export function shallowReadonly<T extends object>(obj: T): Readonly<T> {
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length) return ctx.hooks[idx] as Readonly<T>

    const proxy = _createShallowReadonlyProxy(obj)
    ctx.hooks[idx] = proxy
    return proxy
  }

  return _createShallowReadonlyProxy(obj)
}

/**
 * The write traps every readonly proxy (deep or shallow) shares.
 *
 * A readonly proxy must reject EVERY operation that would change the target,
 * not just `[[Set]]` and `[[Delete]]`: a Proxy forwards each internal method
 * it does not trap straight to the target, so `Object.defineProperty(ro, k, d)`
 * (also the path `Object.assign`-free libraries, `Object.freeze` and decorators
 * take), `Object.setPrototypeOf(ro, p)` and `Object.preventExtensions(ro)`
 * mutated the "readonly" source. Vue 3's own readonly handler traps only
 * `set`/`deleteProperty` too, so there is no upstream behaviour to mirror for
 * these three; this compat layer already THROWS on a readonly write (see the
 * module header), and every write path now does the same.
 */
const readonlyWriteError = (what: string): Error =>
  new Error(`[Pyreon] Cannot ${what} a readonly object. Mutate the source passed to readonly() instead.`)

const readonlyWriteTraps: Pick<
  ProxyHandler<object>,
  'set' | 'deleteProperty' | 'defineProperty' | 'setPrototypeOf' | 'preventExtensions'
> = {
  set(_target, key) {
    // Internal symbols used for identification are allowed
    if (key === V_IS_READONLY || key === V_RAW) return true
    throw readonlyWriteError(`set property "${String(key)}" on`)
  },
  deleteProperty(_target, key) {
    throw readonlyWriteError(`delete property "${String(key)}" from`)
  },
  defineProperty(_target, key) {
    throw readonlyWriteError(`define property "${String(key)}" on`)
  },
  setPrototypeOf() {
    throw readonlyWriteError('set the prototype of')
  },
  preventExtensions() {
    // Also the path Object.freeze / Object.seal take.
    throw readonlyWriteError('prevent extensions on')
  },
}

function _createShallowReadonlyProxy<T extends object>(obj: T): Readonly<T> {
  const proxy = new Proxy(obj, {
    get(target, key) {
      if (key === V_IS_READONLY) return true
      if (key === V_RAW) return target
      return Reflect.get(target, key)
      // NO recursive wrapping — shallow
    },
    ...readonlyWriteTraps,
  })
  return proxy as Readonly<T>
}

function _wrapReadonlyValue(value: unknown): unknown {
  // Recursively wrap nested objects in readonly
  if (value !== null && typeof value === 'object' && !isRef(value)) {
    return _createReadonlyProxy(value as object)
  }
  return value
}

function _createReadonlyProxy<T extends object>(obj: T): Readonly<T> {
  const proxy = new Proxy(obj, {
    get(target, key) {
      if (key === V_IS_READONLY) return true
      if (key === V_RAW) return target
      return _wrapReadonlyValue(Reflect.get(target, key))
    },
    // A descriptor read is the second way to reach a nested object:
    // `Object.getOwnPropertyDescriptor(ro, 'nested').value` handed out the RAW
    // nested source, writable through ordinary assignment. Wrap the value as
    // `get` does. The Proxy invariant only pins `value` for a property that is
    // both non-configurable and non-writable, so that one case (whose nested
    // object is still reachable read-only through `get`) is returned as is.
    getOwnPropertyDescriptor(target, key) {
      const desc = Reflect.getOwnPropertyDescriptor(target, key)
      if (desc && 'value' in desc && (desc.configurable || desc.writable)) {
        desc.value = _wrapReadonlyValue(desc.value)
      }
      return desc
    },
    ...readonlyWriteTraps,
  })
  return proxy as Readonly<T>
}

/**
 * Returns the raw (unwrapped) object behind a reactive or readonly proxy.
 */
export function toRaw<T extends object>(proxy: T): T {
  // Check readonly first
  const readonlyRaw = (proxy as Record<symbol, unknown>)[V_RAW]
  if (readonlyRaw) return readonlyRaw as T
  // Check reactive
  const raw = rawMap.get(proxy as object)
  return (raw as T) ?? proxy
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
  /** Track every nested property of what the source returns (Vue's `deep`). A `reactive()` source is always deep. */
  deep?: boolean
  /** `'sync'` calls back on every change; `'pre'` (default) and `'post'` batch the changes of one tick into one call, as in Vue. */
  flush?: 'pre' | 'post' | 'sync'
}

type WatchSource<T> = Ref<T> | (() => T)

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
  // Array of sources — multi-watch. A `reactive([])` is ONE deep source.
  if (Array.isArray(source) && !isReactive(source)) {
    return _watchArray(
      source as WatchSource<unknown>[],
      cb as (newValue: unknown, oldValue: unknown) => void,
      options,
    )
  }
  return _watchSingle(source as WatchSource<T>, cb, options)
}

/**
 * Read every nested property of `value` inside the current tracking frame, so a
 * watcher subscribes to all of it (Vue's `traverse`). Returns `value`.
 */
function _traverse<T>(value: T, seen: Set<unknown> = new Set()): T {
  if (value === null || typeof value !== 'object' || seen.has(value)) return value
  seen.add(value)
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) _traverse(value[i], seen)
  } else if (value instanceof Map || value instanceof Set) {
    value.forEach((v: unknown) => {
      _traverse(v, seen)
    })
  } else {
    for (const key of Object.keys(value)) _traverse((value as Record<string, unknown>)[key], seen)
  }
  return value
}

/**
 * The tracked getter for one watch source, with Vue's rules:
 * - a ref reads `.value`; a function is called;
 * - a `reactive()` object is watched DEEPLY (Vue's default for that source),
 *   so `watch(state, cb)` fires on any nested mutation;
 * - `deep: true` traverses whatever the ref/getter returns.
 * A `reactive()` source used to be called as a function — the watcher threw
 * "getter is not a function" inside its effect and never fired.
 */
function _watchGetter(source: unknown, deep: boolean): () => unknown {
  if (isRef(source)) {
    const r = source as Ref
    return deep ? () => _traverse(r.value) : () => r.value
  }
  if (typeof source === 'function') {
    const fn = source as () => unknown
    return deep ? () => _traverse(fn()) : fn
  }
  if (isReactive(source)) return () => _traverse(source)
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
  fire: (n: unknown, o: unknown) => void,
): ((n: unknown, o: unknown) => void) & { cancel: () => void } {
  // Untracked, as Vue tracks only the source: the sync callback runs inside
  // the watcher's effect, so a value it reads would otherwise re-run it.
  if (flush === 'sync') {
    return Object.assign((n: unknown, o: unknown) => runUntracked(() => fire(n, o)), {
      cancel: () => {},
    })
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
      if (!active || !_watchValueChanged(latest, first)) return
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

/** Vue's `hasChanged`, element-wise for multi-source arrays; an object always counts (it may have mutated in place). */
function _watchValueChanged(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b) && !isReactive(a)) {
    return a.length !== b.length || a.some((v, i) => _watchValueChanged(v, b[i]))
  }
  return !Object.is(a, b) || (a !== null && typeof a === 'object')
}

function _watchArray(
  sources: WatchSource<unknown>[],
  cb: (newValues: unknown, oldValues: unknown, onCleanup: (fn: () => void) => void) => void,
  options?: WatchOptions,
): () => void {
  const getters = sources.map((s) => _watchGetter(s, options?.deep === true))

  let cleanupFn: (() => void) | undefined
  const onCleanup = (fn: () => void) => {
    cleanupFn = fn
  }

  const runCleanup = () => {
    if (cleanupFn) {
      cleanupFn()
      cleanupFn = undefined
    }
  }

  const dispatch = _watchDispatch(options?.flush, (n: unknown, o: unknown) => {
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
    const e = effect(() => {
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
  const e = effect(() => {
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
  let cleanupFn: (() => void) | undefined
  const onCleanup = (fn: () => void) => {
    cleanupFn = fn
  }

  const runCleanup = () => {
    if (cleanupFn) {
      cleanupFn()
      cleanupFn = undefined
    }
  }

  const dispatch = _watchDispatch(options?.flush, (n: unknown, o: unknown) => {
    runCleanup()
    ;(cb as (n: unknown, o: unknown, c: (fn: () => void) => void) => void)(n, o, onCleanup)
  })

  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length) return ctx.hooks[idx] as () => void

    const getter = _watchGetter(source, options?.deep === true) as () => T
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
    const e = effect(() => {
      if (running) return
      running = true
      try {
        const newValue = getter()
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
    ctx.hooks[idx] = stop
    ctx.unmountCallbacks.push(stop)
    return stop
  }

  // Outside component
  const getter = _watchGetter(source, options?.deep === true) as () => T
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
  const e = effect(() => {
    if (running) return
    running = true
    try {
      const newValue = getter()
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
 */
export function watchEffect(
  fn: (onCleanup: (fn: () => void) => void) => void,
): () => void {
  const ctx = getCurrentCtx()

  let cleanupFn: (() => void) | undefined
  const onCleanup = (cleanup: () => void) => {
    cleanupFn = cleanup
  }

  const runEffect = () => {
    if (cleanupFn) {
      cleanupFn()
      cleanupFn = undefined
    }
    fn(onCleanup)
  }

  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length) return ctx.hooks[idx] as () => void

    let running = false
    const e = effect(() => {
      if (running) return
      running = true
      try {
        runEffect()
      } finally {
        running = false
      }
    })
    const stop = () => {
      if (cleanupFn) cleanupFn()
      e.dispose()
    }
    ctx.hooks[idx] = stop
    ctx.unmountCallbacks.push(stop)
    return stop
  }

  let running = false
  const e = effect(() => {
    if (running) return
    running = true
    try {
      runEffect()
    } finally {
      running = false
    }
  })
  const stop = () => {
    if (cleanupFn) cleanupFn()
    e.dispose()
  }
  // Register with current effect scope if one is active
  if (_currentEffectScope) {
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
  const ctx = getCurrentCtx()
  if (!ctx) {
    // Fallback: use Pyreon's lifecycle directly (e.g., inside defineComponent without jsx-runtime)
    onMount(() => {
      fn()
    })
    return
  }
  const idx = getHookIndex()
  if (idx < ctx.hooks.length) return // Already registered
  ctx.hooks[idx] = true
  // Schedule to run after render via microtask
  ctx.pendingEffects.push({
    fn: () => {
      fn()
      return undefined
    },
    deps: [],
    cleanup: undefined,
  })
}

/**
 * Registers a callback to run when the component is unmounted.
 * Hook-indexed: only registered on first render.
 */
export function onUnmounted(fn: () => void): void {
  const ctx = getCurrentCtx()
  if (!ctx) {
    onUnmount(fn)
    return
  }
  const idx = getHookIndex()
  if (idx < ctx.hooks.length) return // Already registered
  ctx.hooks[idx] = true
  ctx.unmountCallbacks.push(fn)
}

/**
 * Registers a callback to run after a reactive update (not on initial mount).
 * Hook-indexed: registered once, fires on each re-render.
 */
export function onUpdated(fn: () => void): void {
  const ctx = getCurrentCtx()
  if (!ctx) {
    onUpdate(fn)
    return
  }
  const idx = getHookIndex()
  if (idx >= ctx.hooks.length) {
    // First render — just mark as registered, don't fire
    ctx.hooks[idx] = true
    return
  }
  // Re-render — schedule the callback
  ctx.pendingEffects.push({
    fn: () => {
      fn()
      return undefined
    },
    deps: undefined,
    cleanup: undefined,
  })
}

/**
 * Registers a callback to run before mount.
 * In Pyreon there is no pre-mount phase — maps to `onMounted()`.
 */
export function onBeforeMount(fn: () => void): void {
  onMounted(fn)
}

/**
 * Registers a callback to run before unmount.
 * In Pyreon there is no pre-unmount phase — maps to `onUnmounted()`.
 */
export function onBeforeUnmount(fn: () => void): void {
  onUnmounted(fn)
}

// ─── nextTick ─────────────────────────────────────────────────────────────────

/**
 * Returns a Promise that resolves after all pending reactive updates have flushed.
 */
export function nextTick(): Promise<void> {
  return pyreonNextTick()
}

// ─── Provide / Inject ─────────────────────────────────────────────────────────

// Registry of string/symbol keys to Pyreon context objects (created lazily)
const _contextRegistry = new Map<string | symbol, ReturnType<typeof createContext>>()

function getOrCreateContext<T>(key: string | symbol, defaultValue?: T) {
  if (!_contextRegistry.has(key)) {
    _contextRegistry.set(key, createContext<T>(defaultValue as T))
  }
  return _contextRegistry.get(key) as ReturnType<typeof createContext<T>>
}

/**
 * Provides a value to all descendant components.
 *
 * Inside a component: hook-indexed, pushed once. Popped on unmount.
 */
export function provide<T>(key: string | symbol, value: T): void {
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length) return // Already provided
    ctx.hooks[idx] = true
    const vueCtx = getOrCreateContext<T>(key)
    // Identity-based push/pop pair — capture the frame reference at push
    // time, remove it by identity (not position) on unmount. Position-based
    // `popContext()` here would pop the WRONG frame whenever sibling
    // components unmount out-of-order (renderer-driven `<For>` removal,
    // `<Show>` flipping a non-last sibling, route nav unmounting an outer
    // of nested provider chains). Same root cause + same fix shape as
    // `@pyreon/core` #725's `provide()` and #729's `_errorBoundaryStack`.
    const frame = new Map([[vueCtx.id, value]])
    pushContext(frame)
    ctx.unmountCallbacks.push(() => removeContextFrame(frame))
    return
  }
  // Outside component — use Pyreon's provide directly
  const vueCtx = getOrCreateContext<T>(key)
  pushContext(new Map([[vueCtx.id, value]]))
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
  const ctx = getOrCreateContext<T>(key)
  const value = useContext(ctx)
  if (value !== undefined) return value
  if (defaultValue === undefined) return undefined
  if (treatDefaultAsFactory && typeof defaultValue === 'function') {
    return (defaultValue as () => T)()
  }
  return defaultValue as T
}

// ─── defineComponent ──────────────────────────────────────────────────────────

interface ComponentOptions<P extends Props = Props> {
  /** The setup function — called once during component initialization. */
  setup: (props: P, ctx?: SetupContext) => (() => VNodeChild) | VNodeChild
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

/**
 * Defines a component using Vue 3 Composition API style.
 * Only supports the `setup()` function — Options API is not supported.
 */
export function defineComponent<P extends Props = Props>(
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
    const result = options.setup(props, setupCtx)
    if (typeof result === 'function') {
      return (result as () => VNodeChild)()
    }
    return result
  }
  if (options.name) {
    Object.defineProperty(comp, 'name', { value: options.name })
  }
  return comp as ComponentFn<P>
}

// ─── defineAsyncComponent ───────────────────────────────────────────────────

/** What an async loader may resolve to — an ES module or the component itself, as in Vue. */
export type AsyncComponentLoader<P extends Props = Props> = () => Promise<
  ComponentFn<P> | { default: ComponentFn<P> }
>

/** Vue 3's `defineAsyncComponent` options object. */
export interface AsyncComponentOptions<P extends Props = Props> {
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
export type AsyncComponent<P extends Props = Props> = ComponentFn<P> & {
  __loading: () => boolean
  __load: () => Promise<void>
  __pending: () => boolean
  __view: () => () => VNode | true | null
}

const toError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)))

/** Mounted where a failed async component stood: its setup throws, so the error reaches the nearest `<ErrorBoundary>` exactly like any component that throws while mounting. */
const AsyncComponentError = nativeCompat((props: { error: Error }): VNodeChild => {
  throw props.error
})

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
export function defineAsyncComponent<P extends Props = Props>(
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
    const thisRequest: Promise<ComponentFn> = (pendingRequest = loader()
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
      throw early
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

    return () => {
      // Not suspensible: the component itself shows how its load goes.
      if (!suspensible && !isServer) return null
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
  const provisions: Array<{ key: string | symbol; value: unknown }> = []

  const app: App = {
    mount(el: string | Element): () => void {
      const container = typeof el === 'string' ? document.querySelector(el) : el
      if (!container) {
        throw new Error(`[Pyreon] Cannot find mount target: ${el}`)
      }
      // Push app-level provisions before mounting AND track each pushed
      // frame so the returned unmount callback can remove them by IDENTITY.
      // Pre-fix the pushes were unmatched — every `createApp(...).provide(k,v).mount(el)`
      // call leaked one Map reference per provision onto the global context
      // stack permanently. Mount/unmount cycles compound this.
      const pushedFrames: Map<symbol, unknown>[] = []
      for (const { key, value } of provisions) {
        const ctx = getOrCreateContext(key)
        const frame = new Map([[ctx.id, value]])
        pushContext(frame)
        pushedFrames.push(frame)
      }
      // The root goes through the compat wrapper like every JSX-rendered
      // component: built with core's `h()` it never re-rendered when its
      // state changed (the wrapper is what re-runs a Vue-style component).
      const vnode = pyreonH(toCompatComponent(component), props ?? null)
      const unmount = pyreonMount(vnode, container)
      return () => {
        unmount()
        // Remove app-level provisions by identity (reverse order to match
        // LIFO push order if the same frame ref appears multiple times,
        // though that's structurally impossible here — each frame is a
        // fresh Map). Identity-based so other mounts pushing in between
        // can't accidentally remove our frames or have theirs removed.
        for (let i = pushedFrames.length - 1; i >= 0; i--) {
          const frame = pushedFrames[i]
          if (frame) removeContextFrame(frame)
        }
      }
    },
    use(plugin: { install: (app: App) => void }): App {
      plugin.install(app)
      return app
    },
    provide<T>(key: string | symbol, value: T): App {
      provisions.push({ key, value })
      return app
    },
  }

  return app
}

// ─── isReactive / isReadonly / isProxy / markRaw ─────────────────────────────

/**
 * Returns `true` if the value was created by `reactive()`.
 */
export function isReactive(value: unknown): boolean {
  return value !== null && typeof value === 'object' && rawMap.has(value as object)
}

/**
 * Returns `true` if the value was created by `readonly()`.
 */
export function isReadonly(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    (value as Record<symbol, unknown>)[V_IS_READONLY] === true
  )
}

/**
 * Returns `true` if the value is either reactive or readonly.
 */
export function isProxy(value: unknown): boolean {
  return isReactive(value) || isReadonly(value)
}

/**
 * Marks an object so that `reactive()` will return it as-is (not wrapped).
 *
 * KNOWN LIMITATION (vs Vue 3): only honored at the TOP level —
 * `reactive(markRaw(x))` returns `x` raw, but a markRaw'd object NESTED inside
 * a reactive tree (`reactive({ x: markRaw(y) })`) is still deep-proxied, because
 * the underlying `@pyreon/reactivity` `createStore()` recurses without knowledge
 * of vue-compat's `V_SKIP` marker. Honoring nested `markRaw` would require a
 * skip-predicate option on `createStore` (a reactivity-core change); deferred as
 * low-impact. Workaround: keep markRaw'd values at the top level, or read them
 * through `toRaw()`.
 */
export function markRaw<T extends object>(obj: T): T {
  ;(obj as Record<symbol, boolean>)[V_SKIP] = true
  return obj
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
 * Registers an error capture handler.
 * No direct equivalent in Pyreon — stored but not actively used.
 */
export function onErrorCaptured(fn: (err: Error) => boolean | void): void {
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length) return
    ctx.hooks[idx] = fn
  }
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
  const target =
    typeof props.to === 'string' ? document.querySelector(props.to) : props.to
  if (!target) return props.children ?? null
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
 *    (a reactive accessor), `keyFn` (stable key extractor), and `render`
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
 *       keyFn={(it) => it.id}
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
  keyFn: (item: T, index: number) => string | number
  render: (item: T, index: number) => ReturnType<typeof pyreonH>
  onBeforeEnter?: (el: HTMLElement) => void
  onAfterEnter?: (el: HTMLElement) => void
  onBeforeLeave?: (el: HTMLElement) => void
  onAfterLeave?: (el: HTMLElement) => void
}): VNodeChild {
  return PyreonTransitionGroup<T>({
    items: props.items,
    keyFn: props.keyFn,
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
 * In Pyreon, same as `watchEffect()`.
 */
export function watchPostEffect(
  fn: (onCleanup: (fn: () => void) => void) => void,
): () => void {
  return watchEffect(fn)
}

/**
 * Runs a watchEffect that flushes synchronously.
 * In Pyreon, same as `watchEffect()`.
 */
export function watchSyncEffect(
  fn: (onCleanup: (fn: () => void) => void) => void,
): () => void {
  return watchEffect(fn)
}

// ─── customRef ───────────────────────────────────────────────────────────────

/**
 * Creates a customized ref with explicit control over dependency tracking
 * and update triggering.
 */
export function customRef<T>(
  factory: (
    track: () => void,
    trigger: () => void,
  ) => { get: () => T; set: (v: T) => void },
): Ref<T> {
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
}

// ─── version ─────────────────────────────────────────────────────────────────

/**
 * Compatibility version string — indicates Vue 3 API compatibility.
 */
export const version = '3.5.0-pyreon'

// ─── Type exports ────────────────────────────────────────────────────────────

export type { ComponentFn as Component } from '@pyreon/core'
export type { PropConstructor, PropOptions, PropsOption, PropTypeOption } from './prop-options'
export type { VNodeChild as VNode } from '@pyreon/core'

/** Vue-compatible PropType — a callable that returns T. */
export type PropType<T> = { (): T }

/** Extract prop types from a component's props definition. */
export type ExtractPropTypes<T> = {
  [K in keyof T]: T[K] extends PropType<infer V> ? V : T[K]
}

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
