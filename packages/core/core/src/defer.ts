import { _appComponent } from './app-component'
import { effect, signal } from '@pyreon/reactivity'
import { nearestErrorBoundary } from './component'
import { Fragment, h } from './h'
import { onMount, onUnmount } from './lifecycle'
import { reportError } from './telemetry'
import { createRef } from './ref'
import type { ComponentFn, VNode, VNodeChild, VNodeChildAccessor } from './types'

// Dev-mode gate (bundler-agnostic, see pyreon/no-process-dev-gate).
/**
 * Module shape `<Defer>` accepts from `chunk()`. Mirrors `lazy()`'s
 * contract — either an ES module with `default` export, OR a raw
 * `ComponentFn` returned directly (rare; covers re-export patterns).
 */
type ChunkResult<P extends object> = { default: ComponentFn<P> } | ComponentFn<P>

/**
 * Trigger discriminant. Exactly ONE shape is provided:
 *   - `when={open}` / `when={() => open()}` — load when the condition becomes truthy
 *   - `on="visible"`         — load when the wrapper enters the viewport
 *   - `on="idle"`            — load during browser idle time
 *
 * `when` accepts a value OR an accessor, exactly like `<Show when>`: the
 * compiler turns `when={open}` (a component-local signal or computed) and
 * `when={open()}` into a reactive prop that already READS the value, so
 * `props.when` is the boolean, not a function (#4830).
 */
type DeferTrigger = { when: unknown | (() => unknown) } | { on: 'visible' | 'idle' }

/**
 * Set up the `on="idle"` trigger. Returns a teardown function the
 * caller must invoke on unmount. Browser-API access is gated by
 * `typeof` checks so SSR / jsdom environments fall back to a
 * `setTimeout(1)` shim. Extracted as a standalone helper so it's
 * directly testable without going through `onMount` (core tests
 * don't run in happy-dom; runtime-dom is where the lifecycle hooks
 * live).
 *
 * @internal Exported for tests; not part of the stable public API.
 */
export function _setupIdleTrigger(startLoad: () => void): () => void {
  const ric = (
    globalThis as { requestIdleCallback?: (cb: () => void) => number }
  ).requestIdleCallback
  const cic = (
    globalThis as { cancelIdleCallback?: (id: number) => void }
  ).cancelIdleCallback
  if (typeof ric === 'function') {
    const id = ric(startLoad)
    return () => cic?.(id)
  }
  const t = setTimeout(startLoad, 1)
  return () => clearTimeout(t)
}

/**
 * Set up the `on="visible"` trigger. Observes `el` via an
 * `IntersectionObserver` and fires `startLoad` once on the first
 * intersection. If `IntersectionObserver` is unavailable (jsdom)
 * or `el` is null (SSR), falls back to loading immediately.
 *
 * Returns a teardown function — call to disconnect the observer.
 *
 * @internal Exported for tests; not part of the stable public API.
 */
export function _setupVisibleTrigger(
  el: HTMLElement | null,
  startLoad: () => void,
  rootMargin: string,
): () => void {
  if (!el || typeof IntersectionObserver === 'undefined') {
    // Observer unavailable or no DOM target — load eagerly so the
    // user still sees the component in environments where the
    // viewport-detection mechanism can't run.
    startLoad()
    return () => {}
  }
  // The observer path requires a DOM `IntersectionObserver`, absent in
  // the Node test env — it's exercised by `@pyreon/runtime-dom`'s Defer
  // mount tests (real browser) where the observer + a live element exist.
  /* v8 ignore start */
  const obs = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        startLoad()
        obs.disconnect()
      }
    },
    { rootMargin },
  )
  obs.observe(el)
  return () => obs.disconnect()
  /* v8 ignore stop */
}

export type DeferProps<P extends object> = DeferTrigger & {
  /**
   * Dynamic import to lazy-load. The literal `import('./X')` is what
   * Rolldown / Vite see when emitting chunks — using a variable here
   * defeats code splitting.
   *
   * Typed as optional ONLY because the compiler-driven inline form
   * (`<Defer when={x}><Modal /></Defer>`) doesn't include a `chunk`
   * prop at source level — `@pyreon/compiler`'s `transformDeferInline`
   * synthesizes it before runtime. Authors using the explicit form
   * must pass `chunk` — runtime throws a clear dev-mode error when
   * the trigger fires and `chunk` is missing.
   */
  chunk?: () => Promise<ChunkResult<P>>
  /**
   * Children accept TWO shapes:
   *   1. Render-prop `(Component) => VNodeChild` — the explicit form.
   *      Receives the loaded component, lets the author pass props.
   *   2. Inline JSX (`<Defer when={x}><Modal /></Defer>`) — the compiler-
   *      driven form. The compiler extracts the subtree into a chunk
   *      and rewrites this to the render-prop form before runtime.
   *
   * Type widening is necessary because TypeScript checks the raw source
   * BEFORE the compiler pass runs — both shapes must typecheck.
   */
  children?: ((Component: ComponentFn<P>) => VNodeChild) | VNodeChild
  /** Shown while the chunk is loading. Default: `null`. */
  fallback?: VNodeChild
  /**
   * IntersectionObserver `rootMargin` for `on="visible"` mode. Default
   * `'200px'` — start loading the chunk before the wrapper is fully in
   * view so it's typically ready by the time the user scrolls to it.
   */
  rootMargin?: string
}

/**
 * Lazy-load a chunk when a trigger condition is met.
 *
 * Three trigger modes:
 *   - `when={() => signal()}` — load when condition flips truthy (modal pattern)
 *   - `on="visible"`         — load when the wrapper scrolls into view
 *   - `on="idle"`            — load during browser idle time
 *
 * The chunk fetch is fired exactly once per `Defer` instance — repeated
 * trigger firings after the chunk loads are no-ops.
 *
 * @example
 * // Signal-driven (modal):
 * <Defer chunk={() => import('./ConfirmDeleteModal')} when={open}>
 *   {Modal => <Modal onClose={() => setOpen(false)} />}
 * </Defer>
 *
 * @example
 * // Viewport-driven (below-fold):
 * <Defer chunk={() => import('./Comments')} on="visible">
 *   {Comments => <Comments postId={id} />}
 * </Defer>
 *
 * @example
 * // Idle-driven (non-critical):
 * <Defer chunk={() => import('./Analytics')} on="idle">
 *   {Dashboard => <Dashboard />}
 * </Defer>
 */
export function Defer<P extends object>(props: DeferProps<P>): VNode {
  const Loaded = signal<ComponentFn<P> | null>(null)
  const Failed = signal(false)
  // Module-scope flag prevents repeat fetches when the trigger condition
  // oscillates (e.g. modal opens / closes / opens again). The chunk only
  // loads once per Defer mount.
  let loadStarted = false
  // The `<ErrorBoundary>` this Defer sits in, captured now: a chunk rejects
  // AFTER mount, when the owner chain is no longer current, so a dispatch at
  // that point could not find the boundary (#4831).
  const boundary = nearestErrorBoundary()
  let unmounted = false
  // Only a Defer inside a boundary needs to know it unmounted (a late rejection
  // must not flip a boundary that is still mounted); the rest register nothing.
  if (boundary !== null) {
    onUnmount(() => {
      unmounted = true
    })
  }

  // A failed load goes to the enclosing boundary like any other render error
  // (the boundary reports it). Without one it is handled like an uncaught
  // render error: reported to telemetry, logged in development, and the slot
  // renders nothing. It used to be rethrown from the render accessor, a
  // reactive re-run no boundary can see.
  const fail = (err: Error): void => {
    if (unmounted || boundary?.(err)) return
    reportError({ component: 'Defer', phase: 'render', error: err, timestamp: Date.now() })
    if (process.env.NODE_ENV !== 'production') {
      // oxlint-disable-next-line no-console
      console.error(
        '[Pyreon] <Defer> failed to load and no <ErrorBoundary> encloses it, so nothing is ' +
          'rendered. Wrap the <Defer> in an <ErrorBoundary> to show a fallback:',
        err,
      )
    }
    Failed.set(true)
  }

  const startLoad = (): void => {
    // Defensive double-guard: the `when` effect already gates on `!loadStarted`
    // and the idle/visible triggers fire once, so this early-return is only a
    // belt-and-suspenders guard against a future trigger calling twice.
    /* v8 ignore next */
    if (loadStarted) return
    loadStarted = true
    if (!props.chunk) {
      // Missing chunk = either the user is hand-writing the inline form
      // without the compiler pass running, or they wrote the explicit
      // form and forgot to pass chunk. Either way, error early with an
      // actionable message instead of crashing later inside the `.then`.
      const err = new Error(
        '[Pyreon] <Defer> has no `chunk` prop. Either pass `chunk={() => import("...")}` ' +
          '(explicit form), or use the inline form `<Defer when={...}><Component /></Defer>` ' +
          'with `@pyreon/vite-plugin` enabled — the compiler rewrites inline JSX to ' +
          'an explicit chunk-prop call.',
      )
      fail(err)
      return
    }
    props
      .chunk()
      .then((mod) => {
        // Accept both ES-module-default and bare ComponentFn shapes.
        const Comp =
          typeof mod === 'function'
            ? mod
            : (mod as { default: ComponentFn<P> }).default
        if (process.env.NODE_ENV !== 'production' && typeof Comp !== 'function') {
          // oxlint-disable-next-line no-console
          console.warn(
            '[Pyreon] <Defer> chunk() resolved without a default-exported component. Make sure your module exports default.',
          )
          return
        }
        Loaded.set(Comp)
      })
      .catch((err) => {
        fail(err instanceof Error ? err : new Error(String(err)))
      })
  }

  // Trigger wiring — exactly one branch fires per instance.
  if ('when' in props) {
    // Signal-driven. Subscribe to the accessor; load when it transitions
    // to truthy. Repeat truthy emissions are no-ops via `loadStarted`.
    effect(() => {
      const when = props.when
      if ((typeof when === 'function' ? (when as () => unknown)() : when) && !loadStarted) startLoad()
    })
  } else if (props.on === 'idle') {
    // Idle-driven. Delegated to `_setupIdleTrigger` so the browser-API
    // branching is testable as a pure function. Wrapped in onMount so
    // SSR / non-browser environments don't fire the callback at all.
    // The onMount arrow fires only inside a renderer mount (not a bare
    // `Defer()` call) — `_setupIdleTrigger` itself is unit-tested directly.
    /* v8 ignore next */
    onMount(() => _setupIdleTrigger(startLoad))
  }
  // Note: `on === 'visible'` is wired below alongside the wrapper element
  // because it needs a DOM target to observe.

  // Inline accessor — type annotation deliberately omitted so the
  // inferred return type narrows to `VNodeChildAtom | VNodeChildAtom[]`
  // (what `h()`'s rest-args expect). Annotating as `VNodeChild` widens
  // to include `VNodeChildAccessor`, which can't be returned from another
  // accessor.
  const renderContent = () => {
    if (Failed()) return null
    const Comp = Loaded()
    if (!Comp) return props.fallback ?? null
    // `children` is widened to `VNodeChild | render-prop` so the compiler-driven
    // inline form typechecks at source level. At RUNTIME it is always undefined
    // OR the render-prop — the compiler rewrites the inline form's JSX children
    // before this runs. A non-function children means the compiler pass didn't
    // run (e.g. tests through a bundler without `@pyreon/vite-plugin`), so render
    // `<Comp />` with no props as a best-effort fallback.
    const ch = props.children
    if (typeof ch === 'function') return ch(Comp)
    return h(_appComponent(Comp as ComponentFn), {})
  }

  if ('on' in props && props.on === 'visible') {
    // Visible-mode needs a DOM target for IntersectionObserver. A
    // wrapper `<div data-pyreon-defer="visible">` carries the ref and
    // styles `display: contents` so it's transparent to layout (the
    // fallback / loaded component render as direct children of Defer's
    // parent).
    const containerRef = createRef<HTMLElement>()
    // Visible-mode trigger is wired via `_setupVisibleTrigger` so the
    // observer-construction + intersection-detection logic is
    // independently testable. onMount keeps the browser-API access
    // out of the SSR path. The arrow fires only inside a renderer mount
    // — `_setupVisibleTrigger` itself is unit-tested directly.
    /* v8 ignore start */
    onMount(() =>
      _setupVisibleTrigger(
        containerRef.current,
        startLoad,
        props.rootMargin ?? '200px',
      ),
    )
    /* v8 ignore stop */
    // Cast to VNodeChildAccessor — the inferred return type is the broader
    // `VNodeChild` because `props.children` may return any VNodeChild. The
    // runtime unwraps nested accessors via the same mountChild path that handles
    // <Show>'s thunk shape; the type system doesn't model the unwrap.
    return h(
      'div',
      {
        'data-pyreon-defer': 'visible',
        ref: containerRef,
        style: 'display: contents',
      },
      renderContent as VNodeChildAccessor,
    )
  }

  return h(Fragment, null, renderContent as VNodeChildAccessor)
}
