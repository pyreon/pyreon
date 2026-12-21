/**
 * @pyreon/solid-compat
 *
 * Fully SolidJS-compatible API powered by Pyreon's reactive engine.
 *
 * Components re-render on state change via the compat JSX runtime wrapper.
 * Signals use Pyreon's native signal system internally (enabling auto-tracking
 * for createEffect/createMemo), while the component body runs inside
 * `runUntracked` to prevent signal reads from being tracked by the reactive
 * accessor. Only the version signal triggers re-renders.
 *
 * USAGE:
 *   import { createSignal, createEffect } from "solid-js"  // aliased by vite plugin
 */

import type {
  ComponentFn,
  Context,
  LazyComponent,
  Props,
  VNode,
  VNodeChild,
  VNodeChildAccessor,
} from '@pyreon/core'
import {
  Dynamic as PyreonDynamic,
  ErrorBoundary,
  For,
  Match,
  nativeCompat,
  h as pyreonH,
  Portal as PyreonPortal,
  createContext as pyreonCreateContext,
  onMount as pyreonOnMount,
  onUnmount as pyreonOnUnmount,
  provide as pyreonProvide,
  SuspenseBoundaryContext,
  useContext as pyreonUseContext,
  Show,
  Suspense,
  Switch,
} from '@pyreon/core'
import {
  type EffectScope,
  effectScope,
  getCurrentScope,
  batch as pyreonBatch,
  computed as pyreonComputed,
  createSelector as pyreonCreateSelector,
  effect as pyreonEffect,
  onCleanup as pyreonOnCleanup,
  onScopeDispose,
  signal as pyreonSignal,
  runUntracked,
  setCurrentScope,
} from '@pyreon/reactivity'
import { _hasSubscribers } from '@pyreon/reactivity/internal'
import { hydrateRoot, mount as pyreonMount } from '@pyreon/runtime-dom'
import type { RenderContext } from './jsx-runtime'
import { getCurrentCtx, getHookIndex, toCompatComponent } from './jsx-runtime'
import { _STORE_SIGNAL_CACHE } from './store-signal-cache'

// Dev-mode counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// ─── Type exports (Solid API surface) ───────────────────────────────────────

/** Solid-compatible read accessor type */
export type Accessor<T> = () => T

/** Solid-compatible setter type */
export type Setter<T> = (v: T | ((prev: T) => T)) => T

/** Solid-compatible signal tuple type */
export type Signal<T> = [Accessor<T>, Setter<T>]

/** Solid-compatible owner type */
export type Owner = EffectScope

/** Solid-compatible component type */
export type Component<P = object> = (props: P) => VNodeChild

/** Solid-compatible parent component type (includes children) */
export type ParentComponent<P = object> = (props: P & { children?: VNodeChild }) => VNodeChild

/** Solid-compatible flow component type */
export type FlowComponent<P = object> = Component<P>

/** Solid-compatible void component type (no children) */
export type VoidComponent<P = object> = Component<P>

// ─── createSignal ────────────────────────────────────────────────────────────

export type SignalGetter<T> = () => T
export type SignalSetter<T> = (v: T | ((prev: T) => T)) => T

export interface CreateSignalOptions<T> {
  equals?: false | ((prev: T, next: T) => boolean)
}

/** Hook entry for createSignal — stores signal + stable getter/setter references */
interface SignalHookEntry<T> {
  signal: ReturnType<typeof pyreonSignal<T>>
  getter: SignalGetter<T>
  setter: SignalSetter<T>
}

/**
 * When `equals: false`, Pyreon's internal `Object.is` dedup must be bypassed.
 * We wrap values in a `{ v: T }` box so every `.set()` creates a new reference
 * that passes the internal `Object.is` check. The getter unwraps transparently.
 */
interface Boxed<T> {
  v: T
}

export function createSignal<T>(
  initialValue: T,
  options?: CreateSignalOptions<T>,
): [SignalGetter<T>, SignalSetter<T>] {
  const neverEqual = options?.equals === false
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx >= ctx.hooks.length) {
      const { scheduleRerender } = ctx

      let getter: SignalGetter<T>
      let setter: SignalSetter<T>

      if (neverEqual) {
        // Boxed mode — bypass Pyreon's Object.is dedup
        const s = pyreonSignal<Boxed<T>>({ v: initialValue })
        getter = () => s().v
        setter = (v) => {
          const prev = s.peek().v
          const next = typeof v === 'function' ? (v as (prev: T) => T)(prev) : v
          s.set({ v: next }) // new object always passes Object.is
          scheduleRerender()
          return next
        }
      } else {
        const s = pyreonSignal<T>(initialValue)
        getter = () => s()
        setter = (v) => {
          const prev = s.peek()
          const next = typeof v === 'function' ? (v as (prev: T) => T)(prev) : v
          if (shouldSkipUpdate(prev, next, options)) return next
          s.set(next)
          scheduleRerender()
          return next
        }
      }

      ctx.hooks[idx] = { signal: null, getter, setter } as unknown as SignalHookEntry<T>
    }
    const entry = ctx.hooks[idx] as SignalHookEntry<T>
    return [entry.getter, entry.setter]
  }

  // Outside component — plain Pyreon signal
  if (neverEqual) {
    const s = pyreonSignal<Boxed<T>>({ v: initialValue })
    const getter: SignalGetter<T> = () => s().v
    const setter: SignalSetter<T> = (v) => {
      const prev = s.peek().v
      const next = typeof v === 'function' ? (v as (prev: T) => T)(prev) : v
      s.set({ v: next })
      return next
    }
    return [getter, setter]
  }

  const s = pyreonSignal<T>(initialValue)
  const getter: SignalGetter<T> = () => s()
  const setter: SignalSetter<T> = (v) => {
    const prev = s.peek()
    const next = typeof v === 'function' ? (v as (prev: T) => T)(prev) : v
    if (shouldSkipUpdate(prev, next, options)) return next
    s.set(next)
    return next
  }
  return [getter, setter]
}

/** Solid default: skip update when prev === next. Custom `equals` fn for user-defined comparison. */
function shouldSkipUpdate<T>(prev: T, next: T, options?: CreateSignalOptions<T>): boolean {
  if (typeof options?.equals === 'function') return options.equals(prev, next)
  return prev === next
}

// ─── createEffect ────────────────────────────────────────────────────────────

/**
 * Solid-compatible `createEffect` — creates a reactive side effect.
 *
 * Supports the `(prev) => next` signature with an optional initial value,
 * matching Solid's `createEffect<T>(fn: (prev: T) => T, initialValue: T)`.
 *
 * In component context: hook-indexed, only created on first render. The effect
 * uses Pyreon's native tracking so signal reads are automatically tracked.
 * A re-entrance guard prevents infinite loops from signal writes inside
 * the effect.
 */
/**
 * > 0 while a `createEffect` body runs. Solid's `onCleanup` registers on the
 * CURRENT owner, which inside an effect is that effect: the cleanup runs before
 * each re-run and on disposal, not at component unmount.
 */
let _effectDepth = 0

export function createEffect<T>(fn: ((prev?: T) => T) | (() => void), initialValue?: T): void {
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length) return // Already registered on first render

    let prevValue: T | undefined = initialValue
    let running = false
    const e = pyreonEffect(() => {
      if (running) return
      running = true
      _effectDepth++
      try {
        const result = (fn as (prev?: T) => T)(prevValue)
        if (result !== undefined) prevValue = result
      } finally {
        _effectDepth--
        running = false
      }
    })
    const stop = () => e.dispose()
    ctx.hooks[idx] = stop
    ctx.unmountCallbacks.push(stop)
    return
  }

  // Outside component
  let prevValue: T | undefined = initialValue
  pyreonEffect(() => {
    _effectDepth++
    try {
      const result = (fn as (prev?: T) => T)(prevValue)
      if (result !== undefined) prevValue = result
    } finally {
      _effectDepth--
    }
  })
}

// ─── createRenderEffect ──────────────────────────────────────────────────────

/**
 * Solid-compatible `createRenderEffect` — same as createEffect.
 * In Solid, this runs during the render phase; here it runs as a Pyreon effect.
 */
export function createRenderEffect(fn: () => void): void {
  createEffect(fn)
}

// ─── createComputed (legacy Solid API) ───────────────────────────────────────

export { createEffect as createComputed }

// ─── createMemo ──────────────────────────────────────────────────────────────

/**
 * Solid-compatible `createMemo` — derives a value from reactive sources.
 *
 * Supports the `(prev) => next` signature with an optional initial value,
 * matching Solid's `createMemo<T>(fn: (prev: T) => T, initialValue: T)`.
 *
 * In component context: hook-indexed, only created on first render.
 * Uses Pyreon's native computed for auto-tracking.
 */
export function createMemo<T>(fn: ((prev?: T) => T) | (() => T), initialValue?: T): () => T {
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx >= ctx.hooks.length) {
      let prevValue: T | undefined = initialValue
      const c = pyreonComputed(() => {
        const result = (fn as (prev?: T) => T)(prevValue)
        prevValue = result
        return result
      })
      // Eager, as in Solid: computed now and on every change, not on first
      // read — `fn` sees each intermediate `prev`, and side effects in it run
      // when the dependency changes.
      const keepHot = pyreonEffect(() => {
        c()
      })
      ctx.unmountCallbacks.push(() => keepHot.dispose())
      ctx.hooks[idx] = c
    }
    const c = ctx.hooks[idx] as ReturnType<typeof pyreonComputed<T>>
    return () => c()
  }

  // Outside component
  let prevValue: T | undefined = initialValue
  const c = pyreonComputed(() => {
    const result = (fn as (prev?: T) => T)(prevValue)
    prevValue = result
    return result
  })
  // Eager (see above). The effect belongs to the current scope (`createRoot`),
  // which disposes it.
  pyreonEffect(() => {
    c()
  })
  return () => c()
}

// ─── createRoot ──────────────────────────────────────────────────────────────

export function createRoot<T>(fn: (dispose: () => void) => T): T {
  const scope = effectScope()
  const prev = getCurrentScope()
  setCurrentScope(scope)
  try {
    return fn(() => scope.stop())
  } finally {
    setCurrentScope(prev)
  }
}

// ─── on ──────────────────────────────────────────────────────────────────────

type AccessorArray = readonly (() => unknown)[]
type OnEffectFunction<D, V> = (input: D, prevInput: D | undefined, prev: V | undefined) => V

export function on<S extends (() => unknown) | AccessorArray, V>(
  deps: S,
  fn: OnEffectFunction<
    S extends () => infer R ? R : S extends readonly (() => infer R)[] ? R[] : never,
    V
  >,
  options?: { defer?: boolean },
): () => V | undefined {
  type D = S extends () => infer R ? R : S extends readonly (() => infer R)[] ? R[] : never

  let prevInput: D | undefined
  let prevValue: V | undefined
  let initialized = false

  return () => {
    // Read dependencies to register tracking
    const input: D = (
      Array.isArray(deps) ? (deps as (() => unknown)[]).map((d) => d()) : (deps as () => unknown)()
    ) as D

    if (!initialized) {
      initialized = true
      if (options?.defer) {
        // When defer=true, skip the first execution — just capture deps
        prevInput = input
        return prevValue
      }
      prevValue = fn(input, undefined, undefined)
      prevInput = input
      return prevValue
    }

    const result = runUntracked(() => fn(input, prevInput, prevValue))
    prevInput = input
    prevValue = result
    return result
  }
}

// ─── batch ───────────────────────────────────────────────────────────────────

export { pyreonBatch as batch }

// ─── untrack ─────────────────────────────────────────────────────────────────

export { runUntracked as untrack }

// ─── onMount / onCleanup ─────────────────────────────────────────────────────

/**
 * Solid-compatible `onMount` — runs once after the component's first render.
 */
type CleanupFn = () => void
export function onMount(fn: () => CleanupFn | void | undefined): void {
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx >= ctx.hooks.length) {
      ctx.hooks[idx] = true
      ctx.pendingEffects.push({
        fn: () => {
          fn()
          return undefined
        },
        deps: undefined,
        cleanup: undefined,
      })
    }
    return
  }

  // Outside component
  pyreonOnMount(fn)
}

/**
 * Register a component-level cleanup for THIS render. The compat wrapper re-runs
 * a component body on every re-render, so the slot keeps the latest render's
 * callback, which sees what that render created (an interval, a subscription):
 *
 *  - after a parent re-render that kept this instance, the wrapper reset
 *    `ctx.unmountCallbacks` (it already ran the old callbacks), so the current
 *    one is added and runs on the next rebuild or on removal (#5256);
 *  - on the component's own re-render it replaces the previous render's
 *    callback in place. The replaced one is not run: it often releases
 *    something the component keeps across renders, and Solid itself would not
 *    run it (a Solid body runs once).
 *
 * Without this the slot kept the FIRST render's callback: it ran on every
 * rebuild for resources it did not create, and later renders' callbacks
 * never ran.
 */
function registerRenderCleanup(ctx: RenderContext, idx: number, fn: () => void): void {
  const list = ctx.unmountCallbacks
  const prev = ctx.hooks[idx]
  ctx.hooks[idx] = fn
  const at = typeof prev === 'function' ? list.indexOf(prev as () => void) : -1
  if (at === -1) list.push(fn)
  else list[at] = fn
}

/**
 * Solid-compatible `onCleanup` — registers `fn` on the current owner, as Solid
 * does: inside a `createEffect` it runs before the effect re-runs and when it
 * is disposed; in a component it runs on unmount; inside `createRoot` it runs
 * when the root is disposed. (It used to always mean "component unmount", so an
 * effect's cleanup never ran between runs, and a root's never ran at all.)
 */
export function onCleanup(fn: () => void): void {
  if (_effectDepth > 0) {
    pyreonOnCleanup(fn)
    return
  }
  const ctx = getCurrentCtx()
  if (ctx) {
    registerRenderCleanup(ctx, getHookIndex(), fn)
    return
  }

  // Outside a compat component: a `createRoot` (or any active scope) owns it.
  if (getCurrentScope()) {
    onScopeDispose(fn)
    return
  }
  pyreonOnUnmount(fn)
}

// ─── createSelector ──────────────────────────────────────────────────────────

export function createSelector<T>(source: () => T): (key: T) => boolean {
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx >= ctx.hooks.length) {
      ctx.hooks[idx] = pyreonCreateSelector(source)
    }
    return ctx.hooks[idx] as (key: T) => boolean
  }

  return pyreonCreateSelector(source)
}

// ─── mergeProps ──────────────────────────────────────────────────────────────

type UnionToIntersection<U> = (U extends unknown ? (k: U) => void : never) extends (
  k: infer I,
) => void
  ? I
  : never

type MergeProps<T extends object[]> = UnionToIntersection<T[number]>

export function mergeProps<T extends object[]>(...sources: [...T]): MergeProps<T> {
  const target = {} as Record<PropertyKey, unknown>
  for (const source of sources) {
    const descriptors = Object.getOwnPropertyDescriptors(source)
    for (const key of Reflect.ownKeys(descriptors)) {
      const desc = descriptors[key as string]
      if (!desc) continue
      // Preserve getters for reactivity
      if (desc.get) {
        Object.defineProperty(target, key, {
          get: desc.get,
          enumerable: true,
          configurable: true,
        })
      } else {
        Object.defineProperty(target, key, {
          value: desc.value,
          writable: true,
          enumerable: true,
          configurable: true,
        })
      }
    }
  }
  return target as MergeProps<T>
}

// ─── splitProps ──────────────────────────────────────────────────────────────

export function splitProps<T extends Record<string, unknown>, K extends (keyof T)[]>(
  props: T,
  ...keys: K
): [Pick<T, K[number]>, Omit<T, K[number]>] {
  const picked = {} as Pick<T, K[number]>
  const rest = {} as Record<string, unknown>
  const keySet = new Set<string>(keys.flat() as string[])

  const descriptors = Object.getOwnPropertyDescriptors(props)
  for (const key of Reflect.ownKeys(descriptors)) {
    const desc = descriptors[key as string]
    if (!desc) continue
    const target = typeof key === 'string' && keySet.has(key) ? picked : rest
    if (desc.get) {
      Object.defineProperty(target, key, {
        get: desc.get,
        enumerable: true,
        configurable: true,
      })
    } else {
      Object.defineProperty(target, key, {
        value: desc.value,
        writable: true,
        enumerable: true,
        configurable: true,
      })
    }
  }

  return [picked, rest as Omit<T, K[number]>]
}

// ─── children ────────────────────────────────────────────────────────────────

export function children(fn: () => VNodeChild): () => VNodeChild {
  const memo = createMemo(() => {
    const result = fn()
    // Resolve function children (reactive getters)
    if (typeof result === 'function') return (result as () => VNodeChild)()
    return result
  })
  return memo
}

// ─── lazy ────────────────────────────────────────────────────────────────────

/**
 * Solid-compatible `lazy()`. Loading starts on first use (first render, first
 * `<Suspense>` check, or `preload()`), not at definition — Solid's semantics.
 *
 * Implements the same lazy protocol as `@pyreon/core`'s `lazy()`:
 * `__loading()` drives `<Suspense>`'s fallback, and `__load()` resolves once the
 * chunk has settled (loaded or failed — it never rejects), which the SSR
 * renderers await so a still-loading chunk renders its content instead of
 * nothing. The lazy is marked `nativeCompat` so `jsx()` does not wrap it — a
 * wrapper would hide both members — and the loaded component is mounted the
 * way `jsx()` would mount it.
 */
export function lazy<P extends Props>(
  loader: () => Promise<{ default: ComponentFn<P> }>,
): LazyComponent<P> & { preload: () => Promise<{ default: ComponentFn<P> }> } {
  const loaded = pyreonSignal<ComponentFn<P> | null>(null)
  const error = pyreonSignal<Error | null>(null)
  let promise: Promise<{ default: ComponentFn<P> }> | null = null

  const load = () => {
    if (!promise) {
      promise = loader()
        .then((mod) => {
          loaded.set(toCompatComponent(mod.default))
          return mod
        })
        .catch((err) => {
          const e = err instanceof Error ? err : new Error(String(err))
          error.set(e)
          promise = null
          throw e
        })
    }
    return promise
  }

  const LazyComp = ((props: P) => {
    const err = error()
    if (err) throw err
    // Solid starts loading on first render. Without this a lazy that no
    // `<Suspense>` asked about and nobody preloaded never loaded at all.
    if (loaded.peek() === null) {
      const settled = load().then(noopSettle, noopSettle)
      // Below a `<Suspense>` (at any depth): the boundary shows its fallback
      // until this chunk lands, as Solid's resource-driven Suspense does.
      pyreonUseContext(SuspenseBoundaryContext)?.register(settled)
    }
    // Render REACTIVELY, like core's `lazy()`: a component body runs once, so
    // reading `loaded()` here would render a lazy mounted while loading as
    // nothing forever. The accessor also gives the server output a stable
    // `<!--$-->` range, which hydration keeps standing while the chunk loads.
    return () => {
      const e = error()
      if (e) return pyreonH(LazyLoadError as ComponentFn, { error: e })
      const comp = loaded()
      return comp ? pyreonH(comp as ComponentFn, props as Props) : null
    }
  }) as LazyComponent<P> & { preload: () => Promise<{ default: ComponentFn<P> }> }

  // __loading() triggers load() on first call so loading starts when Suspense
  // first encounters the component (not at module load time, not on first render).
  LazyComp.__loading = () => {
    const isLoading = loaded() === null && error() === null
    if (isLoading) load()
    return isLoading
  }
  // Settles, never rejects: a failed load is surfaced by the next render
  // throwing, exactly like core's `lazy()`.
  LazyComp.__load = () => load().then(noopSettle, noopSettle)
  LazyComp.preload = load

  return nativeCompat(LazyComp)
}

function noopSettle(): void {}

/** Stands where a lazy whose chunk failed after mount was: its setup throws, so the nearest `<ErrorBoundary>` catches it. */
const LazyLoadError = nativeCompat((props: { error: Error }): VNodeChild => {
  throw props.error
})

// ─── createContext / useContext ───────────────────────────────────────────────

const SOLID_CTX = Symbol.for('pyreon:solid-ctx')

/**
 * Solid-compatible context with a Provider component that uses Pyreon's
 * native tree-scoped context stack for proper nesting (inner Provider
 * overrides outer for its subtree).
 */
export interface SolidContext<T> {
  readonly [SOLID_CTX_BRAND]: true
  readonly id: symbol
  readonly defaultValue: T | undefined
  Provider: (props: Record<string, unknown>) => unknown
}

const SOLID_CTX_BRAND: typeof SOLID_CTX = SOLID_CTX

/**
 * Solid-compatible `createContext` — creates a context with a `.Provider`
 * component. Uses Pyreon's native context stack for tree-scoped nesting.
 */
export function createContext<T>(defaultValue?: T): SolidContext<T> {
  const pyreonCtx = pyreonCreateContext<T>(defaultValue as T)

  // Provider is a NATIVE Pyreon component — not compat-wrapped.
  // It calls provide() once during setup to push onto the context stack.
  const Provider = (props: Record<string, unknown>) => {
    const { value, children: kids } = props as { value: T; children?: VNodeChild }
    pyreonProvide(pyreonCtx, value)
    return kids ?? null
  }
  nativeCompat(Provider)

  const ctx: SolidContext<T> = {
    [SOLID_CTX_BRAND]: true as const,
    id: pyreonCtx.id,
    defaultValue,
    Provider,
  }
  return ctx
}

/**
 * Solid-compatible `useContext` — reads the nearest provided value for a context.
 * Works with both compat contexts (from this module's `createContext`) and
 * Pyreon native contexts (from `@pyreon/core`).
 */
export function useContext<T>(context: SolidContext<T> | Context<T>): T {
  if (SOLID_CTX in context) {
    const solidCtx = context as SolidContext<T>
    // Reconstruct a Pyreon context with the same id to read from the stack
    const pyreonCtx = { id: solidCtx.id, defaultValue: solidCtx.defaultValue as T } as Context<T>
    return pyreonUseContext(pyreonCtx)
  }
  return pyreonUseContext(context as Context<T>)
}

// ─── getOwner / runWithOwner ─────────────────────────────────────────────────

export function getOwner(): EffectScope | null {
  return getCurrentScope()
}

export function runWithOwner<T>(owner: EffectScope | null, fn: () => T): T {
  const prev = getCurrentScope()
  setCurrentScope(owner)
  try {
    return fn()
  } finally {
    setCurrentScope(prev)
  }
}

// ─── createResource ─────────────────────────────────────────────────────────

/**
 * Solid-compatible resource — async data fetching with reactive source tracking.
 * Returns `[resource, { mutate, refetch }]` where `resource()` is the data accessor
 * with `.loading`, `.error`, `.latest`, and `.state` reactive properties.
 *
 * `.state` mirrors real SolidJS's `Resource.state` and is one of:
 * - `'unresolved'` — no value yet AND not loading (initial, before the first fetch)
 * - `'pending'`    — loading AND no resolved value yet (first load)
 * - `'ready'`      — has a resolved value, not loading
 * - `'refreshing'` — loading BUT a previous resolved value exists
 * - `'errored'`    — the fetch rejected
 *
 * When the resource is loading and read inside a Suspense boundary, the accessor
 * throws the fetch promise so Suspense can catch it. It also integrates with
 * Pyreon's `__loading` protocol so `<Suspense>` can detect it.
 */
export type ResourceState =
  | 'unresolved'
  | 'pending'
  | 'ready'
  | 'refreshing'
  | 'errored'

export interface Resource<T> {
  (): T | undefined
  loading: boolean
  error: Error | undefined
  latest: T | undefined
  state: ResourceState
}

export type ResourceReturn<T> = [
  Resource<T>,
  { mutate: (v: T | ((prev: T | undefined) => T)) => void; refetch: () => void },
]

export function createResource<T>(
  fetcher: (info: { value: T | undefined }) => Promise<T> | T,
  options?: { initialValue?: T },
): ResourceReturn<T>
export function createResource<T, S = true>(
  source: (() => S) | true,
  fetcher: (source: S, info: { value: T | undefined }) => Promise<T> | T,
  options?: { initialValue?: T },
): ResourceReturn<T>
export function createResource<T, S = true>(
  sourceOrFetcher:
    | (() => S)
    | true
    | ((info: { value: T | undefined }) => Promise<T> | T),
  maybeFetcherOrOptions?:
    | ((source: S, info: { value: T | undefined }) => Promise<T> | T)
    | { initialValue?: T },
  maybeOptions?: { initialValue?: T },
): ResourceReturn<T> {
  const hasSource = typeof maybeFetcherOrOptions === 'function'
  const source = hasSource ? (sourceOrFetcher as (() => S) | true) : (() => true as S)
  const fetcher = (
    hasSource ? maybeFetcherOrOptions : sourceOrFetcher
  ) as (source: S, info: { value: T | undefined }) => Promise<T> | T
  const opts = hasSource
    ? maybeOptions
    : (typeof maybeFetcherOrOptions === 'object' ? maybeFetcherOrOptions as { initialValue?: T } : undefined)
  const initialValue = opts?.initialValue

  const [data, setData] = createSignal<T | undefined>(initialValue)
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal<Error | undefined>(undefined)

  let latestValue: T | undefined = initialValue
  let fetchPromise: Promise<T> | null = null
  // Version counter — each doFetch() bumps it. The success/error
  // handlers compare their captured version against the current one;
  // when a refetch overlaps an in-flight resolution, the OLD handlers
  // become stale and their writes are discarded.
  //
  // Pre-fix `fetchPromise` was overwritten on refetch with no signal
  // to the old promise's handlers — when the OLD promise resolved
  // (e.g. SLOW response after a FAST refetch), `setData(oldVal)`
  // would clobber the newer value with stale data. Same Class F
  // stale-resolution shape as #730's charts/storage inflight-promise
  // bug. AbortSignal is the upstream solution for fetch() callers, but
  // we don't own the fetcher — version-tracking is the correct,
  // generic fix that doesn't require user cooperation.
  let fetchVersion = 0

  const doFetch = () => {
    const src = typeof source === 'function' ? (source as () => S)() : source
    if (src === false || src === null || src === undefined) return
    const myVersion = ++fetchVersion
    setLoading(true)
    setError(undefined)
    try {
      const result = fetcher(src as S, { value: latestValue })
      if (result instanceof Promise) {
        fetchPromise = result
        result.then(
          (val) => {
            // Discard stale resolution — a refetch ran while we awaited.
            if (myVersion !== fetchVersion) {
              // Leak-class F diagnostic — emit per discarded stale
              // resolution. Non-zero confirms refetch races are
              // happening (and being handled correctly). Zero on a
              // refetch-heavy load means either no races or — bug —
              // the version check was lost.
              if (process.env.NODE_ENV !== 'production')
                _countSink.__pyreon_count__?.('solid-compat.createResource.staleDiscarded')
              return
            }
            latestValue = val
            fetchPromise = null
            setData(() => val)
            setLoading(false)
          },
          (err) => {
            // Discard stale rejection — a refetch ran while we awaited.
            if (myVersion !== fetchVersion) {
              if (process.env.NODE_ENV !== 'production')
                _countSink.__pyreon_count__?.('solid-compat.createResource.staleDiscarded')
              return
            }
            fetchPromise = null
            setError(() => (err instanceof Error ? err : new Error(String(err))))
            setLoading(false)
          },
        )
      } else {
        latestValue = result
        fetchPromise = null
        setData(() => result)
        setLoading(false)
      }
    } catch (err) {
      // Discard stale sync error too — symmetry with the async path.
      if (myVersion !== fetchVersion) return
      setError(() => (err instanceof Error ? err : new Error(String(err))))
      setLoading(false)
    }
  }

  // Auto-fetch on source change
  if (hasSource && typeof source === 'function') {
    createEffect(() => {
      ;(source as () => S)() // track source
      doFetch()
    })
  } else {
    doFetch() // fetch immediately
  }

  // Build the resource accessor — throws for Suspense when loading
  const resource = (() => {
    const err = error()
    if (err) throw err // ErrorBoundary catches this
    const current = data()
    if (loading() && fetchPromise && current === undefined) throw fetchPromise // Suspense catches this
    return current
  }) as Resource<T>

  Object.defineProperty(resource, 'loading', {
    get: () => loading(),
    enumerable: true,
  })
  Object.defineProperty(resource, 'error', {
    get: () => error(),
    enumerable: true,
  })
  Object.defineProperty(resource, 'latest', {
    get: () => latestValue,
    enumerable: true,
  })
  // `.state` — derived from the loading/error/value signals (read inside the
  // getter so it is reactive). Precedence matches real SolidJS:
  //   errored > (loading ? refreshing-if-prior-value : pending) > ready > unresolved
  // A previously-resolved value is detected via `data()` (it is only set on
  // resolution/mutate and is NOT cleared when a refetch starts), so it stays
  // truthy during a refresh. An `initialValue` seeds `data()`, which correctly
  // makes the resource start `ready` (and `refreshing` on the next fetch).
  Object.defineProperty(resource, 'state', {
    get: (): ResourceState => {
      if (error() !== undefined) return 'errored'
      const hasValue = data() !== undefined
      if (loading()) return hasValue ? 'refreshing' : 'pending'
      return hasValue ? 'ready' : 'unresolved'
    },
    enumerable: true,
  })

  const mutate = (v: T | ((prev: T | undefined) => T)) => {
    if (typeof v === 'function') {
      const next = (v as (prev: T | undefined) => T)(data())
      latestValue = next
      setData(() => next)
    } else {
      latestValue = v
      setData(() => v)
    }
  }

  const refetch = () => doFetch()

  return [resource, { mutate, refetch }]
}

// ─── Deep clone (structuredClone replacement) ──────────────────────────────

/**
 * Deep clones plain objects and arrays. Functions, DOM nodes, class instances,
 * and other non-plain values are kept by reference — `structuredClone` would
 * throw on them.
 */
function deepClone<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') return obj
  if (Array.isArray(obj)) return obj.map((item) => deepClone(item)) as unknown as T
  // Don't clone DOM nodes, class instances, etc. — copy by reference
  if (obj.constructor !== Object && obj.constructor !== Array) return obj
  const result = {} as Record<string, unknown>
  for (const key of Object.keys(obj as object)) {
    result[key] = deepClone((obj as Record<string, unknown>)[key])
  }
  return result as T
}

// ─── createStore / produce ──────────────────────────────────────────────────

/**
 * Solid-compatible `createStore` — creates a deeply reactive proxy-based store.
 *
 * Returns `[store, setStore]` where:
 * - `store` is a recursive proxy that lazily creates per-path signals for fine-grained tracking
 * - `setStore` supports Solid's path-based setter API:
 *   - `setStore('key', value)` — set a top-level key
 *   - `setStore('nested', 'key', value)` — set a nested path
 *   - `setStore('key', prev => next)` — functional update at a path
 *   - `setStore('todos', 0, 'done', true)` — numeric index into arrays
 *   - `setStore('todos', t => t.done, 'text', 'x')` — filter predicate on arrays
 *   - `setStore(fn)` — mutator function (receives a draft clone)
 */
export type SetStoreFunction<_T> = {
  (...args: unknown[]): void
}

/**
 * Soft cap for per-path signal cache. Signals beyond this count get
 * subject to a subscriber-aware sweep after each updateRaw() — only
 * signals with NO active subscribers / direct-updaters are evicted, so
 * actively-tracked reads always survive (correctness preserved).
 *
 * Without the sweep, stores with dynamic key spaces (dictionaries,
 * pagination, log streams) accumulated one signal per unique read-path
 * string for the lifetime of the store — e.g. `store.items[0]` through
 * `store.items[100000]` produces 100k signal entries. With realistic
 * effect lifetimes most reads come from now-disposed effects, so the
 * sweep reclaims the bulk of the memory while leaving the hot set
 * intact.
 */
const STORE_SIGNAL_SWEEP_THRESHOLD = 256

/**
 * Brand for store updaters that return the COMPLETE next value (`produce`,
 * `reconcile`): `setStore` replaces with their result instead of merging it.
 */
const REPLACING_UPDATER: unique symbol = Symbol('pyreon.solid-compat.replacingUpdater')

function markReplacing<F extends (...args: never[]) => unknown>(fn: F): F {
  ;(fn as unknown as Record<symbol, boolean>)[REPLACING_UPDATER] = true
  return fn
}

function isReplacingUpdater(value: unknown): boolean {
  return typeof value === 'function' && (value as unknown as Record<symbol, boolean>)[REPLACING_UPDATER] === true
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export function createStore<T extends object>(
  initialValue: T,
): [T, SetStoreFunction<T>] {
  const signals = new Map<string, ReturnType<typeof pyreonSignal>>()
  let raw: T = deepClone(initialValue)

  function getByPath(obj: unknown, path: string): unknown {
    if (!path) return obj
    return path.split('.').reduce((o, k) => (o as Record<string, unknown>)?.[k], obj)
  }

  function getSignal(path: string): ReturnType<typeof pyreonSignal> {
    let sig = signals.get(path)
    if (!sig) {
      const value = getByPath(raw, path)
      sig = pyreonSignal(value)
      signals.set(path, sig)
    }
    return sig
  }

  /**
   * Subscriber-aware sweep — remove signals that no longer have any
   * active subscribers (`_s` empty) and no direct updaters (`_d`
   * empty). The next read for a swept path lazily re-creates a fresh
   * signal with the current value, so correctness is preserved for
   * any future read; only the in-memory entry is reclaimed.
   *
   * Gated on `STORE_SIGNAL_SWEEP_THRESHOLD` so the O(N) walk fires
   * at most once per write-after-threshold, NOT on every write.
   * Uses Pyreon's internal `_s` / `_d` subscriber-set fields — same
   * fields `trackSubscriber` populates and effect disposal removes
   * from. A non-empty either means at least one live effect / DOM
   * binding still depends on this signal.
   */
  function sweepUnusedSignals(): void {
    if (signals.size < STORE_SIGNAL_SWEEP_THRESHOLD) return
    for (const [path, sig] of signals) {
      // BOTH subscriber channels are two-tier — the first subscriber
      // lives in an inline slot (`_s1` tracking / `_d1` direct) and only
      // a second promotes to a Set. Reading the Sets alone reports
      // "unused" for the dominant single-subscriber shape and evicts a
      // LIVE signal, so the tier-aware check is owned by
      // `@pyreon/reactivity` rather than re-derived here.
      if (!_hasSubscribers(sig)) {
        // Leak-class C diagnostic — emit per evicted signal entry.
        // A high count after a stable workload = the store has a
        // dynamic key space (dictionaries, pagination, logs) and
        // the sweep is doing its job. Zero count past the threshold
        // = either sweep didn't fire OR every read path still has
        // a tracked subscriber (correctness preserved, no leak).
        if (process.env.NODE_ENV !== 'production')
          _countSink.__pyreon_count__?.('solid-compat.createStore.signalEvicted')
        signals.delete(path)
      }
    }
  }

  function resolveValue(basePath: string): unknown {
    return basePath ? getByPath(raw, basePath) : raw
  }

  function makeProxy(basePath: string): unknown {
    // The target is a stand-in — every read goes through `raw` via
    // `resolveValue` — but it must MATCH the value's array-ness, because a
    // Proxy's invariants are checked against the target rather than against
    // whatever the traps return.
    //
    // With a plain `{}` for an array value, two things broke and neither threw
    // where you would look. `Object.getOwnPropertyDescriptor` forwarded the
    // array's `length` descriptor, which is non-configurable, and a Proxy may
    // only report that for a property the TARGET owns — so
    // `JSON.stringify(store.someArray)` died with "trap reported
    // non-configurability for property 'length'" while `.length`, indexing and
    // `.map()` all worked. And `Array.isArray(proxy)` was false, so anything
    // that DID serialize produced `{"0":"a","1":"b"}` where an array belonged
    // — silently wrong in an SSR blob, a localStorage write or a request body.
    //
    // Matching the target fixes both, and keeps the descriptor forwarding
    // truthful: an array target owns a non-configurable `length` of its own.
    const initial = resolveValue(basePath)
    const target: object = Array.isArray(initial) ? [] : {}
    return new Proxy(target, {
      get(_target, prop) {
        if (typeof prop === 'symbol') {
          // @internal — tests inspect the per-path signal cache via
          // this symbol. Only the root proxy exposes it (basePath ===
          // ''); nested proxies still forward symbol reads to the
          // underlying value.
          if (prop === _STORE_SIGNAL_CACHE && basePath === '') return signals
          return (resolveValue(basePath) as Record<symbol, unknown>)?.[prop]
        }
        const path = basePath ? `${basePath}.${String(prop)}` : String(prop)
        const sig = getSignal(path)
        sig() // track read
        const value = getByPath(raw, path)
        if (value !== null && typeof value === 'object') {
          return makeProxy(path)
        }
        return value
      },
      has(_target, prop) {
        const current = resolveValue(basePath)
        return current !== null && typeof current === 'object' && prop in (current as object)
      },
      ownKeys(_target) {
        // Track the base path so effects re-run when keys change
        if (basePath) getSignal(basePath)()
        else getSignal('__keys__')()
        const current = resolveValue(basePath)
        return current !== null && typeof current === 'object'
          ? Reflect.ownKeys(current as object)
          : []
      },
      getOwnPropertyDescriptor(_target, prop) {
        const current = resolveValue(basePath)
        if (current !== null && typeof current === 'object') {
          const desc = Object.getOwnPropertyDescriptor(current, prop)
          // Truthful forwarding is only safe because the target matches the
          // value's array-ness (see `makeProxy`). A property the target does
          // NOT own must be reported configurable, or the Proxy invariant
          // rejects it — which is what a mismatched target caused.
          if (desc && !Object.getOwnPropertyDescriptor(_target, prop)) {
            desc.configurable = true
          }
          return desc
        }
        return undefined
      },
      set() {
        // oxlint-disable-next-line no-console
        console.warn('[Pyreon] Direct mutation on store is not supported. Use the setter function.')
        return true
      },
    })
  }

  const proxy = makeProxy('') as T

  function updateRaw(newRaw: T) {
    const oldRaw = raw
    raw = newRaw

    // Update all tracked signals whose values changed
    for (const [path, sig] of signals) {
      const oldVal = getByPath(oldRaw, path)
      const newVal = getByPath(newRaw, path)
      if (!Object.is(oldVal, newVal)) {
        sig.set(newVal)
      }
    }

    // Reclaim signals whose subscribers all disposed. Throttled by the
    // SWEEP_THRESHOLD gate so this is amortised over many writes for
    // small stores; large dynamic-key-space stores get periodic
    // reclamation that bounds long-running memory.
    sweepUnusedSignals()
  }

  /**
   * Applies a value at a path, supporting numeric indices (array access)
   * and filter predicates (functions that select matching array items).
   *
   * Prototype-pollution guard: `setStore` takes user-controlled path
   * keys and value objects, so `setStore('__proto__', {…})` or
   * `setStore({ __proto__: {…} })` could mutate `Object.prototype`
   * without the `DANGEROUS_KEYS` filter. Same shape as
   * `@pyreon/reactivity reconcile.ts:34`.
   */
  const DANGEROUS_KEYS: Set<unknown> = new Set([
    '__proto__',
    'constructor',
    'prototype',
  ])
  /** Object.assign equivalent that skips `__proto__` / `constructor` / `prototype`. */
  function safeAssign(target: object, source: unknown): void {
    if (!source || typeof source !== 'object') return
    for (const k of Object.keys(source)) {
      if (DANGEROUS_KEYS.has(k)) continue
      ;(target as Record<string, unknown>)[k] = (source as Record<string, unknown>)[k]
    }
  }

  /**
   * Write `value` (or `value(prev)`) at `target[key]` with Solid's rule: a plain
   * object written over a plain object is SHALLOW-MERGED into it
   * (`setStore('user', { name })` keeps the user's other fields); anything else
   * replaces. `produce` / `reconcile` return the complete next value, so they
   * always replace. This used to replace unconditionally, silently dropping the
   * fields the update did not name.
   */
  function assignAt(target: Record<string | number, unknown>, key: string | number, value: unknown): void {
    const prev = target[key]
    const next = typeof value === 'function' ? (value as (prev: unknown) => unknown)(prev) : value
    if (
      !isReplacingUpdater(value) &&
      next !== prev &&
      isPlainRecord(prev) &&
      isPlainRecord(next)
    ) {
      safeAssign(prev, next)
      return
    }
    // `Object.defineProperty` instead of `target[key] = next` so the write
    // bypasses the prototype chain entirely — even if a setter has been
    // installed on `Object.prototype` for `key`, an OWN data property is
    // installed without invoking it (CodeQL `js/prototype-polluting-assignment`;
    // callers already refuse `__proto__` / `constructor` / `prototype` keys).
    Object.defineProperty(target, key, {
      value: next,
      writable: true,
      enumerable: true,
      configurable: true,
    })
  }

  function applyAtPath(obj: unknown, path: unknown[], value: unknown): void {
    if (path.length === 0) {
      // Apply value to obj itself (top-level update). `safeAssign`
      // instead of `Object.assign` filters `__proto__`-keyed payloads.
      const result = typeof value === 'function' ? (value as (prev: unknown) => unknown)(obj) : value
      // `undefined` / the draft itself: the function mutated the draft in place.
      if (result === undefined || result === obj) return
      if (isReplacingUpdater(value) && result !== null && typeof result === 'object') {
        // produce / reconcile hand back the COMPLETE next state: drop keys it no
        // longer has, so a `delete` inside `produce` is not undone by a merge.
        for (const k of Object.keys(obj as object)) {
          if (!Object.hasOwn(result, k)) delete (obj as Record<string, unknown>)[k]
        }
      }
      safeAssign(obj as object, result)
      return
    }

    const [head, ...rest] = path

    if (typeof head === 'function') {
      // Filter predicate: apply to all matching items in an array
      if (Array.isArray(obj)) {
        for (let i = 0; i < obj.length; i++) {
          if ((head as (item: unknown, index: number) => boolean)(obj[i], i)) {
            if (rest.length === 0) {
              assignAt(obj as unknown as Record<number, unknown>, i, value)
            } else {
              applyAtPath(obj[i], rest, value)
            }
          }
        }
      }
      return
    }

    const key = head as string | number
    // Refuse a dangerous string-keyed write at any depth — pollution
    // through `setStore(['foo', '__proto__'], …)` is the same hazard
    // as the top-level form. Inline `===` checks (not the
    // `DANGEROUS_KEYS.has(key)` Set lookup used by `safeAssign`) so
    // CodeQL's taint-tracking recognises the guard. The `typeof key
    // === 'string'` outer check is dropped — literal-string `===`
    // against a `string | number` key is already type-safe (a number
    // can never equal a string).
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') return

    if (rest.length === 0) {
      assignAt(obj as Record<string | number, unknown>, key, value)
    } else {
      // Recurse into nested object
      applyAtPath((obj as Record<string | number, unknown>)[key], rest, value)
    }
  }

  const setStore: SetStoreFunction<T> = (...args: unknown[]) => {
    if (args.length === 1) {
      // Whole-state forms, as in Solid: `setStore({ x: 1 })` merges,
      // `setStore(s => ({ ...s, x: 1 }))` merges what the function returns,
      // `setStore(produce(...))` / `setStore(reconcile(...))` replace, and the
      // compat-only `setStore(s => { s.x = 1 })` keeps its draft mutation.
      // Only the mutate-in-place function form used to work: an object was a
      // no-op and a returned value was discarded.
      const draft = deepClone(raw)
      applyAtPath(draft, [], args[0])
      updateRaw(draft)
    } else if (args.length >= 2) {
      // Path form with support for numeric indices and filter predicates
      const value = args[args.length - 1]
      const pathArgs = args.slice(0, -1)
      const draft = deepClone(raw)
      applyAtPath(draft, pathArgs, value)
      updateRaw(draft)
    }
  }

  return [proxy, setStore]
}

/**
 * Solid-compatible `reconcile` — replaces the entire store state with the given value.
 * Used with setStore: `setStore(reconcile(newData))`
 */
export function reconcile<T extends object>(value: T): (state: T) => T {
  return markReplacing(() => value)
}

/**
 * Solid-compatible `unwrap` — returns a deep clone of the store's raw data,
 * stripping the reactive proxy.
 */
export function unwrap<T>(value: T): T {
  return deepClone(value)
}

/**
 * Solid-compatible `produce` — creates an Immer-like updater function for stores.
 * Returns a function that clones the state, applies mutations, and returns the result.
 */
export function produce<T extends object>(fn: (state: T) => void): (state: T) => T {
  return markReplacing((state: T) => {
    const draft = deepClone(state)
    fn(draft)
    return draft
  })
}

// ─── startTransition / useTransition ────────────────────────────────────────

/**
 * Solid-compatible `startTransition` — runs a function as a transition.
 * In Pyreon, this is a no-op wrapper that calls the function synchronously.
 */
export function startTransition(fn: () => void): void {
  fn()
}

/**
 * Solid-compatible `useTransition` — returns `[isPending, startTransition]`.
 * In Pyreon, transitions are not deferred — isPending is always false.
 */
export function useTransition(): [() => boolean, (fn: () => void) => void] {
  return [() => false, (fn) => fn()]
}

// ─── observable / from (interop) ────────────────────────────────────────────

interface Observer<T> {
  next: (v: T) => void
}

interface Subscription {
  unsubscribe: () => void
}

interface Observable<T> {
  subscribe: (observer: Observer<T>) => Subscription
}

/**
 * Solid-compatible `observable` — converts a signal accessor to an observable.
 * Returns an object with a `subscribe` method that tracks signal changes.
 */
export function observable<T>(input: () => T): Observable<T> {
  return {
    subscribe(observer: Observer<T>) {
      const e = pyreonEffect(() => {
        observer.next(input())
      })
      return { unsubscribe: () => e.dispose() }
    },
  }
}

/**
 * Solid-compatible `from` — converts an observable or producer into a signal accessor.
 * Accepts either a producer function `(setter) => cleanup` or an observable with `.subscribe()`.
 */
export function from<T>(
  producer:
    | ((setter: (v: T) => void) => () => void)
    | Observable<T>,
): () => T | undefined {
  const [value, setValue] = createSignal<T | undefined>(undefined)

  if (typeof producer === 'function') {
    const cleanup = producer((v) => setValue(() => v))
    pyreonOnCleanup(cleanup)
  } else {
    const sub = producer.subscribe({ next: (v) => setValue(() => v) })
    pyreonOnCleanup(() => sub.unsubscribe())
  }

  return value
}

// ─── mapArray / indexArray ───────────────────────────────────────────────────

/**
 * Solid-compatible `mapArray` — maps a reactive list by item identity.
 * Each item is a static value, while the index is a reactive accessor.
 */
export function mapArray<T, U>(
  list: () => readonly T[],
  mapFn: (item: T, index: () => number) => U,
): () => U[] {
  // Solid semantics: an item is mapped ONCE, by reference, and its result is
  // reused for as long as the item stays in the list (only its index signal
  // moves). Each mapping runs in its own root, disposed when the item leaves —
  // so effects and cleanups created by `mapFn` live exactly as long as the
  // item. It used to re-run `mapFn` for every item on every change.
  let items: T[] = []
  let mapped: U[] = []
  let disposers: (() => void)[] = []
  let indexes: ReturnType<typeof pyreonSignal<number>>[] = []

  const disposeAll = () => {
    for (const d of disposers) d()
    items = []
    mapped = []
    disposers = []
    indexes = []
  }
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx >= ctx.hooks.length) {
      ctx.hooks[idx] = true
      ctx.unmountCallbacks.push(disposeAll)
    }
  } else if (getCurrentScope()) {
    onScopeDispose(disposeAll)
  }

  return createMemo(() => {
    const next = list()
    return runUntracked(() => {
      // Old positions per item (a queue, so duplicates pair up in order).
      const pool = new Map<T, number[]>()
      for (let i = 0; i < items.length; i++) {
        const q = pool.get(items[i] as T)
        if (q) q.push(i)
        else pool.set(items[i] as T, [i])
      }
      const used = new Array<boolean>(items.length).fill(false)
      const nextMapped: U[] = []
      const nextDisposers: (() => void)[] = []
      const nextIndexes: ReturnType<typeof pyreonSignal<number>>[] = []
      for (let j = 0; j < next.length; j++) {
        const item = next[j] as T
        const old = pool.get(item)?.shift()
        if (old !== undefined) {
          used[old] = true
          const index = indexes[old] as ReturnType<typeof pyreonSignal<number>>
          index.set(j)
          nextMapped[j] = mapped[old] as U
          nextDisposers[j] = disposers[old] as () => void
          nextIndexes[j] = index
        } else {
          const index = pyreonSignal(j)
          nextIndexes[j] = index
          nextMapped[j] = createRoot((dispose) => {
            nextDisposers[j] = dispose
            return mapFn(item, () => index())
          })
        }
      }
      for (let i = 0; i < used.length; i++) if (!used[i]) (disposers[i] as () => void)()
      items = next.slice()
      mapped = nextMapped
      disposers = nextDisposers
      indexes = nextIndexes
      return nextMapped
    })
  })
}

/**
 * Solid-compatible `indexArray` — maps a reactive list by index position.
 * Each item is a reactive accessor, while the index is a static number.
 */
export function indexArray<T, U>(
  list: () => readonly T[],
  mapFn: (item: () => T, index: number) => U,
): () => U[] {
  return createMemo(() => {
    const items = list()
    return items.map((item, i) => mapFn(() => item, i))
  })
}

// ─── Index ──────────────────────────────────────────────────────────────────

/**
 * Solid-compatible `Index` — like `For` but keyed by index.
 * Items are reactive accessors, indices are static numbers.
 *
 * In Solid, `<Index>` keeps DOM nodes stable per index position.
 * Here we use a computed that maps items to `(item: () => T, index: number)`.
 */
export function Index<T>(props: {
  each: readonly T[] | (() => readonly T[])
  children: (item: () => T, index: number) => VNodeChild
}): VNodeChild {
  const list = typeof props.each === 'function'
    ? (props.each as () => readonly T[])
    : () => props.each as readonly T[]
  const mapped = createMemo(() => {
    const items = list()
    return items.map((item, i) => props.children(() => item, i))
  })
  return (() => mapped())
}

// ─── createUniqueId ─────────────────────────────────────────────────────────

let _uniqueIdCounter = 0

/**
 * Solid-compatible `createUniqueId` — returns a unique string identifier.
 */
export function createUniqueId(): string {
  return `solid-${(_uniqueIdCounter++).toString(36)}`
}

// ─── DEV ────────────────────────────────────────────────────────────────────

/**
 * Solid-compatible `DEV` — an object in dev mode, `undefined` in production.
 * Used for conditional dev-only code: `if (DEV) { ... }`
 */
export const DEV = process.env.NODE_ENV !== 'production' ? {} : undefined

// ─── catchError ─────────────────────────────────────────────────────────────

/**
 * Solid-compatible `catchError` — wraps a function and catches synchronous errors.
 */
export function catchError<T>(
  tryFn: () => T,
  onError: (err: Error) => void,
): T | undefined {
  try {
    return tryFn()
  } catch (e) {
    onError(e instanceof Error ? e : new Error(String(e)))
    return undefined
  }
}

// ─── createDeferred ─────────────────────────────────────────────────────────

/**
 * Solid-compatible `createDeferred` — creates a memo that updates on next idle frame.
 * In Pyreon there is no concurrent scheduling, so this behaves the same as `createMemo`.
 */
export function createDeferred<T>(fn: () => T): () => T {
  return createMemo(fn)
}

// ─── createReaction ─────────────────────────────────────────────────────────

/**
 * Solid-compatible `createReaction` — manual tracking primitive.
 * Returns a function that accepts a tracking function. When any tracked
 * dependency changes, `onInvalidate` fires (but only after the first run).
 */
export function createReaction(onInvalidate: () => void): (tracking: () => void) => void {
  return (trackingFn: () => void) => {
    let first = true
    pyreonEffect(() => {
      trackingFn() // track dependencies
      if (first) {
        first = false
        return
      }
      onInvalidate()
    })
  }
}

// ─── Dynamic ─────────────────────────────────────────────────────────────────

/**
 * Solid-compatible `<Dynamic>` — renders a component (or HTML tag) chosen at
 * runtime, spreading the remaining props onto it.
 *
 * Solid's `<Dynamic component={X} {...rest} />` maps 1:1 onto Pyreon's
 * `Dynamic({ component, ...rest })`: both take a `component` prop (a component
 * function OR a string tag name) and forward every other prop through. This is
 * a faithful thin re-export of `@pyreon/core`'s `Dynamic` — no shimming.
 *
 * @example
 * import { Dynamic } from "solid-js/web" // aliased to @pyreon/solid-compat
 *
 * function App(props: { as: "h1" | "h2" }) {
 *   // Renders <h1> or <h2> depending on props.as
 *   return <Dynamic component={props.as} class="title">Hello</Dynamic>
 * }
 *
 * @example
 * // Component reference also works:
 * const Red = (p: { children?: unknown }) => <span style="color:red">{p.children}</span>
 * const Blue = (p: { children?: unknown }) => <span style="color:blue">{p.children}</span>
 * <Dynamic component={isError() ? Red : Blue}>status</Dynamic>
 */
export const Dynamic = PyreonDynamic

// ─── Portal ──────────────────────────────────────────────────────────────────

/**
 * Solid-compatible `<Portal>` — renders children into a different DOM node than
 * the current parent tree (modals, tooltips, dropdowns, overlays).
 *
 * Solid's API is `<Portal mount={el} useShadow={bool} isSVG={bool}>`. This shim
 * maps Solid's `mount` prop onto Pyreon's `Portal` `target` prop. When `mount`
 * is omitted, it defaults to `document.body` — matching Solid's default.
 *
 * `useShadow` and `isSVG` are fully supported at the wrapper level (no
 * `@pyreon/core` change needed): a dedicated host element is created under
 * `mount` — an SVG-namespaced `<g>` for `isSVG`, or a `<div>` with an open
 * shadow root for `useShadow` — and children portal into that host. The host
 * is removed on unmount (via `onCleanup`), so mount/unmount cycles don't leak
 * detached hosts. With neither flag set the behavior is unchanged (children
 * portal straight into `mount`).
 *
 * @example
 * import { Portal } from "solid-js/web" // aliased to @pyreon/solid-compat
 *
 * function Modal(props: { onClose: () => void }) {
 *   // Renders at document.body level regardless of where <Modal> sits
 *   return (
 *     <Portal>
 *       <div class="backdrop" onClick={props.onClose}>...</div>
 *     </Portal>
 *   )
 * }
 *
 * @example
 * // Explicit mount target:
 * const host = document.getElementById("overlay-root")!
 * <Portal mount={host}><Tooltip /></Portal>
 */
export function Portal(props: {
  mount?: Element
  /** Wrap the portalled content in a shadow root on a dedicated host. */
  useShadow?: boolean
  /** Create the portal host in the SVG namespace (for portalling into `<svg>`). */
  isSVG?: boolean
  children: VNodeChild
}): VNode {
  const mountTarget = props.mount ?? document.body

  // Fast path: no host customization → portal straight into the mount target
  // (identical to the previous behavior; backward compatible).
  if (!props.useShadow && !props.isSVG) {
    return PyreonPortal({ target: mountTarget, children: props.children })
  }

  // Solid creates a dedicated host element under `mount` for shadow/SVG.
  const host = props.isSVG
    ? (document.createElementNS('http://www.w3.org/2000/svg', 'g') as unknown as Element)
    : document.createElement('div')
  mountTarget.appendChild(host)

  // `attachShadow` returns a ShadowRoot — a structurally-valid appendChild
  // container for Pyreon's Portal (the renderer only needs a node it can
  // append children into). The cast is the documented boundary: ShadowRoot
  // is not an `Element` but is a valid mount root for the DOM renderer.
  const target: Element =
    props.useShadow && !props.isSVG
      ? (host.attachShadow({ mode: 'open' }) as unknown as Element)
      : host

  // Remove the host when the surrounding component unmounts so repeated
  // mount/unmount cycles don't leak detached hosts (Solid manages this too).
  onCleanup(() => host.remove())

  return PyreonPortal({ target, children: props.children })
}

// ─── render / hydrate (solid-js/web entry points) ────────────────────────────

/** A DOM node a Solid app can mount into. */
export type MountableElement = Element

/**
 * Solid-compatible `render` (from `solid-js/web`) — mounts an app into a DOM
 * element and returns a dispose function.
 *
 * Solid's signature is `render(code: () => JSX.Element, element): () => void`.
 * The `code` thunk is passed directly to Pyreon's `mount` — `VNodeChild`
 * includes the accessor form `() => VNodeChildAtom`, so the thunk is a valid
 * reactive root child (it re-evaluates on signal change). `mount` returns its
 * own unmount/dispose function, which is returned verbatim — calling it
 * removes everything and disposes effects, matching Solid's contract.
 *
 * @example
 * import { render } from "solid-js/web" // aliased to @pyreon/solid-compat
 * import { createSignal } from "solid-js"
 *
 * function Counter() {
 *   const [n, setN] = createSignal(0)
 *   return <button onClick={() => setN(n() + 1)}>{n()}</button>
 * }
 *
 * const dispose = render(() => <Counter />, document.getElementById("app")!)
 * // later: dispose() — unmounts and cleans up
 */
export function render(code: VNodeChildAccessor, element: MountableElement): () => void {
  return pyreonMount(code, element)
}

/**
 * Solid-compatible `hydrate` (from `solid-js/web`) — hydrates server-rendered
 * markup in `element` and returns a dispose function.
 *
 * Solid's signature is `hydrate(code: () => JSX.Element, element): () => void`.
 * Maps onto `@pyreon/runtime-dom`'s `hydrateRoot(container, vnode)`, which
 * itself returns a dispose function (returned verbatim here, matching Solid's
 * contract). As with `render`, the `code` thunk is a valid reactive root child.
 *
 * @example
 * import { hydrate } from "solid-js/web" // aliased to @pyreon/solid-compat
 *
 * // Server emitted #app's HTML; reuse the DOM instead of re-creating it:
 * const dispose = hydrate(() => <App />, document.getElementById("app")!)
 */
export function hydrate(code: VNodeChildAccessor, element: MountableElement): () => void {
  return hydrateRoot(element, code)
}

// ─── Re-exports from @pyreon/core ──────────────────────────────────────────────

export { ErrorBoundary, For, Match, Show, Suspense, Switch }

/**
 * Solid's `<SuspenseList>` (#4366): it was not provided, so code importing it
 * from `solid-js` failed under `compat: 'solid'`. Its children render, and
 * each `<Suspense>` inside shows its fallback until its own data arrives.
 * The COORDINATION Solid adds (`revealOrder` forwards / backwards / together,
 * `tail` collapsed / hidden) is not implemented, so in development a list that
 * asks for it warns once.
 */
export function SuspenseList(props: {
  revealOrder?: 'forwards' | 'backwards' | 'together' | undefined
  tail?: 'collapsed' | 'hidden' | undefined
  children?: VNodeChild
}): VNodeChild {
  if (
    process.env.NODE_ENV !== 'production' &&
    (props.revealOrder !== undefined || props.tail !== undefined)
  ) {
    console.warn(
      '[Pyreon] <SuspenseList revealOrder / tail> is not coordinated in @pyreon/solid-compat: each <Suspense> inside reveals as soon as its own data arrives. Drop the props, or order the reveal yourself with nested <Suspense> boundaries.',
    )
  }
  return props.children ?? null
}
