/**
 * Mount a scenario and drive it.
 *
 * The single seam every runtime verify check sits on. Kept separate from the
 * checks themselves because the awkward parts — capturing an error that is
 * thrown inside an effect rather than returned, tearing down when mounting
 * itself threw — are worth getting right once.
 */
import type { ComponentRef } from '../core'
import { materializeContent } from '../core'
import type { DomEnv } from './dom'

/**
 * The framework instances used to mount.
 *
 * Injected rather than imported, because WHICH instance matters. When
 * components are loaded through Vite, `@pyreon/vite-plugin` sets
 * `ssr.noExternal: [/@pyreon\//]` — deliberately, so a Pyreon app's SSR build
 * processes the framework — which means Vite owns a copy. Mounting a component
 * from that copy with a `mount` from Atlas's own copy puts two instances in one
 * heap: the singleton sentinel throws `Multiple instances of @pyreon/core
 * detected`, and even silenced, context and lifecycle would be split across two
 * module graphs.
 *
 * So the runtime comes from wherever the component came from.
 */
export interface MountRuntime {
  h: (type: unknown, props?: unknown, ...children: unknown[]) => unknown
  mount: (root: unknown, container: Element) => () => void
  registerErrorHandler: (handler: (ctx: unknown) => void) => () => void
  /**
   * Takes the `redirect()` or `notFound()` that nothing in the scenario took.
   * They are answers of a page and no errors, so `registerErrorHandler` never
   * hears of one. Without this a component that shows nothing but a missing
   * page would verify clean: the development overlay in its place is DOM.
   *
   * Absent when the project's `@pyreon/core` cannot build it.
   */
  answerBoundary?: ComponentRef
  /**
   * What to mount for a component of the project. On a compat layer that is the
   * layer's wrapper, in which the hooks of a React component find their state.
   * JSX gets it from the layer, and `h` does not. Without a layer, or for a
   * component marked `nativeCompat`, it is the component itself.
   */
  appComponent?: (component: ComponentRef) => ComponentRef
  /**
   * Live node count of the reactive-devtools graph — FROM THE SAME
   * `@pyreon/reactivity` instance the components run on (a count read off a
   * different instance would measure the wrong graph and always report 0).
   * May be ASYNC: a Vite loader must re-resolve the module PER READ, because a
   * dep re-optimisation mid-scan invalidates the SSR module graph and quietly
   * replaces the instance — a captured reference then reads a dead registry
   * forever (observed: a direct signal registered as 1, the next component
   * load re-optimised, and every later read reported 0).
   * Absent when the registry is unavailable (a production build), in which
   * case the leak check SKIPS with that reason.
   */
  reactiveGraphSize?: () => number | Promise<number>
  /**
   * Force a garbage collection and let deferred reclamation finish. The leak
   * verdict is "nodes created by the scenario stayed in the graph PAST GC" —
   * without a GC hook that claim cannot be made, so the check skips.
   */
  collectGarbage?: () => Promise<void>
  /**
   * Render a vnode to an SSR HTML string, and hydrate one back.
   *
   * BOTH come from the loader's own module graph, for the same reason
   * `reactiveGraphSize` does: the components build their vnodes with the
   * loader's `@pyreon/core`, and a renderer from a second instance is a
   * different program reading the same-shaped data. Fragment survives such a
   * split (its symbol comes from the global registry) but nothing guarantees
   * the rest does, and a parity check that reports a mismatch caused by its
   * OWN instance split is worse than no check at all.
   *
   * Absent when `@pyreon/runtime-server` is not installed — a component
   * library with no SSR story is a legitimate project, so the check SKIPS with
   * that reason rather than failing.
   */
  renderToString?: (root: unknown) => string | Promise<string>
  hydrateRoot?: (container: Element, root: unknown) => () => void
  /**
   * Register a hydration-mismatch collector; returns an unregister function.
   *
   * The runtime already reports every mismatch through this channel — the
   * check subscribes rather than diffing HTML itself, so it sees exactly what
   * a real app's telemetry would see, with the same `type`/`path` detail.
   */
  onHydrationMismatch?: (handler: (ctx: unknown) => void) => () => void
}

/**
 * A best-effort GC hook for the host runtime: Bun's `Bun.gc(true)`, or node's
 * `--expose-gc` global. ONE full sweep, then a macrotask yield.
 *
 * The yield is load-bearing: the framework legitimately defers some reclamation
 * by an event-loop turn, so reading the graph in the same turn as the sweep
 * counts garbage-in-flight as retained. The RETRY for that is the caller's — a
 * settle loop sweeps again when the count is still above its floor, and stops
 * the moment it is not.
 *
 * This used to sweep TWICE per call, which made the retry unconditional: every
 * caller paid a second full collection even when the first had already settled
 * the graph. Measured on `@pyreon/ui-components` (1090 scenarios) the second
 * sweep cost 3.5s of a 9.3s scan for no change in any verdict — the loop
 * already provides the second pass, and only when it is needed.
 *
 * A NURSERY collection (`Bun.gc(false)`) was measured as an alternative and is
 * far worse, not better: it does not run the FinalizationRegistry callbacks the
 * devtools registry drops nodes through, so the settle loop never reaches its
 * floor and burns its full runway on every scenario — 58s against 5.8s for one
 * full sweep. Cheaper per call, ruinous per answer.
 */
export function hostCollectGarbage(): (() => Promise<void>) | undefined {
  const g = globalThis as { Bun?: { gc?: (full: boolean) => unknown }; gc?: () => void }
  const sweep = g.Bun?.gc ? () => g.Bun!.gc!(true) : typeof g.gc === 'function' ? g.gc : undefined
  if (!sweep) return undefined

  return async () => {
    sweep()
    // ONE yield. Two and four were measured and are both slower: the settle
    // loop typically needs a SECOND sweep, and that is real work rather than
    // scheduling lag — extra yields wait for a drain that has already happened.
    await new Promise((r) => setTimeout(r, 0))
  }
}

/**
 * The framework as Atlas itself resolves it.
 *
 * Imported dynamically so a caller that supplies its own runtime never loads a
 * second copy just by importing this module — which is the whole problem above.
 */
export async function defaultRuntime(): Promise<MountRuntime> {
  const [core, dom, reactivity, internal] = await Promise.all([
    import('@pyreon/core'),
    import('@pyreon/runtime-dom'),
    import('@pyreon/reactivity'),
    import('@pyreon/core/internal'),
  ])
  const gc = hostCollectGarbage()
  return {
    h: core.h as MountRuntime['h'],
    mount: dom.mount as unknown as MountRuntime['mount'],
    registerErrorHandler: core.registerErrorHandler as unknown as MountRuntime['registerErrorHandler'],
    ...wireInternal(internal as Record<string, unknown>),
    ...wireReactiveGraph(reactivity as Record<string, unknown>),
    ...(gc ? { collectGarbage: gc } : {}),
  }
}

/** What a `MountRuntime` takes from a loaded `@pyreon/core/internal`, the one of the components. */
export function wireInternal(
  internal: Record<string, unknown> | undefined,
): Pick<MountRuntime, 'answerBoundary' | 'appComponent'> {
  const create = internal?.createErrorBoundary
  const accepts = internal?._isFlowControl
  const appComponent = internal?._appComponent

  return {
    ...(typeof create === 'function' && typeof accepts === 'function'
      ? { answerBoundary: create({ accepts }) as ComponentRef }
      : {}),
    ...(typeof appComponent === 'function'
      ? { appComponent: appComponent as (component: ComponentRef) => ComponentRef }
      : {}),
  }
}

/** The element of a component that the project wrote: a scenario's own, or the `wrapper` around it. */
export function elementOf(
  { h, appComponent }: MountRuntime,
  component: ComponentRef,
  props: Record<string, unknown>,
  ...children: unknown[]
): unknown {
  return h(appComponent ? appComponent(component) : component, props, ...children)
}

/**
 * Wire the reactive-graph reader off a LOADED `@pyreon/reactivity` module —
 * activating the devtools bridge first, because nodes created before
 * attachment are never recorded (reading the graph alone does NOT attach it).
 * Returns `{}` when the module doesn't expose the registry (production build),
 * so spreading the result into a `MountRuntime` is always safe.
 */
export function wireReactiveGraph(
  reactivity: Record<string, unknown>,
): Pick<MountRuntime, 'reactiveGraphSize'> {
  if (typeof reactivity.getReactiveGraph !== 'function') return {}
  return { reactiveGraphSize: () => sizeOfGraph(reactivity) }
}

/**
 * Read the live node count off a `@pyreon/reactivity` module object, activating
 * the devtools bridge first (idempotent — and load-bearing per read: after a
 * module-graph invalidation the FRESH instance arrives unactivated, and nodes
 * created before attachment are never recorded).
 */
export function sizeOfGraph(reactivity: Record<string, unknown>): number {
  const activate = reactivity.activateReactiveDevtools
  if (typeof activate === 'function') activate()
  const getGraph = reactivity.getReactiveGraph as () => { nodes: readonly unknown[] }

  return getGraph().nodes.length
}

/** Elements a user could plausibly click, in document order. */
const INTERACTIVE = 'button,[role="button"],a[href],input,select,textarea,[tabindex]:not([tabindex="-1"])'

export interface MountedScenario {
  container: Element
  /** Errors seen so far — from mounting, from an effect, or from a handler. */
  readonly errors: readonly string[]
  /** Clickable elements currently in the tree. */
  interactives(): Element[]
  /**
   * Did the mount produce anything — an element, or non-whitespace text?
   *
   * The verify pipeline's checks were all TRUE of an empty container:
   * "mounts, clicks and unmounts without throwing" and "SSR agrees with the
   * client" hold for `null` exactly as well as for a rendered component,
   * which is how 1,090 scenarios verified while 24 components rendered
   * nothing at all. This is the fact that separates the two.
   */
  rendered(): boolean
  /** Dispatch a real bubbling click, so delegated handlers actually run. */
  click(el: Element): void
  dispose(): void
}

/**
 * Render a thrown value as a finding.
 *
 * Three shapes arrive here, and only one of them is a plain `Error`: the
 * framework hands its handlers an `ErrorContext` (`{ error, component, phase }`)
 * rather than the error itself, and the DOM reports an uncaught listener
 * exception as an `ErrorEvent`. An earlier cut stringified all three and
 * produced `threw while mounted: [object Object]` — a finding that names
 * nothing is barely better than no finding at all.
 */
function describe(err: unknown): string {
  if (err instanceof Error) return err.message
  if (err && typeof err === 'object') {
    const ctx = err as { error?: unknown; message?: unknown; component?: unknown; phase?: unknown }
    const inner = ctx.error !== undefined ? describe(ctx.error) : undefined
    const message = inner ?? (typeof ctx.message === 'string' ? ctx.message : undefined)
    if (message !== undefined) {
      const where = [ctx.component, ctx.phase].filter((p) => typeof p === 'string').join(' ')
      return where ? `${message} (${where})` : message
    }
  }

  return String(err)
}

/**
 * Mount `component` with `args`.
 *
 * Never throws: a component that blows up on mount is the most interesting
 * thing a verify check can find, so it is returned as an error rather than
 * propagated. The container is still returned (empty) so teardown is uniform —
 * a failed mount that leaks its delegation root would poison the next scenario
 * in the same process.
 */
export function mountScenario(
  env: DomEnv,
  runtime: MountRuntime,
  component: ComponentRef,
  args: Record<string, unknown>,
  /** Providers to wrap the scenario in — see `MountPluginOptions.wrapper`. */
  wrapper?: ComponentRef,
): MountedScenario {
  const doc = env.document
  const container = doc.createElement('div')
  doc.body.appendChild(container)
  // A Portal mounts OUTSIDE the container (`document.body` is the usual
  // target) — real DOM, just not in the slot. Anything the body gains beyond
  // the container counts as rendered.
  const bodyBefore = doc.body.childElementCount

  const errors: string[] = []
  // Two capture paths, because a component has two ways to throw where the
  // caller never sees it.
  //
  //   1. Inside an effect or a component body: the framework routes it to the
  //      registered error handlers rather than letting it propagate.
  //   2. Inside an event listener: the DOM specifies that an uncaught listener
  //      exception is REPORTED, not rethrown — `dispatchEvent` returns
  //      normally and the error surfaces as a window `error` event.
  //
  // With only a `try { mount() }`, both classes verify clean.
  //
  // An error in an effect or a binding that no handler of the page takes comes on both
  // paths where the DOM has `reportError`: as the window event first, and right after
  // it here. The second one knows the phase, so it replaces the first.
  let onWindow: { error: unknown; at: number } | undefined
  const unregister = runtime.registerErrorHandler((ctx) => {
    if (onWindow && onWindow.error === (ctx as { error?: unknown }).error) errors.splice(onWindow.at, 1)
    onWindow = undefined
    errors.push(describe(ctx))
  })
  const view = (doc as { defaultView?: EventTarget | null }).defaultView ?? null
  const onWindowError = (event: Event) => {
    onWindow = { error: (event as { error?: unknown }).error, at: errors.length }
    errors.push(describe(event as unknown as { error?: unknown; message?: unknown }))
  }
  view?.addEventListener('error', onWindowError)

  let unmount: (() => void) | undefined
  try {
    // Seeded content rides in `args` as JSON (a string label, or the layout
    // blocks marker) and becomes REST children here — the same materialization
    // the generated workbench render performs, so the canvas shows what was
    // verified.
    const { props, children } = materializeContent(args, runtime.h)
    const tree = elementOf(runtime, component, props, ...children)
    // The wrapper receives the scenario as `children`, so a project's existing
    // provider component works unchanged — no Atlas-specific contract to learn.
    // The scenario sits in a SLOT of its own, so `rendered()` can ask what the
    // component produced rather than what the container holds — a wrapper
    // (`<PyreonUI>` renders a `display: contents` div) would otherwise count
    // as the component's output, and every empty render would read as DOM.
    const slot = runtime.h('div', { 'data-atlas-scenario': '' }, tree)
    const content = wrapper ? elementOf(runtime, wrapper, { children: slot }) : slot
    // Outermost, so a boundary of the component or of the wrapper takes its own first.
    const fallback = (answer: unknown): null => {
      errors.push(describe(answer))

      return null
    }
    const root = runtime.answerBoundary ? runtime.h(runtime.answerBoundary, { fallback }, content) : content
    unmount = runtime.mount(root, container)
  } catch (err) {
    errors.push(describe(err))
  }

  let disposed = false

  return {
    container,
    errors,
    interactives: () => [...container.querySelectorAll(INTERACTIVE)],
    rendered: () => {
      const slot = container.querySelector('[data-atlas-scenario]') ?? container
      return (
        slot.childElementCount > 0 ||
        (slot.textContent ?? '').trim().length > 0 ||
        doc.body.childElementCount > bodyBefore
      )
    },
    click(el) {
      try {
        // A constructed, bubbling MouseEvent — not `el.click()` — because
        // Pyreon delegates: the handler lives on the mount root as an expando
        // and only runs for an event that actually bubbles up to it.
        const MouseEventCtor = (globalThis as { MouseEvent?: typeof MouseEvent }).MouseEvent
        const event = MouseEventCtor
          ? new MouseEventCtor('click', { bubbles: true, cancelable: true })
          : new Event('click', { bubbles: true, cancelable: true })
        el.dispatchEvent(event)
      } catch (err) {
        errors.push(describe(err))
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      try {
        unmount?.()
      } catch (err) {
        errors.push(describe(err))
      }
      unregister()
      view?.removeEventListener('error', onWindowError)
      container.remove()
    },
  }
}

/**
 * Click every interactive element once.
 *
 * Re-reads the list each round because a click can change the tree, and stops
 * after `limit` so a component that mounts a new button per click cannot spin
 * forever. Returns how many clicks were delivered — the mount check reports a
 * zero-click run as a pass WITH a finding saying so (mount + unmount without
 * throwing is its core claim; the count keeps the verdict from implying
 * exercise that never happened).
 */
export function driveInteractions(scenario: MountedScenario, limit = 12): number {
  const seen = new Set<Element>()
  let clicks = 0
  for (let round = 0; round < limit; round++) {
    const next = scenario.interactives().find((el) => !seen.has(el))
    if (!next) break
    seen.add(next)
    scenario.click(next)
    clicks++
  }

  return clicks
}
