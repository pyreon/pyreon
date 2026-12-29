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
import { Fragment, h, onUnmount, reportError } from '@pyreon/core'
import { _compatProps, _compatRuns, _setAppComponent, createRerender, elementRef, isNativeCompat } from '@pyreon/core/compat'
import { _isFlowControl } from '@pyreon/core/internal'
import { getContextOwner, runUntracked, runWithContextOwner, signal } from '@pyreon/reactivity'
import { _disposeAll, _requestOwner } from '@pyreon/reactivity/internal'
import { trackVisitorChanges } from '@pyreon/runtime-dom'
import { capturesErrors, type ErrorCapturedHook, guardedHook, isStopped, raise } from './errors'
import { Provided, type Provisions } from './provided'
import type { Home } from './reactive'

export { Fragment }

// What a visitor typed before the page was hydrated stays. The compiler writes this call for a module with a field, and
// it does not see an app in Vue mode. Here, because every element comes by: also in a Zero app, an island and a built library.
trackVisitorChanges()

// ─── Render context (used by hooks) ──────────────────────────────────────────

export interface RenderContext {
  hooks: unknown[]
  scheduleRerender: () => void
  /** Whose state the objects are that the component makes reactive. */
  home?: Home
  /** Effect entries pending execution after render */
  pendingEffects: EffectEntry[]
  /** Layout effect entries pending execution after render */
  pendingLayoutEffects: EffectEntry[]
  /** The page has shown it: a render from now on is an update. */
  isMounted?: boolean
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
  /** What the component gave to `provide()`, for what it renders. */
  provided?: Provisions
  /** Its `onBeforeUpdate()` callbacks. */
  beforeUpdate?: (() => void)[]
  /** Its `onErrorCaptured()` callbacks. */
  captured?: ErrorCapturedHook[]
  /** `setup()` is running: an error comes from it, not from the render function. */
  inSetup?: boolean
  /** What a server render waits for before it renders the component (`onServerPrefetch`). */
  prefetches?: (() => unknown)[]
  /** The render function `setup()` returned, when it has to wait for `prefetches`. */
  renderLater?: () => VNodeChild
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

export function beginRender(ctx: RenderContext, firstHook = 0): void {
  _currentCtx = ctx
  _hookIndex = firstHook
  ctx.pendingEffects = []
  ctx.pendingLayoutEffects = []
}

export function endRender(): void {
  _currentCtx = null
  _hookIndex = 0
}

/**
 * Runs `fn`, a part of a component that is not its body: a watcher or the
 * getter of a `computed`. It runs at other times than the body, so what it
 * makes takes no hook slots there: they would be those of the refs after it at
 * the next render.
 */
export function runPart<T>(fn: () => T): T {
  const ctx = _currentCtx
  if (ctx === null) return fn()
  const { hooks } = ctx
  const next = _hookIndex
  ctx.hooks = []
  _hookIndex = 0
  try {
    return fn()
  } finally {
    ctx.hooks = hooks
    _hookIndex = next
  }
}

// ─── Effect runners ──────────────────────────────────────────────────────────

/** Run them all: one that throws is logged and never stops the rest, as in Vue. */
function runEffects(ctx: RenderContext, entries: EffectEntry[]): void {
  const run = (entry: EffectEntry): void => {
    if (ctx.unmounted) return
    entry.cleanup?.()
    const cleanup = entry.fn()
    entry.cleanup = typeof cleanup === 'function' ? cleanup : undefined
  }
  _disposeAll(entries.map((entry) => () => run(entry)))
}

function scheduleEffects(
  ctx: RenderContext,
  entries: EffectEntry[],
  owner: ReturnType<typeof getContextOwner>,
): void {
  if (entries.length === 0) return
  queueMicrotask(() => runWithContextOwner(owner, () => runEffects(ctx, entries)))
}

// ─── Server prefetch ─────────────────────────────────────────────────────────

async function runPrefetch(prefetch: () => unknown, component: string): Promise<void> {
  try {
    await prefetch()
  } catch (error) {
    if (!_isFlowControl(error) && !isStopped(error, 'serverPrefetch hook')) {
      console.error(`[Pyreon] onServerPrefetch() failed in <${component}>, which renders without that data:`, error)
      reportError({ component, phase: 'setup', error, timestamp: Date.now() })
    }
    throw error
  }
}

/**
 * Start all of them together and wait until each has ended or one has failed,
 * as Vue does. A failure is reported and the component renders without its
 * data; a `redirect()` or `notFound()` is an answer, so it goes on.
 */
async function runPrefetches(prefetches: (() => unknown)[], component: string): Promise<void> {
  try {
    await Promise.all(prefetches.map((prefetch) => runPrefetch(prefetch, component)))
  } catch (error) {
    if (_isFlowControl(error)) throw error
  }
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
    let inBeforeUpdate = false
    const rerender = createRerender(ctx, vueComponent, () => version.set(version.peek() + 1))

    ctx.scheduleRerender = () => {
      // What `setup()` and `onBeforeUpdate()` write is there for the render that follows them
      if (!ctx.inSetup && !inBeforeUpdate) rerender()
    }

    // The hooks run with the owner of `setup()`, so `inject()` finds in them what it finds there.
    const owner = getContextOwner()

    // Register cleanup when component unmounts
    onUnmount(() => {
      ctx.unmounted = true
      runWithContextOwner(owner, () => _disposeAll(ctx.unmountCallbacks))
    })

    const body = () => (vueComponent as ComponentFn)(props)

    const runBeforeUpdate = (): void => {
      const { beforeUpdate } = ctx
      if (!beforeUpdate || !ctx.isMounted) return
      inBeforeUpdate = true
      runUntracked(() => _disposeAll(beforeUpdate))
      inBeforeUpdate = false
    }

    const render = (fn: () => VNodeChild, firstHook?: number): VNodeChild => {
      beginRender(ctx, firstHook)
      let result: VNodeChild
      try {
        // runUntracked prevents .value signal reads from being tracked by the accessor —
        // only the version signal should trigger re-renders
        result = runUntracked(fn)
      } catch (error) {
        endRender()
        const from = ctx.inSetup ? 'setup function' : 'render function'
        ctx.inSetup = false
        // Stopped: it shows nothing and stays, so its next render can succeed
        result = raise(error, from)
      } finally {
        endRender()
      }

      return ctx.provided ? h(Provided, { values: ctx.provided }, result) : result
    }

    const start = _compatRuns(ctx, vueComponent, () => render(body))

    // Return reactive accessor — Pyreon's mountChild calls mountReactive
    return () => {
      version() // tracked read — triggers re-execution when state changes
      runBeforeUpdate()
      let run = start()
      if (run.failed) return run.show()

      // A server render mounts nothing: no `onMounted`, as in Vue. The
      // watchers follow their own rule (`startWatcher`).
      if (_requestOwner()) {
        if (!ctx.prefetches) return run.show()

        return runPrefetches(ctx.prefetches, vueComponent.name || 'Anonymous').then(() => {
          const { renderLater } = ctx
          if (renderLater) run.content = render(renderLater, ctx.hooks.length)
          else {
            // The whole body runs again, so what it has set up would be there twice
            run.drop()
            run = start()
          }

          return run.show()
        }) as unknown as VNodeChild
      }

      ctx.isMounted = true
      const { pendingLayoutEffects, pendingEffects } = ctx
      if (pendingLayoutEffects.length > 0) runEffects(ctx, pendingLayoutEffects)
      scheduleEffects(ctx, pendingEffects, owner)

      return run.show()
    }
  }) as unknown as ComponentFn

  _wrapperCache.set(vueComponent, wrapped)
  // A wrapper that comes back (a `lazy()` given to a route) is not wrapped again.
  _wrapperCache.set(wrapped, wrapped)

  return wrapped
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
_setAppComponent('vue', toCompatComponent)

// ─── JSX functions ───────────────────────────────────────────────────────────

/** An error in an event handler goes to the components above the one that renders the element. */
function guardHandlers(props: Props): void {
  for (const name in props) {
    const handler = props[name]
    if (name.startsWith('on') && typeof handler === 'function') {
      props[name] = guardedHook('native event handler', handler as (event: Event) => unknown)
    }
  }
}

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

  // DOM element: a Vue ref ({ value }) becomes a function ref for the runtime
  if (typeof type === 'string' && propsWithKey.ref != null) {
    const r = propsWithKey.ref
    if (
      typeof r === 'object' &&
      r !== null &&
      (r as Record<symbol, unknown>)[Symbol.for('__v_isRef')] === true
    ) {
      const vueRef = r as { value: unknown }
      propsWithKey.ref = elementRef(vueRef, (el) => {
        vueRef.value = el
      })
    } else if (typeof r === 'function') {
      propsWithKey.ref = elementRef(r, r as (el: Element | null) => unknown)
    }
  }

  if (capturesErrors && _currentCtx && typeof type === 'string') guardHandlers(propsWithKey)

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
