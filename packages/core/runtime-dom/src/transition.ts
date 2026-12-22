import type { NativeItem, VNode, VNodeChild } from '@pyreon/core'
import { createRef, Fragment, h, nativeCompat, onMount, onUnmount } from '@pyreon/core'
import { _createVNode, _isNativeItem, _isVNode } from '@pyreon/core/internal'
import { effect, runUntracked, signal } from '@pyreon/reactivity'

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
  const n = props.name ?? 'pyreon'
  const cls = {
    ef: props.enterFrom ?? `${n}-enter-from`,
    ea: props.enterActive ?? `${n}-enter-active`,
    et: props.enterTo ?? `${n}-enter-to`,
    lf: props.leaveFrom ?? `${n}-leave-from`,
    la: props.leaveActive ?? `${n}-leave-active`,
    lt: props.leaveTo ?? `${n}-leave-to`,
  }

  // Ref injected into the child element so we can apply/remove classes
  const ref = createRef<HTMLElement>()
  const readShow = (): boolean => {
    const show = props.show
    return typeof show === 'function' ? show() : show
  }
  const isMounted = signal(runUntracked<boolean>(readShow))

  // Cancel in-progress enter / leave when the component unmounts or when a
  // new transition supersedes the current one. Both are set inside their
  // respective applyX(). Calling the cancel removes event listeners, clears
  // the safety timer, and strips active-state classes — WITHOUT firing the
  // onAfterX callback (which would run on a detached element after unmount).
  let pendingEnterCancel: (() => void) | null = null
  let pendingLeaveCancel: (() => void) | null = null
  let initialized = false
  // Set on unmount: an enter queued in a microtask must not start afterwards.
  let unmounted = false

  const applyEnter = (el: HTMLElement) => {
    pendingLeaveCancel?.()
    pendingLeaveCancel = null
    pendingEnterCancel?.()
    pendingEnterCancel = null
    props.onBeforeEnter?.(el)
    el.classList.remove(cls.lf, cls.la, cls.lt)
    el.classList.add(cls.ef, cls.ea)
    // The pending FRAME is cancellable too: an unmount (or a superseding
    // transition) before it runs must not let it attach listeners and arm the
    // safety timer on a detached element, which fired onAfterEnter after unmount.
    // Installed BEFORE the request, so the frame's own cancel replaces it.
    let frame = 0
    pendingEnterCancel = () => {
      cancelAnimationFrame(frame)
      el.classList.remove(cls.ef, cls.ea)
    }
    frame = requestAnimationFrame(() => {
      el.classList.remove(cls.ef)
      el.classList.add(cls.et)
      let safetyTimer: ReturnType<typeof setTimeout> | null = null
      const done = () => {
        // Remove both listeners — only one fires, so clean up the other
        el.removeEventListener('transitionend', done)
        el.removeEventListener('animationend', done)
        // Clear the safety timeout — without this, when transitionend fires
        // normally the 5s timer would still fire later and re-invoke done(),
        // leaking timer refs and re-firing onAfterEnter.
        if (safetyTimer !== null) {
          clearTimeout(safetyTimer)
          safetyTimer = null
        }
        pendingEnterCancel = null
        el.classList.remove(cls.ea, cls.et)
        props.onAfterEnter?.(el)
      }
      // Cancel path (called from onUnmount or a superseding transition): tears
      // down without firing onAfterEnter on a detached element.
      pendingEnterCancel = () => {
        el.removeEventListener('transitionend', done)
        el.removeEventListener('animationend', done)
        if (safetyTimer !== null) {
          clearTimeout(safetyTimer)
          safetyTimer = null
        }
        el.classList.remove(cls.ef, cls.ea, cls.et)
      }
      el.addEventListener('transitionend', done, { once: true })
      el.addEventListener('animationend', done, { once: true })
      // Safety timeout: if CSS animation never fires (bad CSS, off-screen), force cleanup
      safetyTimer = setTimeout(done, 5000)
    })
  }

  const applyLeave = (el: HTMLElement) => {
    pendingEnterCancel?.()
    pendingEnterCancel = null
    props.onBeforeLeave?.(el)
    el.classList.remove(cls.ef, cls.ea, cls.et)
    el.classList.add(cls.lf, cls.la)
    // Cancellable before it runs — see applyEnter.
    let frame = 0
    pendingLeaveCancel = () => {
      cancelAnimationFrame(frame)
      el.classList.remove(cls.lf, cls.la)
    }
    frame = requestAnimationFrame(() => {
      el.classList.remove(cls.lf)
      el.classList.add(cls.lt)
      let safetyTimer: ReturnType<typeof setTimeout> | null = null
      const done = () => {
        // Remove both listeners — only one fires, so clean up the other
        el.removeEventListener('transitionend', done)
        el.removeEventListener('animationend', done)
        // Clear the safety timeout (see applyEnter for rationale).
        if (safetyTimer !== null) {
          clearTimeout(safetyTimer)
          safetyTimer = null
        }
        el.classList.remove(cls.la, cls.lt)
        pendingLeaveCancel = null
        isMounted.set(false)
        props.onAfterLeave?.(el)
      }
      pendingLeaveCancel = () => {
        el.removeEventListener('transitionend', done)
        el.removeEventListener('animationend', done)
        if (safetyTimer !== null) {
          clearTimeout(safetyTimer)
          safetyTimer = null
        }
        el.classList.remove(cls.lf, cls.la, cls.lt)
      }
      el.addEventListener('transitionend', done, { once: true })
      el.addEventListener('animationend', done, { once: true })
      // Safety timeout: if CSS animation never fires, force cleanup
      safetyTimer = setTimeout(done, 5000)
    })
  }

  // Defer applyEnter until the ref is actually populated. The mount pipeline
  // assigns it when the child element commits; with plain DOM children that is
  // one microtask, but nested inside `<Portal>` / `<Show>` the commit can be
  // several behind. Retrying for a few microtasks covers both without timing
  // assumptions — passing null to applyEnter would crash on `.classList`.
  const MAX_REF_RETRIES = 16
  const safeApplyEnter = (retries = MAX_REF_RETRIES) => {
    if (unmounted) return
    const el = ref.current
    if (el) {
      applyEnter(el)
      return
    }
    if (retries <= 0) return // give up silently — element never mounted
    queueMicrotask(() => safeApplyEnter(retries - 1))
  }

  const handleVisibilityChange = (visible: boolean) => {
    if (visible) {
      if (!isMounted.peek()) isMounted.set(true)
      queueMicrotask(() => safeApplyEnter())
      return
    }
    if (!isMounted.peek()) return
    const el = ref.current
    if (!el) {
      isMounted.set(false)
      return
    }
    applyLeave(el)
  }

  // queueMicrotask defers the appear-animation until after the DOM has committed
  // the initial mount — that scheduling IS this subscription's job, not setup work.
  // pyreon-lint-disable-next-line pyreon/no-imperative-effect-on-create
  effect(() => {
    const visible = readShow()
    if (!initialized) {
      initialized = true
      if (visible && props.appear) {
        queueMicrotask(() => safeApplyEnter())
      }

      return
    }
    handleVisibilityChange(visible)
  })

  onUnmount(() => {
    unmounted = true
    // Cancel both pending transitions (a frame not yet run, or listeners and
    // the safety timer) so neither fires its onAfterX on a detached element.
    pendingEnterCancel?.()
    pendingEnterCancel = null
    pendingLeaveCancel?.()
    pendingLeaveCancel = null
  })

  // Return a reactive getter. Each call clones the child VNode with our injected ref
  // so we can read / write classes on the underlying DOM element.
  const rawChild = props.children
  // Return an empty Fragment (not null) when unmounted so mountChild uses
  // mountReactive instead of the null/primitive text-node fast-path, which
  // cannot later be swapped for a VNode when the element enters.
  const emptyFragment = h(Fragment, null)

  return (() => {
    if (!isMounted()) return emptyFragment
    // A COMPILED element child (`<Transition><div>…</div></Transition>` lowers
    // the div to a `_tpl` item): it has an element, not props, so the ref is
    // set from that element when it mounts (#4382). It used to fall into the
    // component branch below, warn "child is a component" and never animate.
    if (_isNativeItem(rawChild)) return h(NativeTransitionChild, { item: rawChild, target: ref })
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

    return _createVNode(vnode.type, { ...vnode.props, ref }, vnode.children, vnode.key)
  }) as unknown as VNode
}

/**
 * Hands a compiled child's element to the transition's ref. Read at MOUNT, not
 * captured: a re-shown `_tpl` item that was unmounted is rebuilt with a fresh
 * element, so each mount reports the element it actually inserted.
 */
function NativeTransitionChild(props: { item: NativeItem; target: { current: HTMLElement | null } }): VNodeChild {
  onMount(() => {
    const el = props.item.el as HTMLElement
    props.target.current = el
    return () => {
      if (props.target.current === el) props.target.current = null
    }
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
