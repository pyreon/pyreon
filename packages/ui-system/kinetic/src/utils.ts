import type { Ref, VNode } from '@pyreon/core'
import { normalizeStyleValue, toKebabCase } from '@pyreon/core'
import { runUntracked } from '@pyreon/reactivity'
import { SizedMap } from '@pyreon/sized-map'
import type { CSSProperties } from './types'
import { isNativeItem, isVNodeLike, wrapNativeItem } from './child-shape'

// FIFO-bounded class-string split cache. Class C leak prevention: the
// pre-#PR shape was an unbounded Map keyed by className strings — every
// unique input held a parsed result forever. Real-app inputs are
// finite (user-config kinetic classes are stable per definition), but
// HMR cycles, dynamic theme generation, and A/B-tested variants can
// produce unbounded growth. Cap matches @pyreon/styler's classCache.
//
// SizedMap in FIFO mode (default) — get() does NOT touch ordering;
// eviction happens inside set() on overflow.
const splitCache = new SizedMap<string, string[]>({ maxEntries: 128 })

const splitClasses = (classes: string): string[] => {
  let cached = splitCache.get(classes)
  if (!cached) {
    cached = classes.split(/\s+/).filter(Boolean)
    splitCache.set(classes, cached)
  }

  return cached
}

/**
 * The two owners of an element's class and style, recorded while kinetic keeps
 * the user's reactive `class` / `style` live on it (`liveDecorationRef`, #5197).
 * `user` is the user's class tokens now, `kin` the tokens kinetic has added and
 * not removed, `owned` every style property kinetic has written (kebab-case).
 * A token either side still holds stays on the element; a property kinetic
 * owns keeps kinetic's value. Keyed weakly and deleted when the tracker stops.
 */
export interface Layers {
  readonly user: Set<string>
  readonly kin: Set<string>
  readonly owned: Set<string>
}
export const layers = new WeakMap<HTMLElement, Layers>()

/** Adds space-separated CSS classes to an element. */
export const addClasses = (el: HTMLElement, classes: string | undefined) => {
  const layer = layers.get(el)
  for (const token of classes ? splitClasses(classes) : []) {
    el.classList.add(token)
    layer?.kin.add(token)
  }
}

/** Removes space-separated CSS classes from an element, keeping a token the user's live class still has. */
export const removeClasses = (el: HTMLElement, classes: string | undefined) => {
  const layer = layers.get(el)
  for (const token of classes ? splitClasses(classes) : []) {
    layer?.kin.delete(token)
    if (!layer?.user.has(token)) el.classList.remove(token)
  }
}

/** Writes kinetic's style onto an element and records the properties as kinetic's. */
export const assignStyle = (el: HTMLElement, style: CSSProperties | undefined) => {
  if (!style) return
  Object.assign(el.style, style)
  const layer = layers.get(el)
  if (layer) for (const key in style) layer.owned.add(toKebabCase(key))
}

/**
 * Executes `callback` after two animation frames (double-rAF), ensuring the
 * browser paints the current state before applying changes — required for
 * CSS transitions to trigger.
 *
 * BATCHED: all callbacks registered in the same synchronous burst share ONE
 * double-rAF (a 1000-child stagger schedules 2 rAFs, not 2000 — measured as
 * the dominant per-child overhead vs Motion One's batched WAAPI path at
 * N=1000). Correctness constraint the batching must preserve: a callback
 * registered AFTER the current batch's outer frame has fired must NOT join
 * that batch (it would run only ONE frame after registration — the browser
 * would not have painted its "from" state and the CSS transition would not
 * trigger). So the shared batch closes when its outer frame fires; later
 * registrants open a new batch. Callbacks run in registration order (Set
 * iteration = insertion order), matching the old per-callback rAF FIFO.
 *
 * Returns a CANCEL function that removes the callback from its batch — a
 * strictly stronger guarantee than the previous per-callback
 * `cancelAnimationFrame(outer/inner)` pair (removal works in EVERY phase, so
 * a rapid enter→leave flip inside one frame can never apply the stale
 * enter-to state; and cancelling one callback never touches siblings'
 * scheduling). Scheduling is SSR-safe (`requestAnimationFrame` may be
 * undefined → no-op cancel) and the cancel itself is post-teardown safe by
 * construction (a Set delete, no browser API).
 */
let _framePending: Set<() => void> | null = null
// The rAF that scheduled the pending batch. A batch is only valid for the
// requestAnimationFrame it was scheduled on — if the global is swapped (test
// stubs, a polyfill installed mid-flight), the old batch's frames live on the
// dead function and would swallow new callbacks forever; identity-keying makes
// the batching self-healing instead of needing test-only reset hooks.
let _frameRaf: typeof requestAnimationFrame | null = null

export const nextFrame = (callback: () => void): (() => void) => {
  if (typeof requestAnimationFrame === 'undefined') return () => {}
  if (!_framePending || _frameRaf !== requestAnimationFrame) {
    const batch = new Set<() => void>()
    _framePending = batch
    _frameRaf = requestAnimationFrame
    requestAnimationFrame(() => {
      // Batch closes at the outer frame — late registrants need their own
      // outer frame so their "from" state paints first. Guarded: a stale
      // batch's outer (from a swapped-out rAF) must not null a newer batch.
      if (_framePending === batch) _framePending = null
      requestAnimationFrame(() => {
        for (const cb of batch) cb()
        batch.clear()
      })
    })
  }
  const batch = _framePending
  batch.add(callback)

  return () => {
    batch.delete(callback)
  }
}

/** Stable custom property carrying a kinetic-controlled transition-delay. */
export const KINETIC_DELAY_VAR = '--kinetic-delay'
/**
 * Reversed LEAVE-phase delay, set by the stagger renderers when
 * `reverseLeave` is on so the leave order can differ from the enter order
 * (last-entered leaves first). `setTransition(el, value, 'leave')` prefers it;
 * non-`reverseLeave` staggers set it equal to `--kinetic-delay`, so the two
 * phases stay identical and behaviour is unchanged for them.
 */
export const KINETIC_LEAVE_DELAY_VAR = '--kinetic-leave-delay'

/**
 * Assigns the `transition` shorthand WITHOUT clobbering a per-element
 * transition-delay.
 *
 * **Why:** assigning `el.style.transition` (the shorthand) resets EVERY
 * transition longhand it omits — including `transition-delay` → `0s` — in
 * spec-compliant engines (Chromium / Firefox). Kinetic's stagger bakes each
 * child's delay onto `transition-delay`, so a bare `el.style.transition =
 * enterTransition` erased the stagger delay the instant the enter/leave
 * animation started: every child animated at once. happy-dom does NOT model
 * the shorthand→longhand reset, so unit tests never caught it — only a real
 * browser does (see `stagger-delay-preserved.browser.test.tsx`).
 *
 * The delay is sourced from a stable `--kinetic-delay` custom property (set
 * by the stagger renderers) because a plain inline `transition-delay` is
 * itself wiped by the `transition = ''` reset kinetic performs at the
 * `entered` stage — the custom property survives both, so multi-cycle
 * staggers keep their delay. A plain inline `transition-delay` (e.g.
 * user-set) is honoured as a first-cycle fallback.
 */
export const setTransition = (
  el: HTMLElement,
  value: string,
  phase: 'enter' | 'leave' = 'enter',
): void => {
  // On the LEAVE phase, prefer the reversed `--kinetic-leave-delay` (set by the
  // stagger renderers under `reverseLeave`) so the last-entered item can leave
  // first. Non-reverseLeave staggers set it equal to `--kinetic-delay`, so this
  // is a no-op for them; a plain (non-stagger) Transition sets neither var and
  // falls through to the user's inline transition-delay — all unchanged.
  const phaseDelay = phase === 'leave' ? el.style.getPropertyValue(KINETIC_LEAVE_DELAY_VAR) : ''
  const staggerDelay = phaseDelay || el.style.getPropertyValue(KINETIC_DELAY_VAR)
  const inlineDelay = el.style.transitionDelay
  el.style.transition = value
  layers.get(el)?.owned.add('transition')
  const delay = staggerDelay || inlineDelay
  if (delay) el.style.transitionDelay = delay
}

/** Merges two className strings, filtering undefined/empty. */
export const mergeClassNames = (
  existing: string | undefined,
  additional: string | undefined,
): string | undefined => {
  const parts = [existing, additional].filter(Boolean)
  return parts.length > 0 ? parts.join(' ') : undefined
}

/** Merges two CSSProperties objects, with `b` taking precedence. */
export const mergeStyles = (
  a: CSSProperties | string | undefined,
  b: CSSProperties | undefined,
): CSSProperties | string | undefined => {
  if (!a && !b) return undefined
  if (!a) return b
  if (!b) return a
  // A child's own style may be a CSS STRING (`<li style="color: red">`).
  // Spreading it made an object of its characters and lost it; keep it as text
  // and append the added declarations, which win as later declarations do.
  if (typeof a === 'string') return `${a.replace(/;\s*$/, '')}; ${styleText(b)}`

  return { ...a, ...b }
}

/** `{ opacity: 0, '--i': 2 }` → `opacity: 0; --i: 2`, with the renderer's rules. */
export const styleText = (style: CSSProperties): string =>
  Object.entries(style)
    .filter(([, value]) => value != null && value !== '')
    .map(([key, value]) => `${key.startsWith('--') ? key : toKebabCase(key)}: ${normalizeStyleValue(key, value)}`)
    .join('; ')

// ─── Ref & Motion Utilities ─────────────────────────────────

type RefCallback<T> = (node: T | null) => void
type RefLike<T> = RefCallback<T> | Ref<T>

/** Merges multiple refs (callback or object) into a single callback ref. */
export const mergeRefs = <T>(...refs: (RefLike<T> | undefined)[]): ((node: T | null) => void) => {
  return (node: T | null) => {
    for (const ref of refs) {
      if (!ref) continue
      if (typeof ref === 'function') {
        ref(node)
      } else {
        ;(ref as { current: unknown }).current = node
      }
    }
  }
}

/**
 * A callback ref that forwards the element to the CONSUMER's `ref` prop on
 * `holder` — a callback ref or a ref object.
 *
 * Every renderer that puts its own `ref` on the element it renders
 * (`mergeProps(htmlProps, { ref: internal })`) replaces the consumer's: the
 * internal source wins last. Merging this into the internal ref is what keeps
 * `<KineticDiv ref={...}>` working — without it the documented scroll-reveal
 * pattern (`useIntersection(() => node)`) never sees an element.
 *
 * `holder.ref` is read when the element attaches, not at setup, and untracked:
 * a compiler `_rp` getter stays live, and the read cannot subscribe whatever
 * effect happens to be mounting the element. The detach goes to the ref that
 * received the attach, so a ref that changed in between is not handed a
 * `null` for an element it never saw.
 */
export const consumerRef = <T>(holder: Record<string, unknown>): RefCallback<T> => {
  let attached: RefLike<T> | undefined
  return (node: T | null) => {
    const ref =
      node === null ? attached : (runUntracked(() => holder.ref) as RefLike<T> | null | undefined)
    attached = node === null ? undefined : (ref ?? undefined)
    if (!ref) return
    if (typeof ref === 'function') ref(node)
    else (ref as { current: unknown }).current = node
  }
}

/**
 * A compiled single element on the server: `@pyreon/runtime-server`'s `_ssr` /
 * `_ssrDeferred` result. Duck-typed on its `withRootAttrs` method so this
 * client-safe package never imports the server module.
 */
type ServerElementHtml = { withRootAttrs: (extra: Record<string, unknown>) => unknown }

const isServerElementHtml = (value: unknown): value is ServerElementHtml =>
  typeof (value as Partial<ServerElementHtml> | null)?.withRootAttrs === 'function'

/** Clones a VNode with merged props. */
export const cloneVNode = (vnode: VNode, extraProps: Record<string, unknown>): VNode => {
  // Compiled static markup (`<li>Install</li>` → a pre-built `_tpl` item) has
  // no props to merge into: spreading it lost the element. It is wrapped so the
  // extras reach its element at mount. On the server the same markup is raw
  // HTML (`_ssr`); its root tag takes the extras (`withRootAttrs`, #4382), so an
  // initially-hidden item is prerendered hidden. Anything else that is not a
  // VNode is returned so it still renders.
  if (isNativeItem(vnode)) return wrapNativeItem(vnode, extraProps)
  if (isServerElementHtml(vnode)) return vnode.withRootAttrs(extraProps) as unknown as VNode
  if (!isVNodeLike(vnode)) return vnode

  return { ...vnode, props: { ...vnode.props, ...extraProps } }
}

/**
 * Resolves a `children` value the Pyreon compiler may have wrapped in a
 * deferred accessor.
 *
 * **Why:** the compiler's prop-inlining pass rewrites `<Comp>{children}</Comp>`
 * to `Comp({ ..., children: () => <inlined-expression> })` whenever
 * `children` is a local `const` derived from a getter-shaped binding
 * (`const children = childHolder.children` after `splitProps`). DOM-side
 * consumers route through `mountChild` which already treats function
 * children as reactive accessors, so the wrap is invisible there. Kinetic's
 * Stagger/Group/Transition/Collapse renderers iterate `children` directly
 * at the VNode level (to build per-child `TransitionItem`s), so a wrapped
 * function landed in `Array.isArray(children) ? children : [children]` as
 * `[function]` → `.filter(isVNode)` → `[]` → the rendered `<div>` had zero
 * children → SSR content vanished post-hydration. Reproducer:
 * `examples/bokisch.com`'s Intro section with `kinetic('div').stagger()`
 * + `appear` + `show={() => true}` + component children → SSG HTML had
 * `<h1>Hello</h1>`, post-hydrate the entire subtree was replaced by
 * `<!--pyreon-->` markers.
 *
 * Kinetic deliberately snapshots children at render time (animation state
 * is per-item, built once) — it does NOT observe children changes after
 * the initial render. Eagerly unwrapping the function matches that
 * contract; no reactivity is lost.
 */
export const resolveChildren = <T>(children: T | (() => T)): T => {
  // Unwrapped until it is not a function: a forwarded accessor can return
  // another accessor (the compiler's wrap around a user's own `() => …`).
  let value: unknown = children
  while (typeof value === 'function') value = (value as () => unknown)()
  return value as T
}
