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
 * The component body runs inside `runUntracked` to prevent signal reads (from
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
import { isNativeCompat } from '@pyreon/core/compat'
import { runUntracked, signal } from '@pyreon/reactivity'
import { _claimContextOwner } from '@pyreon/reactivity/internal'

export { Fragment }

// ─── Render context (used by hooks) ──────────────────────────────────────────

export interface RenderContext {
  hooks: unknown[]
  scheduleRerender: () => void
  /** Effect entries pending execution after render */
  pendingEffects: EffectEntry[]
  /** Layout effect entries pending execution after render */
  pendingLayoutEffects: EffectEntry[]
  /** Set to true when the component is unmounted */
  unmounted: boolean
  /** Callbacks to run on unmount (lifecycle + effect cleanups) */
  unmountCallbacks: (() => void)[]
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
}

export function endRender(): void {
  _currentCtx = null
  _hookIndex = 0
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
  queueMicrotask(() => {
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
  updateScheduled: boolean
  /** The component this slot was created for; another component never reuses it. */
  type: Function
  /** The JSX key it was created with; a different key never reuses it. */
  key: string | number | null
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

    const ctx: RenderContext = existing?.ctx ?? {
      hooks: [],
      scheduleRerender: () => {
        // Will be replaced below after version signal is created
      },
      pendingEffects: [],
      pendingLayoutEffects: [],
      unmounted: false,
      unmountCallbacks: [],
    }

    // When reusing an existing ctx after parent re-render, reset unmounted flag
    // and clear stale unmount callbacks (they belong to the previous mount cycle)
    if (existing) {
      ctx.unmounted = false
      ctx.unmountCallbacks = []
    }

    const version = existing?.version ?? signal(0)

    // Use a shared updateScheduled flag (preserved across parent re-renders)
    let updateScheduled = existing?.updateScheduled ?? false

    ctx.scheduleRerender = () => {
      if (ctx.unmounted || updateScheduled) return
      updateScheduled = true
      queueMicrotask(() => {
        updateScheduled = false
        if (!ctx.unmounted) version.set(version.peek() + 1)
      })
    }

    // Register cleanup when component unmounts
    onUnmount(() => {
      ctx.unmounted = true
      for (const cb of ctx.unmountCallbacks) cb()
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

    // Return reactive accessor — Pyreon's mountChild calls mountReactive
    return () => {
      version() // tracked read — triggers re-execution when state changes
      beginRender(ctx)
      // runUntracked prevents signal reads (from createSignal getters) from
      // being tracked by this accessor — only the version signal should trigger re-renders
      const result = runUntracked(() => (solidComponent as ComponentFn)(cleanProps as Props))
      const layoutEffects = ctx.pendingLayoutEffects
      const effects = ctx.pendingEffects
      endRender()

      runLayoutEffects(layoutEffects)
      scheduleEffects(ctx, effects)

      return result
    }
  }) as unknown as ComponentFn

  // Forward the lazy protocol from a lazy component that reaches this wrapper
  // (e.g. `@pyreon/core`'s own `lazy()` — the compat `lazy()` is marked native
  // and never gets here): `__loading` lets `<Suspense>` pick its fallback,
  // `__load` lets the SSR renderers WAIT for the chunk instead of rendering
  // nothing. Forwarding one without the other half-breaks the protocol.
  for (const key of ['__loading', '__load'] as const) {
    if (key in solidComponent) {
      ;(wrapped as unknown as Record<string, unknown>)[key] = (
        solidComponent as unknown as Record<string, unknown>
      )[key]
    }
  }

  _wrapperCache.set(solidComponent, wrapped)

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
    updateScheduled: false,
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
 * teardown, which unmounts it for real.
 */
function resolveChildInstance(
  parentCtx: RenderContext,
  type: Function,
  key: string | number | null,
): ChildInstance {
  const idx = _hookIndex++
  const existing = parentCtx.hooks[idx] as ChildInstance | null | undefined
  if (existing != null && existing.key === key) {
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

// ─── JSX functions ───────────────────────────────────────────────────────────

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
    if (parentCtx) {
      ;(componentProps as Record<symbol, unknown>)[_CHILD_INSTANCE] = resolveChildInstance(
        parentCtx,
        type,
        key ?? null,
      )
    }

    return h(wrapped, componentProps)
  }

  // DOM element or symbol (Fragment): children go in vnode.children
  const childArray = children === undefined ? [] : Array.isArray(children) ? children : [children]

  return h(type, propsWithKey, ...(childArray as VNodeChild[]))
}

export const jsxs = jsx
export const jsxDEV = jsx
