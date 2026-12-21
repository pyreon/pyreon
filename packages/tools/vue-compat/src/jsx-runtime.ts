/**
 * Compat JSX runtime for Vue compatibility mode.
 *
 * When `jsxImportSource` is redirected to `@pyreon/vue-compat` (via the vite
 * plugin's `compat: "vue"` option), OXC rewrites JSX to import from this file.
 *
 * For component VNodes, we wrap the component function so it returns a reactive
 * accessor — enabling Vue-style re-renders on state change while Pyreon's
 * existing renderer handles all DOM work.
 *
 * Key difference from react/preact compat: the component body runs inside
 * `runUntracked` to prevent `.value` reads (which access underlying signals)
 * from being tracked by the reactive accessor. Only the version signal
 * triggers re-renders.
 */

import type { ComponentFn, Props, VNode, VNodeChild } from '@pyreon/core'
import { Fragment, h, onUnmount } from '@pyreon/core'
import { _compatProps, isNativeCompat } from '@pyreon/core/compat'
import { runUntracked, signal } from '@pyreon/reactivity'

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
  /**
   * The props object the wrapped component was invoked with. Read by
   * `getCurrentInstance()` / `useSlots()` / `useAttrs()` to derive slots
   * + attrs. Set by the wrapper before each render.
   */
  _props?: Record<string, unknown>
  /**
   * Names of props declared via `defineComponent({ props })`. Set by
   * `defineComponent` so `useAttrs()` / `getCurrentInstance().attrs` can
   * compute the Vue declared-vs-fallthrough split. Undefined when the
   * component didn't declare props (then attrs = the full props object).
   */
  _declaredProps?: string[]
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

// ─── Component wrapping ──────────────────────────────────────────────────────

const _wrapperCache = new WeakMap<Function, ComponentFn>()

function wrapCompatComponent(vueComponent: Function): ComponentFn {
  let wrapped = _wrapperCache.get(vueComponent)
  if (wrapped) return wrapped

  // The wrapper returns a reactive accessor (() => VNodeChild) which Pyreon's
  // mountChild treats as a reactive expression via mountReactive.
  wrapped = ((props: Props) => {
    // Third-party compat code may call props.hasOwnProperty — give the
    // (possibly null-prototype) Pyreon props object a normal prototype.
    props = _compatProps(props)
    const ctx: RenderContext = {
      hooks: [],
      scheduleRerender: () => {
        // Will be replaced below after version signal is created
      },
      pendingEffects: [],
      pendingLayoutEffects: [],
      unmounted: false,
      unmountCallbacks: [],
      _props: props as Record<string, unknown>,
    }

    const version = signal(0)
    let updateScheduled = false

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

    // Return reactive accessor — Pyreon's mountChild calls mountReactive
    return () => {
      version() // tracked read — triggers re-execution when state changes
      beginRender(ctx)
      // runUntracked prevents .value signal reads from being tracked by this accessor —
      // only the version signal should trigger re-renders
      const result = runUntracked(() => (vueComponent as ComponentFn)(props))
      const layoutEffects = ctx.pendingLayoutEffects
      const effects = ctx.pendingEffects
      endRender()

      runLayoutEffects(layoutEffects)
      scheduleEffects(ctx, effects)

      return result
    }
  }) as unknown as ComponentFn

  _wrapperCache.set(vueComponent, wrapped)
  return wrapped
}

/**
 * The component a compat `lazy()` should mount once its chunk resolves: the
 * compat wrapper for a framework-style component (so hooks run inside a render
 * frame), or the component itself when it is marked `nativeCompat`. Exactly
 * the choice `jsx()` makes — a lazy's loaded component must get the same
 * treatment it would have got written as JSX, or its hooks throw
 * "Hook called outside of a component render".
 */
export function toCompatComponent<P extends object>(component: ComponentFn<P>): ComponentFn<P> {
  return isNativeCompat(component)
    ? component
    : (wrapCompatComponent(component) as unknown as ComponentFn<P>)
}

// ─── JSX functions ───────────────────────────────────────────────────────────

/**
 * A component with typed props takes exactly those props, as core's `h()`
 * does: a `ComponentFn` (`Props`) signature alone rejected every component
 * whose props have a required field.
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
    const componentProps = children !== undefined ? { ...propsWithKey, children } : propsWithKey
    // Native Pyreon framework components (context Provider, RouterView,
    // QueryClientProvider, etc.) skip compat wrapping — they manage their
    // own reactivity via signals + Pyreon's lifecycle, and wrapping them
    // would run their setup body inside the compat layer's render context
    // instead of Pyreon's, breaking `provide()` / `onMount()` / `onUnmount()`.
    // See `@pyreon/core`'s `nativeCompat()` for the contract.
    if (isNativeCompat(type)) {
      return h(type as ComponentFn, componentProps)
    }
    // Wrap Vue-style component for re-render support
    const wrapped = wrapCompatComponent(type)
    return h(wrapped, componentProps)
  }

  // DOM element: convert Vue ref ({ value }) to callback ref for Pyreon's runtime-dom
  if (typeof type === 'string' && propsWithKey.ref != null) {
    const r = propsWithKey.ref
    if (
      typeof r === 'object' &&
      r !== null &&
      (r as Record<symbol, unknown>)[Symbol.for('__v_isRef')] === true
    ) {
      const vueRef = r as { value: unknown }
      propsWithKey.ref = (el: Element | null) => {
        vueRef.value = el
      }
    }
  }

  // DOM element or symbol (Fragment): children go in vnode.children
  const childArray = children === undefined ? [] : Array.isArray(children) ? children : [children]

  return h(type, propsWithKey, ...(childArray as VNodeChild[]))
}

export const jsxs = jsx

/**
 * The layer's element factory (``h``) — routed through {@link jsx} so a
 * component built with it gets exactly what a JSX-written one gets: the compat
 * wrapper (hooks run inside a render frame, state changes re-render), or the
 * component itself when it is marked `nativeCompat`. Handing a user component
 * to core's `h()` directly skipped the wrapper, so its hooks threw
 * "Hook called outside of a component render" or it never re-rendered.
 * `key` in `props` is passed as the key, and positional `children` win over
 * `props.children`, as in Vue.
 */
export function createElement<P extends object>(
  type: ComponentFn<P>,
  props: (P & { key?: string | number | null }) | null,
  ...children: VNodeChild[]
): VNode
export function createElement(
  type: string | ComponentFn | symbol,
  props?: (Props & { key?: string | number | null }) | null,
  ...children: VNodeChild[]
): VNode
export function createElement(
  type: string | ComponentFn | symbol,
  props?: (Props & { key?: string | number | null }) | null,
  ...children: VNodeChild[]
): VNode {
  const { key, ...rest } = (props ?? {}) as Props & { key?: string | number | null }
  const merged = rest as Props & { children?: VNodeChild | VNodeChild[] }
  if (children.length > 0) merged.children = children.length === 1 ? children[0] : children
  return jsx(type, merged, key ?? null)
}
export const jsxDEV = jsx
