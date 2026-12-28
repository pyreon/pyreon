import type { NativeItem, VNode, VNodeChild } from '@pyreon/core'
import { Fragment, h, nativeCompat, onMount, onUnmount } from '@pyreon/core'
import { _createVNode, _isVNode } from '@pyreon/core/internal'
import { effect, runUntracked, signal } from '@pyreon/reactivity'
import { _b, _contentOf, _endRest, _rest, _wake, type Owner, type QueuedEffect } from '@pyreon/reactivity/internal'
import { leaveClasses, phaseClasses, runCssPhase, tell } from './css-phase'
import { keepsItself } from './live-fragment'
import { joinRefs } from './teardown'
import { _isHydrationActive } from './hydration-seam'

// Dev-mode gates in this file use the bare bundler-agnostic
// `process.env.NODE_ENV !== 'production'` form — every modern bundler replaces it
// at consumer build time. Do NOT switch to `import.meta.env.DEV` (Vite/Rolldown
// only) or `typeof process` (dead in Vite browser bundles). Enforced by the
// `pyreon/no-process-dev-gate` lint rule.
export interface TransitionProps {
  /**
   * CSS class name prefix.
   * "fade" → fade-enter-from, fade-enter-active, fade-enter-to, fade-leave-from, …
   * Default: "pyreon"
   */
  name?: string
  /**
   * Whether the child is shown: an accessor (`show={() => open()}`) or a value.
   * The compiler turns `show={open}` / `show={open()}` into a reactive prop
   * that already reads the value, so both shapes stay reactive (like `<Show when>`).
   */
  show: boolean | (() => boolean)
  /**
   * If true, runs the enter transition on the initial mount (instead of
   * appearing immediately). Default: false.
   */
  appear?: boolean
  // Individual class name overrides (override the prefix-based defaults)
  enterFrom?: string
  enterActive?: string
  enterTo?: string
  leaveFrom?: string
  leaveActive?: string
  leaveTo?: string
  // Lifecycle callbacks
  onBeforeEnter?: (el: HTMLElement) => void
  onAfterEnter?: (el: HTMLElement) => void
  onBeforeLeave?: (el: HTMLElement) => void
  onAfterLeave?: (el: HTMLElement) => void
  /**
   * The single child element to animate.
   * Must be a direct DOM element VNode (not a component) for class injection to work.
   */
  children?: VNodeChild
}

/**
 * Transition — adds CSS enter/leave animation classes to a single child element,
 * controlled by the reactive `show` prop.
 *
 * Class lifecycle:
 *   Enter: {name}-enter-from  → (next frame) → {name}-enter-active + {name}-enter-to → cleanup
 *   Leave: {name}-leave-from  → (next frame) → {name}-leave-active + {name}-leave-to → unmount
 *
 * The child element stays in the DOM during the leave animation and is removed only
 * after the CSS transition / animation completes.
 *
 * @example
 * const visible = signal(false)
 *
 * h(Transition, { name: "fade", show: () => visible() },
 *   h("div", { class: "modal" }, "content")
 * )
 *
 * // CSS:
 * // .fade-enter-from, .fade-leave-to  { opacity: 0; }
 * // .fade-enter-active, .fade-leave-active { transition: opacity 300ms ease; }
 */
function Transition(props: TransitionProps): VNodeChild {
  const readShow = (): boolean => {
    const show = props.show
    return typeof show === 'function' ? show() : show
  }
  const before = _b.u
  const isMounted = signal(runUntracked<boolean>(readShow))
  const reads = _b.u - before

  // Stops the running enter or leave, from its first class on, WITHOUT firing
  // onAfterEnter / onAfterLeave: when the direction changes and on unmount.
  let cancelTransition: (() => void) | null = null
  // The effect that says whether it leaves, and the owner of what is in it: nothing in there runs while it leaves.
  let decider: QueuedEffect
  let content: Owner | null = null
  const isBuilt = () => {
    content = _contentOf(decider)
  }

  let element: HTMLElement | null = null
  // The next element that mounts enters, rather than just being there.
  let enterOnMount = false
  let gone = false

  const applyEnter = (el: HTMLElement) => {
    cancelTransition?.()
    cancelTransition = runCssPhase(el, phaseClasses(props, 'enter'), () => {
      cancelTransition = null
      tell(props, 'onAfterEnter', el)
    })
    // After the classes: a callback that measures makes the browser compute the
    // style, and without them there would be nothing left to fade in from.
    tell(props, 'onBeforeEnter', el)
  }

  const applyLeave = (el: HTMLElement) => {
    cancelTransition?.()
    _rest(content)
    tell(props, 'onBeforeLeave', el)
    // The callback unmounted it: nothing is left to leave.
    if (gone) return
    cancelTransition = runCssPhase(el, leaveClasses(props, content), () => {
      cancelTransition = null
      // It is gone, also when it is removed later: the content around it rests, or a batch is open.
      element = null
      _endRest(content, () => isMounted.set(false))
      tell(props, 'onAfterLeave', el)
    })
  }

  /**
   * The child's ref. It runs right after the element is inserted, before any
   * other code can make the browser compute its style, so an entering element
   * is never on the page without its start classes. Hydration adopts an element
   * the visitor already sees: that one does not enter.
   */
  const setElement = (el: HTMLElement | null) => {
    element = el
    if (!el || !enterOnMount) return
    enterOnMount = false
    if (!_isHydrationActive()) applyEnter(el)
  }

  let shown: boolean | undefined
  // Owned by this component; the first run only notes the start value.
  // pyreon-lint-disable-next-line pyreon/no-imperative-effect-on-create
  effect(() => {
    decider = _b.o as QueuedEffect
    const visible = Boolean(readShow())
    // `show` may read more than one signal: only a change of its value counts.
    if (visible === shown) return
    const first = shown === undefined
    shown = visible
    if (first) {
      enterOnMount = visible && props.appear === true
    } else if (!visible) {
      if (element) applyLeave(element)
      else isMounted.set(false)
    } else if (element) {
      _wake(content)
      applyEnter(element)
    } else {
      enterOnMount = true
      isMounted.set(true)
    }
  })

  onUnmount(() => {
    gone = true
    cancelTransition?.()
    cancelTransition = null
    _endRest(content)
  })

  // Return a reactive getter. Each call clones the child VNode with our injected ref
  // so we can read / write classes on the underlying DOM element.
  const rawChild = props.children
  // Return an empty Fragment (not null) when unmounted so mountChild uses
  // mountReactive instead of the null/primitive text-node fast-path, which
  // cannot later be swapped for a VNode when the element enters.
  const emptyFragment = h(Fragment, null)

  return (() => {
    // What `show` read at setup counts as read by this content (see `primeAccessor`).
    _b.u += reads
    if (!isMounted()) return emptyFragment
    // A COMPILED element child (`<Transition><div>…</div></Transition>` lowers
    // the div to a `_tpl` item): it has an element, not props, so the ref is
    // set from that element when it mounts (#4382). It used to fall into the
    // component branch below, warn "child is a component" and never animate.
    // A child position of a compat layer brings its element in the same way.
    if (keepsItself(rawChild)) return h(NativeTransitionChild, { item: rawChild as unknown as NativeItem, onBuild: isBuilt, onElement: setElement })
    // Text, an accessor, an array: nothing to attach a ref to.
    if (!_isVNode(rawChild)) return rawChild ?? null
    const vnode = rawChild
    // Only inject ref into DOM element children — component children need ref forwarding
    if (typeof vnode.type !== 'string') {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          '[Pyreon] Transition child is a component. Wrap it in a DOM element for enter/leave animations to work.',
        )
      }

      return vnode
    }

    const ref = (el: HTMLElement | null) => {
      if (el) isBuilt()
      setElement(el)
    }

    return _createVNode(vnode.type, { ...vnode.props, ref: joinRefs(vnode.props.ref, ref) }, vnode.children, vnode.key)
  }) as unknown as VNode
}

interface NativeChildProps {
  item: NativeItem
  onBuild: () => void
  onElement: (el: HTMLElement | null) => void
}

/**
 * Hands a compiled child's element to the transition. Read at MOUNT, not
 * captured: a re-shown `_tpl` item that was unmounted is rebuilt with a fresh
 * element, so each mount reports the element it actually inserted.
 */
function NativeTransitionChild(props: NativeChildProps): VNodeChild {
  props.onBuild()
  onMount(() => {
    props.onElement(props.item.el as HTMLElement)
    return () => props.onElement(null)
  })

  return props.item as unknown as VNodeChild
}

// Marked native so compat-mode jsx() runtimes skip wrapCompatComponent — this
// component needs Pyreon's setup frame. ASSIGNMENT + /* @__PURE__ */ rather than
// a bare `nativeCompat(X)` statement: inside the built lib's shared chunk a bare
// call is an unremovable side effect that RETAINS the whole component body in
// every consumer bundle that never imports it (~1.5KB gz measured). The PURE
// annotation lets the bundler drop it when the export is unused.
const _Transition = /* @__PURE__ */ nativeCompat(Transition)
export { _Transition as Transition }

// `@pyreon/runtime-dom/transition` is built from THIS file: the build tool
// derives a subpath's entry from its export key (`./transition` →
// `src/transition.ts`), so the subpath's whole public surface lives here.
export type { TransitionGroupProps } from './transition-group'
export { TransitionGroup } from './transition-group'
