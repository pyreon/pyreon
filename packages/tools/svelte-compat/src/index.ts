/**
 * @pyreon/svelte-compat
 *
 * Svelte-compatible **importable runtime API** powered by Pyreon's
 * reactive engine. Mirrors the scope boundary of the sibling compat
 * layers (react/preact/vue/solid-compat): it shims the APIs Svelte code
 * actually `import`s —
 *
 *   - `svelte/store`  → `writable` `readable` `derived` `get` `readonly`
 *   - `svelte`        → `onMount` `onDestroy` `beforeUpdate` `afterUpdate`
 *                       `tick` `setContext` `getContext` `hasContext`
 *                       `getAllContexts` `createContext`
 *                       `createEventDispatcher` `untrack`
 *                       `mount` `unmount` `flushSync`
 *
 * It does NOT implement the `.svelte` single-file-component compiler or
 * the non-importable Svelte 5 rune *syntax* (`$state`/`$derived`/
 * `$effect`) — those are compiler constructs, not runtime imports, the
 * same boundary solid-compat draws around Solid's compiler. Components
 * here are plain functions returning JSX that run on Pyreon via the
 * shared compat JSX runtime (re-render on store change).
 *
 * Store model: a faithful Svelte store — a plain Set of subscribers
 * notified synchronously on `set`/`update` (signal-free, exactly like
 * Svelte's own `writable`; `derived` subscribes to its inputs
 * explicitly). The store contract (`subscribe(run, invalidate?) →
 * unsubscribe`, lazy `start(set, update?) → stop` notifier) matches
 * Svelte exactly. Subscribing inside a compat component body re-renders
 * it on store change (the faithful `$store` auto-subscription
 * equivalent) without a disposable tracking effect.
 */

import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import {
  createContext as pyreonCreateContext,
  ErrorBoundary,
  For,
  h,
  Match,
  nativeCompat,
  onMount as pyreonOnMount,
  onUnmount as pyreonOnUnmount,
  provide as pyreonProvide,
  useContext as pyreonUseContext,
  Show,
  Suspense,
  Switch,
} from '@pyreon/core'
import { _instanceScope } from '@pyreon/core/compat'
import { runUntracked } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { mount as pyreonMount } from '@pyreon/runtime-dom'
import {
  flushWaiting,
  getCurrentCtx,
  getHookIndex,
  jsx,
  registerRenderCleanup,
  type RenderContext,
} from './jsx-runtime'

// Dev-mode counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// ─── Store types (Svelte API surface) ───────────────────────────────────────

export type Subscriber<T> = (value: T) => void
export type Invalidator<T> = (value?: T) => void
export type Unsubscriber = () => void
export type Updater<T> = (value: T) => T
/** `(set, update?) => stop?` — lazy notifier, runs on first subscriber. */
export type StartStopNotifier<T> = (
  set: (value: T) => void,
  update: (fn: Updater<T>) => void,
) => Unsubscriber | void

export interface Readable<T> {
  subscribe(run: Subscriber<T>, invalidate?: Invalidator<T>): Unsubscriber
}
export interface Writable<T> extends Readable<T> {
  set(value: T): void
  update(updater: Updater<T>): void
}

const noop = () => {
  /* noop */
}

// Internal subscriptions (`get()`, `derived`'s input wiring) must NOT take
// the render-aware hook-indexed path even when they happen to run during a
// component render — doing so would consume the component's hook indices and
// desync onMount/onDestroy. This depth counter suppresses the render-aware
// branch for the duration of an internal subscribe.
let _plainDepth = 0
function plainSubscribe<R>(fn: () => R): R {
  _plainDepth++
  try {
    return fn()
  } finally {
    _plainDepth--
  }
}

// ─── writable ────────────────────────────────────────────────────────────────

/**
 * Svelte's `safe_not_equal`: primitives dedup, objects/functions always
 * notify (so in-place-mutated store objects still propagate).
 */
function safeNotEqual(a: unknown, b: unknown): boolean {
  // eslint-disable-next-line no-self-compare
  return a != a
    ? // eslint-disable-next-line no-self-compare
      b == b
    : a !== b || (a !== null && typeof a === 'object') || typeof a === 'function'
}

/**
 * Pending notifications across ALL stores, as alternating (entry, value)
 * slots (Svelte's `subscriber_queue`). Emptied at the end of every outermost
 * `set`, so it never outgrows one notification wave.
 */
const subscriberQueue: unknown[] = []

interface SubEntry<T> {
  run: Subscriber<T>
  invalidate: Invalidator<T>
  /** Component re-render trigger — set only for render-aware subscriptions. */
  rerender?: () => void
}

/**
 * Svelte-compatible `writable`. A faithful Svelte store: a Set of
 * subscribers notified synchronously on `set`/`update`. NOT signal-
 * backed — Svelte's own `writable` is signal-free, and `derived` here
 * subscribes to its inputs explicitly, so no signal auto-tracking is
 * needed.
 *
 * Subscribing inside a compat component body is the faithful equivalent
 * of Svelte's `$store` auto-subscription: the subscriber carries the
 * component's `scheduleRerender`, so a store write re-renders the
 * component — the same "write drives re-render" model the sibling
 * solid-compat layer uses. Crucially this is NOT a persistent tracking
 * effect: such an effect, created inside the wrapper accessor's run, is
 * collected as an inner effect and disposed on the NEXT re-render (the
 * cached path never recreates it), so store changes stopped propagating
 * after the first one. A plain subscriber Set has no such hazard — it
 * lives until `unsub` (registered in `ctx.unmountCallbacks`).
 *
 * `start` runs when the subscriber count goes 0→1 and its returned
 * `stop` runs at 1→0. Synchronous `set` calls inside `start` mutate the
 * value but do NOT notify (the store isn't "ready" until `start`
 * returns), so the first subscriber sees exactly the post-start value —
 * matching Svelte's `derived` (one emission, no spurious initial).
 */
export function writable<T>(value?: T, start: StartStopNotifier<T> = noop): Writable<T> {
  let v = value as T
  let stop: Unsubscriber | void
  const subs = new Set<SubEntry<T>>()

  const setVal = (next: T): void => {
    if (!safeNotEqual(v, next)) return
    v = next
    if (!stop) return // not "ready" — Svelte's gate (start hasn't returned)
    for (const s of subs) s.invalidate(v)
    // Svelte's subscriber queue: queue (subscriber, value) PAIRS and let only
    // the outermost `set` drain them. A `set` made from inside a subscriber
    // used to notify everyone immediately and then resume the outer loop with
    // the newer value, so a later subscriber skipped `1` and saw `2` twice.
    const drain = subscriberQueue.length === 0
    for (const s of subs) subscriberQueue.push(s as SubEntry<unknown>, v)
    if (!drain) return
    try {
      for (let i = 0; i < subscriberQueue.length; i += 2) {
        const s = subscriberQueue[i] as SubEntry<unknown>
        s.run(subscriberQueue[i + 1])
        s.rerender?.()
      }
    } finally {
      // Always emptied — a throwing subscriber must not leave the queue
      // non-empty, which would stop every later `set` from draining.
      subscriberQueue.length = 0
    }
  }
  const set = (next: T): void => setVal(next)
  const update = (fn: Updater<T>): void => setVal(fn(v))

  const addSub = (entry: SubEntry<T>): Unsubscriber => {
    subs.add(entry)
    if (subs.size === 1) stop = start(set, update) || noop
    entry.run(v) // Svelte: subscriber invoked immediately with current value
    return () => {
      subs.delete(entry)
      if (subs.size === 0 && stop) {
        stop()
        stop = undefined
      }
    }
  }

  return {
    set,
    update,
    subscribe(run: Subscriber<T>, invalidate: Invalidator<T> = noop): Unsubscriber {
      // Render-aware path: inside a compat component body (and not an
      // internal `_plainDepth` subscription), carry the component's
      // scheduleRerender so a store write re-renders it. Hook-indexed so
      // the one live subscription is created exactly once across
      // re-renders; the cached pass just refreshes the component-local.
      const ctx = _plainDepth === 0 ? getCurrentCtx() : null
      if (ctx) {
        const idx = getHookIndex()
        const cached = ctx.hooks[idx] as { unsub: Unsubscriber } | undefined
        if (cached) {
          run(v)
          // Re-push the cached unsub if the unmountCallbacks array no
          // longer holds it: the wrapper empties the array when it runs
          // it on removal, and an instance can be mounted again at the
          // same position. Without this re-push the unsub would be lost
          // from the array and the subscription would stay on the store
          // forever. A parent re-render that keeps the instance neither
          // runs nor empties the array, so this is a no-op there.
          if (!ctx.unmountCallbacks.includes(cached.unsub)) {
            ctx.unmountCallbacks.push(cached.unsub)
            // Leak-class D diagnostic — emit per re-push that fires
            // during the cached fast-path. Non-zero confirms parent
            // re-renders are actually exercising the cached subscribe
            // path (and the unsub stays bound to the live cleanup
            // array). Zero on a render-heavy workload = either no
            // cached subscriptions OR — bug — the includes() guard
            // suppressed a valid re-push.
            if (process.env.NODE_ENV !== 'production')
              _countSink.__pyreon_count__?.('svelte-compat.subscribe.cachedRePush')
          }
          return cached.unsub
        }
        const entry: SubEntry<T> = {
          run,
          invalidate,
          rerender: () => {
            if (!ctx.unmounted) ctx.scheduleRerender()
          },
        }
        const unsub = addSub(entry)
        ctx.hooks[idx] = { unsub }
        ctx.unmountCallbacks.push(unsub)
        return unsub
      }
      return addSub({ run, invalidate })
    },
  }
}

// ─── readable ────────────────────────────────────────────────────────────────

/** Svelte-compatible `readable` — a `writable` with `set`/`update` hidden. */
export function readable<T>(value?: T, start?: StartStopNotifier<T>): Readable<T> {
  const w = writable<T>(value, start)
  return { subscribe: w.subscribe }
}

// ─── readonly ────────────────────────────────────────────────────────────────

/** Svelte-compatible `readonly` — view of a store exposing only `subscribe`. */
export function readonly<T>(store: Readable<T>): Readable<T> {
  return { subscribe: store.subscribe }
}

// ─── get ─────────────────────────────────────────────────────────────────────

/** Svelte-compatible `get` — read a store's value synchronously. */
export function get<T>(store: Readable<T>): T {
  let value!: T
  plainSubscribe(() => {
    const unsub = store.subscribe((v) => {
      value = v
    })
    unsub()
  })
  return value
}

// ─── derived ─────────────────────────────────────────────────────────────────

type Stores =
  | Readable<unknown>
  | [Readable<unknown>, ...Array<Readable<unknown>>]
  | Array<Readable<unknown>>
type StoresValues<T> = T extends Readable<infer U>
  ? U
  : { [K in keyof T]: T[K] extends Readable<infer U> ? U : never }

/**
 * Svelte-compatible `derived`. Supports both the sync form
 * `(values) => result` and the async/cleanup form
 * `(values, set, update?) => stop`.
 *
 * Overloads, in `svelte/store`'s order, rather than one parameter typed as a
 * union of the two callback shapes: a union gives TypeScript no single
 * contextual signature, so the callback's `values` parameter was implicitly
 * `any` under `strict` (#4306). A sync callback returns a value, which is not
 * an `Unsubscriber | void`, so it falls through to the second overload.
 */
export function derived<S extends Stores, T>(
  stores: S,
  fn: (
    values: StoresValues<S>,
    set: (value: T) => void,
    update: (fn: Updater<T>) => void,
  ) => Unsubscriber | void,
  initialValue?: T,
): Readable<T>
export function derived<S extends Stores, T>(
  stores: S,
  fn: (values: StoresValues<S>) => T,
  initialValue?: T,
): Readable<T>
export function derived<S extends Stores, T>(
  stores: S,
  fn:
    | ((values: StoresValues<S>) => T)
    | ((
        values: StoresValues<S>,
        set: (value: T) => void,
        update: (fn: Updater<T>) => void,
      ) => Unsubscriber | void),
  initialValue?: T,
): Readable<T> {
  const single = !Array.isArray(stores)
  const storeArr = (single ? [stores] : stores) as Array<Readable<unknown>>
  const isAsync = fn.length >= 2

  const out = writable<T>(initialValue as T, (set, update) => {
    let inited = false
    const values: unknown[] = []
    let cleanup: Unsubscriber | void

    const sync = () => {
      if (cleanup) {
        cleanup()
        cleanup = undefined
      }
      const input = (single ? values[0] : values) as StoresValues<S>
      if (isAsync) {
        cleanup = (
          fn as (v: StoresValues<S>, s: (x: T) => void, u: (f: Updater<T>) => void) => Unsubscriber | void
        )(input, set, update)
      } else {
        set((fn as (v: StoresValues<S>) => T)(input))
      }
    }

    const unsubs = plainSubscribe(() =>
      storeArr.map((s, i) =>
        s.subscribe((v) => {
          values[i] = v
          if (inited) sync()
        }),
      ),
    )
    inited = true
    sync()

    return () => {
      for (const u of unsubs) u()
      if (cleanup) cleanup()
    }
  })

  return { subscribe: out.subscribe }
}

// ─── lifecycle (svelte) ──────────────────────────────────────────────────────

type CleanupFn = () => void

/** Runs what the callback of an `onMount` has returned, when the component goes. */
interface MountEnd {
  (): void
  cleanup?: CleanupFn | undefined
}

/** Svelte-compatible `onMount` — runs after the component's first render. */
export function onMount(fn: () => CleanupFn | void | Promise<void>): void {
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    const isNew = idx >= ctx.hooks.length
    const end: MountEnd = isNew ? () => end.cleanup?.() : (ctx.hooks[idx] as MountEnd)
    ctx.hooks[idx] = end
    // Also when the instance is mounted again after a removal, which has emptied `ctx.unmountCallbacks`.
    if (!ctx.unmountCallbacks.includes(end)) ctx.unmountCallbacks.push(end)
    // A body that threw before the page showed anything asks for it again.
    if (!isNew && ctx.isMounted) return
    ctx.pendingEffects.push({
      fn: () => {
        // An effect made here ends with the component.
        const cleanup = _instanceScope(ctx).runInScope(fn)
        end.cleanup = typeof cleanup === 'function' ? cleanup : undefined

        return end.cleanup
      },
      deps: undefined,
      cleanup: undefined,
    })
    return
  }
  pyreonOnMount(fn)
}

/** Svelte-compatible `onDestroy` — runs when the component unmounts. */
export function onDestroy(fn: () => void): void {
  const ctx = getCurrentCtx()
  if (ctx) {
    // Matched to the previous render's callback by source (see
    // `registerRenderCleanup`): it runs once, as the latest closure, when the
    // component is removed, not on a parent re-render.
    registerRenderCleanup(ctx, fn)
    return
  }
  pyreonOnUnmount(fn)
}

/**
 * Svelte-compatible `beforeUpdate` / `afterUpdate`. The compat wrapper
 * re-renders by tearing down + rebuilding (no per-update diff), so these
 * map to a post-first-render hook rather than Svelte's per-tick timing —
 * the documented boundary (most Svelte interop uses onMount/onDestroy).
 */
export function beforeUpdate(fn: () => void): void {
  // Never on a server, as in Svelte (`onMount` and `afterUpdate` neither).
  if (_requestOwner()) return
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx >= ctx.hooks.length) {
      ctx.hooks[idx] = true
      fn() // before the first render commits
    }
    return
  }
  fn()
}
export function afterUpdate(fn: () => void): void {
  onMount(() => {
    fn()
  })
}

/** Svelte-compatible `tick` — resolves after the current microtask. */
export function tick(): Promise<void> {
  return new Promise<void>((resolve) => queueMicrotask(resolve))
}

/** Svelte-compatible `untrack`: what `fn` reads does not make the effect around it run again. */
export function untrack<T>(fn: () => T): T {
  return runUntracked(fn)
}

// ─── context (svelte) ────────────────────────────────────────────────────────

/** What a component sees: `map` with what it sets itself, begun as a copy of `above`, the map of the component over it. */
interface Contexts {
  of: RenderContext | null
  above: Map<unknown, unknown> | undefined
  map: Map<unknown, unknown>
}

const CONTEXTS = pyreonCreateContext<Contexts | null>(null)

/** The contexts visible here. A body that runs again starts from those above it, as it did the first time. */
function visibleContexts(): Map<unknown, unknown> | undefined {
  const seen = pyreonUseContext(CONTEXTS)
  const ctx = getCurrentCtx()

  return seen && ctx && seen.of === ctx && !ctx.contexts ? seen.above : seen?.map
}

/** The map of the component whose body runs, made on the first call of a render. */
function ownContexts(): Map<unknown, unknown> {
  const ctx = getCurrentCtx()
  if (ctx?.contexts) return ctx.contexts
  const above = visibleContexts()
  const map = new Map(above)
  if (ctx) ctx.contexts = map
  pyreonProvide(CONTEXTS, { of: ctx, above, map })

  return map
}

/** Svelte-compatible `setContext`: a value for this component and everything below it. */
export function setContext<T>(key: unknown, context: T): T {
  ownContexts().set(key, context)

  return context
}
/** Svelte-compatible `getContext`: the nearest value set for `key`. */
export function getContext<T>(key: unknown): T {
  return visibleContexts()?.get(key) as T
}
/** Svelte-compatible `hasContext`: whether `key` was set here or above, also to `undefined`. */
export function hasContext(key: unknown): boolean {
  return visibleContexts()?.has(key) === true
}
/** Svelte-compatible `getAllContexts`: the map of this component, with what it inherits. */
export function getAllContexts<T extends Map<unknown, unknown> = Map<unknown, unknown>>(): T {
  // Outside a body there is no component to keep a map for
  return (getCurrentCtx() ? ownContexts() : new Map(visibleContexts())) as T
}

/**
 * Svelte-compatible `createContext`: `[get, set, has]` for one context, typed
 * and without a key. `get` throws when nothing set the context here or above.
 */
export function createContext<T>(): [() => T, (context: T) => T, () => boolean] {
  const key = {}

  return [
    () => {
      if (!hasContext(key)) {
        throw new Error(
          '[Pyreon] This context was not set in the component or any component above it. Call the `set` function of the same createContext() in a parent first, or ask with `has`.',
        )
      }

      return getContext<T>(key)
    },
    (context) => setContext(key, context),
    () => hasContext(key),
  ]
}

// ─── createEventDispatcher (svelte) ──────────────────────────────────────────

/**
 * Svelte-compatible `createEventDispatcher`. Svelte's compiler turns
 * `<Child on:foo>` into a prop; here events are forwarded to the
 * current component's `on<Type>` / `on:<type>` prop with a CustomEvent
 * (mirrors how the sibling compat layers map child events to props).
 */
export function createEventDispatcher<EventMap extends Record<string, unknown> = Record<string, unknown>>(): <
  Type extends keyof EventMap & string,
>(
  type: Type,
  detail?: EventMap[Type],
) => boolean {
  const ctx = getCurrentCtx()
  const props = (ctx?.props ?? {}) as Record<string, unknown>
  return (type, detail) => {
    const evt =
      typeof CustomEvent === 'function'
        ? new CustomEvent(type, { detail })
        : ({ type, detail } as unknown as CustomEvent)
    const cap = `on${type.charAt(0).toUpperCase()}${type.slice(1)}`
    const handler = (props[cap] ?? props[`on:${type}`] ?? props[`on${type}`]) as
      | ((e: unknown) => void)
      | undefined
    if (typeof handler === 'function') handler(evt)
    return !(evt as CustomEvent).defaultPrevented
  }
}

// ─── mount / unmount / flushSync (Svelte 5 client API) ───────────────────────

type MountTargetOptions<P> = { target: Element; props?: P; context?: Map<unknown, unknown> }

/**
 * Svelte-5-compatible `mount` — mounts a compat component into a target.
 * Thin wrapper over Pyreon's runtime mount. Returns the props object
 * (Svelte 5 returns the component exports; here props are the surface).
 */
export function mount<P extends Record<string, unknown>>(
  Component: (props: P) => VNodeChild,
  options: MountTargetOptions<P>,
): P {
  const props = (options.props ?? ({} as P)) as P
  // Route through the compat JSX runtime so the component runs inside the
  // shared wrapper (lifecycle + store-driven re-render), exactly as a
  // JSX-rendered child would.
  const vnode = jsx(Component as unknown as ComponentFn, props as unknown as Props)
  const { context } = options
  // `h`, not `jsx`: the root that carries the given contexts is no compat component
  const root = context
    ? h(() => {
        pyreonProvide(CONTEXTS, { of: null, above: undefined, map: context })

        return vnode
      }, null)
    : vnode
  const dispose = pyreonMount(root, options.target as HTMLElement)
  ;(props as Record<symbol, unknown>)[UNMOUNT] = dispose
  return props
}

const UNMOUNT = Symbol.for('pyreon:svelte-unmount')

/** Svelte-5-compatible `unmount` — disposes a component mounted via `mount`. */
export function unmount(mounted: Record<symbol, unknown>): void {
  const d = mounted?.[UNMOUNT] as (() => void) | undefined
  if (typeof d === 'function') d()
}

/**
 * Svelte-5-compatible `flushSync`: runs `fn`, then the re-renders and
 * `onMount` callbacks that wait, so the page is up to date when it returns.
 * In a component body it runs `fn` only, because the page is being built there.
 */
export function flushSync<T>(fn?: () => T): T | undefined {
  const result = fn?.()
  flushWaiting()

  return result
}

// ─── createEventDispatcher needs props on ctx ────────────────────────────────
// (jsx-runtime stores `props` on the RenderContext — see jsx-runtime.ts)

// ─── Re-exports from @pyreon/core (control-flow parity) ──────────────────────

export { ErrorBoundary, For, Match, Show, Suspense, Switch }

// Mark the compat surface so framework Providers route natively.
void nativeCompat
