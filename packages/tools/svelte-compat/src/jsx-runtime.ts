/**
 * Compat JSX runtime for Svelte compatibility mode.
 *
 * When `jsxImportSource` is redirected to `@pyreon/svelte-compat` (via the vite
 * plugin's `compat: "svelte"` option), OXC rewrites JSX to import from this file.
 *
 * For component VNodes, we wrap the component function so it returns a reactive
 * accessor — enabling Svelte-store-driven re-renders on state change while Pyreon's
 * existing renderer handles all DOM work.
 *
 * The component body runs untracked (`_runBody`) to prevent signal reads (from
 * createSignal getters) from being tracked by the reactive accessor. Only the
 * version signal triggers re-renders.
 *
 * ## Child instance preservation
 *
 * When a parent component re-renders, mountReactive does a full teardown+rebuild
 * of the DOM tree. Without preservation, child components get brand new
 * RenderContexts with empty hooks arrays — causing `onMount` and `onCleanup`
 * to fire again, which can trigger infinite re-render loops.
 *
 * To fix this, we store child RenderContexts in the parent's hooks array (indexed
 * by the parent's hook counter). When the child wrapper is called again after a
 * parent re-render, it reuses the existing ctx (preserving hooks state), so
 * hook-indexed guards like `if (idx >= ctx.hooks.length) return` work correctly
 * and lifecycle hooks don't re-fire.
 */

import type { ComponentFn, Props, VNode, VNodeChild } from '@pyreon/core'
import {
  ErrorBoundary,
  For,
  Fragment,
  h,
  Match,
  onUnmount,
  Show,
  splitProps,
  Suspense,
  Switch,
} from '@pyreon/core'
import { _compatRuns, _isAppChild, _runBody, _setAppComponent, blanksOff, createRerender, elementRef, isNativeCompat } from '@pyreon/core/compat'
import { signal } from '@pyreon/reactivity'
import { _claimContextOwner, _disposeAll, _requestOwner } from '@pyreon/reactivity/internal'
import { trackVisitorChanges } from '@pyreon/runtime-dom'

export { Fragment }

// What a visitor typed before the page was hydrated stays. The compiler writes this call for a module with a field, and
// it does not see an app in Svelte mode. Here, because every element comes by: also in a Zero app, an island and a built library.
trackVisitorChanges()

// ─── Render context (used by hooks) ──────────────────────────────────────────

export interface RenderContext {
  hooks: unknown[]
  /**
   * It shows what stands in a place of a component of ours (`_isAppChild`): a slot, a function among the children. The elements
   * there are new with each run, so its components are too: each is mounted with its element, and the old one ends.
   */
  isPlace?: boolean
  scheduleRerender: () => void
  /** Effect entries pending execution after render */
  pendingEffects: EffectEntry[]
  /** Layout effect entries pending execution after render */
  pendingLayoutEffects: EffectEntry[]
  /** The page has shown it. A body before that is not over yet, so the next one asks for its `onMount` again. */
  isMounted?: boolean
  /** Set to true when the component is unmounted */
  unmounted: boolean
  /** Callbacks to run on unmount (lifecycle + effect cleanups) */
  unmountCallbacks: (() => void)[]
  /** The component cleanups registered by the render in progress (`registerRenderCleanup`) */
  renderCleanups?: (() => void)[] | undefined
  /** The context map the render in progress made for this component (`setContext`, `getAllContexts`) */
  contexts?: Map<unknown, unknown> | undefined
  /** Current component props — read by createEventDispatcher() */
  props?: Record<string, unknown>
}

export interface EffectEntry {
  fn: () => (() => void) | void
  deps: unknown[] | undefined
  cleanup: (() => void) | undefined
}

let _currentCtx: RenderContext | null = null
let _hookIndex = 0

export function getCurrentCtx(): RenderContext | null {
  return _currentCtx
}

export function getHookIndex(): number {
  return _hookIndex++
}

export function beginRender(ctx: RenderContext): void {
  _currentCtx = ctx
  _hookIndex = 0
  ctx.pendingEffects = []
  ctx.pendingLayoutEffects = []
  ctx.renderCleanups = undefined
  ctx.contexts = undefined
}

// The callbacks `registerRenderCleanup` added: the only entries of
// `unmountCallbacks` a later render may replace (never an effect's disposer or
// a store unsubscribe). Weak, so a callback is dropped with its component.
const _renderCleanupFns = new WeakSet<() => void>()

/**
 * Register a component cleanup (an `onCleanup` / `onDestroy` in the body) for
 * the render in progress. The body runs again on every re-render of the
 * instance, so each render registers its cleanups again. A cleanup replaces,
 * in place, the first entry from an earlier render with the SAME SOURCE that
 * this render has not claimed yet, so it runs once, as the latest closure,
 * when the instance is removed. With no such entry it is added. An entry no
 * render re-registered (a cleanup in a branch that no longer runs) is kept and
 * runs on removal. A replaced callback is not run: the component lives on.
 */
export function registerRenderCleanup(ctx: RenderContext, fn: () => void): void {
  const list = ctx.unmountCallbacks
  const claimed = (ctx.renderCleanups ??= [])
  const src = fn.toString()
  for (let i = 0; i < list.length; i++) {
    const old = list[i] as () => void
    if (_renderCleanupFns.has(old) && !claimed.includes(old) && old.toString() === src) {
      list[i] = fn
      break
    }
  }
  if (!list.includes(fn)) list.push(fn)
  _renderCleanupFns.add(fn)
  claimed.push(fn)
}

export function endRender(): void {
  _currentCtx = null
  _hookIndex = 0
}

// ─── What waits for the end of the task ──────────────────────────────────────

/** Re-renders, removals and `onMount` callbacks, in the order they were asked for. Empty again after each flush. */
const waiting: (() => void)[] = []

/** True while a component that rendered again puts its new content on the page. */
let rebuilding = false

function runLater(job: () => void): void {
  if (waiting.push(job) === 1) queueMicrotask(flushWaiting)
}

/**
 * Run what waits now, and what that asks for in turn. A job may flush itself
 * (`flushSync` in `onMount`), so each one leaves the list before it runs. An
 * error goes to the caller, and the jobs behind it run in a microtask: one
 * mistake does not keep the others from running. Nothing runs in the middle of
 * a render: the components on the page are not all there yet.
 */
export function flushWaiting(): void {
  if (_currentCtx || rebuilding) return
  try {
    while (waiting.length > 0) waiting.shift()!()
  } finally {
    if (waiting.length > 0) queueMicrotask(flushWaiting)
  }
}

// ─── Effect runners ──────────────────────────────────────────────────────────

function runLayoutEffects(entries: EffectEntry[]): void {
  for (const entry of entries) {
    if (entry.cleanup) entry.cleanup()
    const cleanup = entry.fn()
    entry.cleanup = typeof cleanup === 'function' ? cleanup : undefined
  }
}

function scheduleEffects(ctx: RenderContext, entries: EffectEntry[]): void {
  if (entries.length === 0) return
  runLater(() => {
    for (const entry of entries) {
      if (ctx.unmounted) return
      if (entry.cleanup) entry.cleanup()
      const cleanup = entry.fn()
      entry.cleanup = typeof cleanup === 'function' ? cleanup : undefined
    }
  })
}

// ─── Child instance preservation ─────────────────────────────────────────────

/** Stored in the parent's hooks array to preserve child state across re-renders */
interface ChildInstance {
  ctx: RenderContext
  version: ReturnType<typeof signal<number>>
  /** The component this slot was created for; another component never reuses it. */
  type: Function
  /** The JSX key it was created with; a different key never reuses it. */
  key: string | number | null
  /** How many mounts have claimed this instance; see the wrapper's `onUnmount`. */
  claims: number
}

// Internal prop keys for passing parent context info to child wrappers
const _CHILD_INSTANCE = Symbol.for('pyreon.childInstance')

const noop = () => {
  /* noop */
}

// ─── Component wrapping ──────────────────────────────────────────────────────

const _wrapperCache = new WeakMap<Function, ComponentFn>()

// Pyreon core components that must NOT be wrapped — they rely on internal reactivity
const _nativeComponents: Set<Function> = new Set([
  Show,
  For,
  Switch,
  Match,
  Suspense,
  ErrorBoundary,
])

function wrapCompatComponent(solidComponent: Function): ComponentFn {
  if (_nativeComponents.has(solidComponent)) return solidComponent as ComponentFn

  let wrapped = _wrapperCache.get(solidComponent)
  if (wrapped) return wrapped

  // The wrapper returns a reactive accessor (() => VNodeChild) which Pyreon's
  // mountChild treats as a reactive expression via mountReactive.
  wrapped = ((props: Props) => {
    // Own the context EAGERLY. A Pyreon component becomes its children's
    // context owner on its first `provide()`, but this body runs later, inside
    // the accessor's render effect, so Svelte's `setContext` would land on the
    // parent's owner (leaking to siblings). Claiming here keeps the historical
    // shape: this wrapper's scope is the owner its render effect restores.
    _claimContextOwner()
    // Check for a preserved child instance from the parent's hooks
    const existing = (props as Record<symbol, unknown>)[_CHILD_INSTANCE] as
      | ChildInstance
      | undefined

    // An instance removed before this mount reached it (the removal check runs
    // after the rebuild) starts over in place, so the parent's slot stays live.
    if (existing?.ctx.unmounted) {
      const fresh = createChildInstance(existing.type, existing.key)
      existing.ctx = fresh.ctx
      existing.version = fresh.version
    }
    const ctx: RenderContext = existing?.ctx ?? {
      hooks: [],
      scheduleRerender: noop,
      pendingEffects: [],
      pendingLayoutEffects: [],
      unmounted: false,
      unmountCallbacks: [],
    }

    // A reused instance keeps its unmount callbacks: a parent re-render does
    // not run them (see `onUnmount` below). This mount claims it; the teardown
    // of an earlier mount reads the count.
    const claimsAtMount = existing ? ++existing.claims : 0
    ctx.isPlace = _isAppChild(solidComponent)

    const version = existing?.version ?? signal(0)

    // A reused instance keeps its own
    if (ctx.scheduleRerender === noop) {
      ctx.scheduleRerender = createRerender(ctx, solidComponent, () => {
        rebuilding = true
        try {
          version.set(version.peek() + 1)
        } finally {
          rebuilding = false
        }
      }, runLater)
    }

    // Run the instance's cleanups when it is REMOVED. A re-render of an
    // ancestor that keeps the instance also tears this mount down (it rebuilds
    // the subtree), and the cleanups must not run then: running them ran a
    // cleanup for every rebuild while `onMount` runs once, and a cleanup that
    // wrote the parent's state re-rendered the parent, which ran it again, an
    // endless loop (#5260). A kept instance is claimed by its NEXT MOUNT,
    // which runs within the same synchronous rebuild, usually after this
    // teardown. So the teardown checks again after the rebuild, and removes
    // the instance only if no newer mount claimed it. Claiming at mount, not
    // when the parent calls `jsx()`, matters: an instance the parent created
    // but never mounted (a hidden `<Show>` child, an unselected tab, a render
    // that threw) holds no claim, so the mount it replaced is removed.
    const remove = () => {
      ctx.unmounted = true
      const callbacks = ctx.unmountCallbacks
      ctx.unmountCallbacks = []
      _disposeAll(callbacks)
    }
    onUnmount(() => {
      if (!existing) return remove()
      runLater(() => {
        if (existing.claims === claimsAtMount && !ctx.unmounted) remove()
      })
    })

    // Strip the internal prop before passing to the component
    // Descriptor-preserving split, NOT a rest-destructure: a rest-destructure
    // is a value copy that fires every getter once, here, and freezes each
    // reactive prop (the mount pipeline turns a parent's `prop={signal()}` into
    // a getter). Component props are reactive in this framework, so a prop read
    // inside an effect or a JSX accessor must see later changes. `splitProps`
    // copies descriptors onto a plain `{}`, so the component still gets an
    // `Object.prototype` object.
    const cleanProps = splitProps(props as Record<string | symbol, unknown>, [_CHILD_INSTANCE])[1]

    // Expose props on the ctx so createEventDispatcher() can forward
    // child events to the parent's on<Type> / on:<type> prop.
    ctx.props = cleanProps as Record<string, unknown>

    const body = (): VNodeChild => {
      beginRender(ctx)
      // Signal reads are not tracked by this accessor — only the version signal should trigger re-renders
      try {
        return _runBody(solidComponent, () => (solidComponent as ComponentFn)(cleanProps as Props))
      } finally {
        endRender()
        // Nothing is unmounted on a server: the instance ends with the request.
        // After the body, because a request that has already ended (the reader
        // left, a boundary timed out) ends it here.
        _requestOwner()?.add(remove)
      }
    }

    const start = _compatRuns(ctx, solidComponent, body)

    // Return reactive accessor — Pyreon's mountChild calls mountReactive
    return () => {
      version() // tracked read — triggers re-execution when state changes
      const run = start()
      if (run.failed) return run.show()

      // A server render mounts nothing, so no effect runs, as in Svelte.
      if (!_requestOwner()) {
        ctx.isMounted = true
        const { pendingLayoutEffects, pendingEffects } = ctx
        runLayoutEffects(pendingLayoutEffects)
        scheduleEffects(ctx, pendingEffects)
      }

      return run.show()
    }
  }) as unknown as ComponentFn

  // Forward the lazy protocol from a lazy component that reaches this wrapper
  // (e.g. `@pyreon/core`'s own `lazy()` — the compat `lazy()` is marked native
  // and never gets here): `__loading` lets `<Suspense>` pick its fallback,
  // `__load` lets the SSR renderers WAIT for the chunk instead of rendering
  // nothing. Forwarding one without the other half-breaks the protocol.
  for (const key of ['__loading', '__load', '__view'] as const) {
    if (key in solidComponent) {
      ;(wrapped as unknown as Record<string, unknown>)[key] = (
        solidComponent as unknown as Record<string, unknown>
      )[key]
    }
  }

  _wrapperCache.set(solidComponent, wrapped)
  // A wrapper that comes back (a `lazy()` given to a route) is not wrapped again.
  _wrapperCache.set(wrapped, wrapped)

  return wrapped
}

// ─── Child instance lookup ───────────────────────────────────────────────────

function createChildInstance(type: Function, key: string | number | null): ChildInstance {
  return {
    type,
    key,
    ctx: {
      hooks: [],
      scheduleRerender: noop,
      pendingEffects: [],
      pendingLayoutEffects: [],
      unmounted: false,
      unmountCallbacks: [],
    },
    version: signal(0),
    claims: 0,
  }
}

/**
 * During a parent component render, get or create the child instance at the
 * parent's current hook index.
 *
 * A slot is reused only by the same component with the same key. Slots are
 * matched by position, so `cond() ? jsx(B, {}) : jsx(A, {})` puts B where A
 * was; reusing A's instance would hand B A's hooks (its state). A mismatch
 * creates a fresh instance instead, and the old one is left to its own mount's
 * teardown, which unmounts it for real. So does an instance that was removed
 * (its cleanups ran): showing the component again at that position mounts a
 * new instance, with fresh state and its own `onMount`, as a framework would.
 */
function resolveChildInstance(
  parentCtx: RenderContext,
  type: Function,
  key: string | number | null,
): ChildInstance {
  const idx = _hookIndex++
  const existing = parentCtx.hooks[idx] as ChildInstance | null | undefined
  if (existing != null && !existing.ctx.unmounted && existing.key === key) {
    if (existing.type === type) return existing
    // A new function with the same source: a component defined inside the
    // parent's body, or a HOC applied during render, is a new function on
    // every parent render. Same source means the same hook layout, so the slot
    // is kept (its state survives, as it did before the type check) and the
    // new closure renders. The one case where two different components share a
    // slot this way is a factory (`make(1)` / `make(2)`) giving same-source
    // components at one position, as before this check existed.
    if (typeof existing.type === 'function' && existing.type.toString() === type.toString()) {
      existing.type = type
      return existing
    }
  }
  const instance = createChildInstance(type, key)
  parentCtx.hooks[idx] = instance

  return instance
}

/**
 * What to mount for a component of the app: the wrapper, so that its hooks run
 * inside a render frame, or the component itself when it is marked
 * `nativeCompat`. The choice `jsx()` makes, for a component that does not
 * arrive as JSX: a page, a `lazy()` chunk, a slot.
 */
export function toCompatComponent<P extends object>(component: ComponentFn<P>): ComponentFn<P> {
  return isNativeCompat(component)
    ? component
    : (wrapCompatComponent(component) as unknown as ComponentFn<P>)
}

// The framework asks here for the components it mounts itself: pages, `lazy()`, slots.
_setAppComponent('svelte', toCompatComponent)

// ─── JSX functions ───────────────────────────────────────────────────────────

/**
 * A component with typed props takes exactly those props, as `h()` does: a
 * `ComponentFn` overload alone rejected every component whose props have a
 * required field (`Show`'s `when`, `ErrorBoundary`'s `fallback`).
 */
export function jsx<P extends object>(
  type: ComponentFn<P>,
  props: P & { children?: VNodeChild | VNodeChild[] },
  key?: string | number | null,
): VNode
export function jsx(
  type: string | ComponentFn | symbol,
  props: Props & { children?: VNodeChild | VNodeChild[] },
  key?: string | number | null,
): VNode
export function jsx(
  type: string | ComponentFn | symbol,
  props: Props & { children?: VNodeChild | VNodeChild[] },
  key?: string | number | null,
): VNode {
  const { children, ...rest } = props
  const propsWithKey = (key != null ? { ...rest, key } : rest) as Props

  if (typeof type === 'function') {
    // Defense-in-depth: hardcoded set of Pyreon core control-flow primitives
    // that are always native (kept even after the marker convergence — these
    // are imported into solid-compat directly, so guarding their identity
    // doesn't cost a property lookup and ensures the marker is never lost
    // through any tree-shaking edge case).
    if (_nativeComponents.has(type)) {
      const componentProps = children !== undefined ? { ...propsWithKey, children } : propsWithKey
      return h(type as ComponentFn, componentProps)
    }

    // Native Pyreon framework components (context Providers, RouterView, etc.)
    // skip compat wrapping — see `@pyreon/core`'s `nativeCompat()` for the
    // full contract.
    if (isNativeCompat(type)) {
      const componentProps = children !== undefined ? { ...propsWithKey, children } : propsWithKey
      return h(type as ComponentFn, componentProps)
    }

    const wrapped = wrapCompatComponent(type)
    const componentProps =
      children !== undefined ? { ...propsWithKey, children } : { ...propsWithKey }

    const parentCtx = _currentCtx
    if (parentCtx && !parentCtx.isPlace) {
      ;(componentProps as Record<symbol, unknown>)[_CHILD_INSTANCE] = resolveChildInstance(
        parentCtx,
        type,
        key ?? null,
      )
    }

    return h(wrapped, componentProps)
  }

  if (typeof type === 'string') blanksOff(type, propsWithKey, /^(?:hidden=$|itemscope=)/i)
  const { ref } = propsWithKey
  if (typeof type === 'string' && typeof ref === 'function') {
    propsWithKey.ref = elementRef(ref, ref as (el: Element | null) => void)
  }
  // DOM element or symbol (Fragment): children go in vnode.children
  const childArray = children === undefined ? [] : Array.isArray(children) ? children : [children]

  return h(type, propsWithKey, ...(childArray as VNodeChild[]))
}

export const jsxs = jsx
export const jsxDEV = jsx
