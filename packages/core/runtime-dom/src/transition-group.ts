import type { VNode, VNodeChild } from '@pyreon/core'
import { createRef, h, nativeCompat, onMount, onUnmount } from '@pyreon/core'
import { _createVNode, _isVNode } from '@pyreon/core/internal'
import { effect, runUntracked, signal } from '@pyreon/reactivity'
import { mountOwned } from './mount'

export interface TransitionGroupProps<T = unknown> {
  /** Wrapper element tag. Default: "div" */
  tag?: string
  /** CSS class prefix. Default: "pyreon" */
  name?: string
  /** Animate items on initial mount. Default: false */
  appear?: boolean
  // CSS class overrides
  enterFrom?: string
  enterActive?: string
  enterTo?: string
  leaveFrom?: string
  leaveActive?: string
  leaveTo?: string
  /** Class applied during FLIP move animation. Default: "{name}-move" */
  moveClass?: string
  /**
   * List source (full-animation API): an accessor or an array. The compiler
   * turns `items={list}` / `items={list()}` into a reactive prop that already
   * reads the array, so both shapes stay reactive. When provided, `keyFn` +
   * `render` drive the per-item enter/leave/FLIP animation. Omit it (and pass
   * `children` instead) for the plain-container shape — see `children`.
   */
  items?: readonly T[] | (() => readonly T[])
  /** Stable key extractor (required with `items`) */
  keyFn?: (item: T, index: number) => string | number
  /**
   * Render a single DOM-element VNode for each item (required with `items`).
   * Must return a VNode whose `type` is a string (e.g. "div", "li") so
   * the component can inject a ref and read the underlying DOM node.
   */
  render?: (item: T, index: number) => VNode
  /**
   * Children shape (no `items`): TransitionGroup is a plain animated CONTAINER
   * wrapping a keyed list you supply yourself (e.g. a `<For>`). The wrapped
   * list owns keyed reconciliation; this just mounts it inside the container
   * element. This is the shape PMTC lowers on native
   * (`<TransitionGroup><For/></TransitionGroup>` → SwiftUI VStack + `.animation`
   * / Compose `animateContentSize`), so one `.tsx` renders on web + iOS +
   * Android. Per-item CSS enter/leave is a no-op in this mode (the wrapped
   * list owns its rows); use the `items`/`keyFn`/`render` API for that.
   */
  children?: VNodeChild
  // Lifecycle callbacks
  onBeforeEnter?: (el: HTMLElement) => void
  onAfterEnter?: (el: HTMLElement) => void
  onBeforeLeave?: (el: HTMLElement) => void
  onAfterLeave?: (el: HTMLElement) => void
}

type ItemEntry = {
  key: string | number
  ref: ReturnType<typeof createRef<HTMLElement>>
  cleanup: () => void
  leaving: boolean
  /**
   * Cancel function for an in-progress enter / leave / move transition —
   * removes listeners, clears the safety timer, strips active-state
   * classes, but does NOT fire the onAfterX callback. Called when a
   * transition is superseded or when the whole TransitionGroup unmounts
   * mid-transition (so onAfterEnter/Leave doesn't fire on a detached
   * element and the 5s timer doesn't leak past unmount).
   */
  cancelTransition: (() => void) | null
}

/**
 * TransitionGroup — animates a keyed reactive list with CSS enter/leave and
 * FLIP move animations.
 *
 * Class lifecycle:
 *   Enter: {name}-enter-from → {name}-enter-active + {name}-enter-to → cleanup
 *   Leave: {name}-leave-from → {name}-leave-active + {name}-leave-to → item removed
 *   Move:  {name}-move (applied when an item shifts position)
 *
 * @example
 * const items = signal([{ id: 1 }, { id: 2 }])
 *
 * h(TransitionGroup, {
 *   tag: "ul",
 *   name: "list",
 *   items,
 *   keyFn: (item) => item.id,
 *   render: (item) => h("li", { class: "item" }, item.id),
 * })
 *
 * // CSS:
 * // .list-enter-from, .list-leave-to { opacity: 0; transform: translateY(-10px); }
 * // .list-enter-active, .list-leave-active { transition: all 300ms ease; }
 * // .list-move { transition: transform 300ms ease; }
 */
function TransitionGroup<T = unknown>(props: TransitionGroupProps<T>): VNodeChild {
  const tag = props.tag ?? 'div'

  // Children mode: no `items` render-prop, so TransitionGroup is a plain animated
  // container around whatever keyed list it wraps (e.g. a `<For>`), which owns
  // reconciliation. This is the shape PMTC lowers on native, so the SAME .tsx
  // renders on web + iOS + Android. Per-item enter/leave CSS is a no-op here.
  // The mode is decided by whether `items` was PASSED, not by its first value:
  // `items={query.data()?.rows}` is undefined until the data loads, and must
  // still animate the rows once it does.
  if (!('items' in props)) {
    return h(tag, {}, props.children)
  }
  // Read through `props` on every run: a compiler-wrapped prop is a getter, so
  // reading it here tracks the source exactly like calling an accessor.
  const itemsFn = (): readonly T[] => {
    const items = props.items
    return (typeof items === 'function' ? items() : items) ?? []
  }
  const keyFn = props.keyFn
  const render = props.render
  if (!keyFn || !render) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        '[Pyreon] <TransitionGroup items={...}> also needs `keyFn` and `render`; ' +
          'rendering children as a plain container instead.',
      )
    }
    return h(tag, {}, props.children)
  }

  const n = props.name ?? 'pyreon'
  const cls = {
    ef: props.enterFrom ?? `${n}-enter-from`,
    ea: props.enterActive ?? `${n}-enter-active`,
    et: props.enterTo ?? `${n}-enter-to`,
    lf: props.leaveFrom ?? `${n}-leave-from`,
    la: props.leaveActive ?? `${n}-leave-active`,
    lt: props.leaveTo ?? `${n}-leave-to`,
    mv: props.moveClass ?? `${n}-move`,
  }

  const containerRef = createRef<HTMLElement>()
  const entries = new Map<string | number, ItemEntry>()
  // Gates the effect until the container element is in the DOM
  const ready = signal(false)
  let firstRun = true

  const applyEnter = (entry: ItemEntry, el: HTMLElement) => {
    props.onBeforeEnter?.(el)
    el.classList.remove(cls.lf, cls.la, cls.lt)
    el.classList.add(cls.ef, cls.ea)
    requestAnimationFrame(() => {
      el.classList.remove(cls.ef)
      el.classList.add(cls.et)
      let safetyTimer: ReturnType<typeof setTimeout> | null = null
      const done = () => {
        el.removeEventListener('transitionend', done)
        el.removeEventListener('animationend', done)
        if (safetyTimer !== null) {
          clearTimeout(safetyTimer)
          safetyTimer = null
        }
        entry.cancelTransition = null
        el.classList.remove(cls.ea, cls.et)
        props.onAfterEnter?.(el)
      }
      entry.cancelTransition = () => {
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
      // Safety timeout: if CSS animation never fires (off-screen, zero
      // duration, `display: none`), force cleanup so the entry's
      // onAfterEnter runs and the listener + closure don't leak.
      safetyTimer = setTimeout(done, 5000)
    })
  }

  const applyLeave = (entry: ItemEntry, el: HTMLElement, onDone: () => void) => {
    props.onBeforeLeave?.(el)
    el.classList.remove(cls.ef, cls.ea, cls.et)
    el.classList.add(cls.lf, cls.la)
    requestAnimationFrame(() => {
      el.classList.remove(cls.lf)
      el.classList.add(cls.lt)
      let safetyTimer: ReturnType<typeof setTimeout> | null = null
      const done = () => {
        el.removeEventListener('transitionend', done)
        el.removeEventListener('animationend', done)
        if (safetyTimer !== null) {
          clearTimeout(safetyTimer)
          safetyTimer = null
        }
        entry.cancelTransition = null
        el.classList.remove(cls.la, cls.lt)
        props.onAfterLeave?.(el)
        onDone()
      }
      entry.cancelTransition = () => {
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
      // Safety timeout — CRITICAL here: a list item whose leave transition never
      // fires (off-screen, zero duration, `display: none`) would stay in the
      // `entries` Map forever because `onDone` never runs, a real leak that grows
      // with every list mutation.
      safetyTimer = setTimeout(done, 5000)
    })
  }

  /** Start leave animation for removed items. */
  const processLeaves = (newKeys: Set<string | number>) => {
    for (const [key, entry] of entries) {
      if (newKeys.has(key) || entry.leaving) continue
      entry.leaving = true
      const el = entry.ref.current
      if (el) {
        applyLeave(entry, el, () => {
          entry.cleanup()
          entries.delete(key)
        })
      } else {
        entry.cleanup()
        entries.delete(key)
      }
    }
  }

  /** Mount new items and return the list of newly created entries. */
  const mountNewItems = (items: readonly T[], container: HTMLElement): ItemEntry[] => {
    const newEntries: ItemEntry[] = []
    for (let i = 0; i < items.length; i++) {
      const item = items[i] as T
      const key = keyFn(item, i)
      if (entries.has(key)) continue
      const itemRef = createRef<HTMLElement>()
      // Both render AND the mount must run untracked — child component setup
      // must NOT subscribe this effect. Otherwise an unrelated signal flip re-runs
      // TransitionGroup, runCleanup() disposes the children's inner effects, and
      // the next mount skips re-rendering kept entries, losing inner reactivity.
      // Same shape as the mountFor / mountKeyedList fix in nodes.ts.
      const cleanup = runUntracked(() => {
        const rawVNode = render(item, i)
        const vnode =
          _isVNode(rawVNode) && typeof rawVNode.type === 'string'
            ? _createVNode(rawVNode.type, { ...rawVNode.props, ref: itemRef }, rawVNode.children, rawVNode.key)
            : rawVNode
        return mountOwned(vnode, container, null)
      })
      const entry: ItemEntry = { key, ref: itemRef, cleanup, leaving: false, cancelTransition: null }
      entries.set(key, entry)
      newEntries.push(entry)
    }
    return newEntries
  }

  const startMoveAnimation = (entry: ItemEntry, el: HTMLElement) => {
    requestAnimationFrame(() => {
      el.classList.add(cls.mv)
      el.style.transform = ''
      el.style.transition = ''
      let safetyTimer: ReturnType<typeof setTimeout> | null = null
      const done = () => {
        el.removeEventListener('transitionend', done)
        el.removeEventListener('animationend', done)
        if (safetyTimer !== null) {
          clearTimeout(safetyTimer)
          safetyTimer = null
        }
        entry.cancelTransition = null
        el.classList.remove(cls.mv)
      }
      entry.cancelTransition = () => {
        el.removeEventListener('transitionend', done)
        el.removeEventListener('animationend', done)
        if (safetyTimer !== null) {
          clearTimeout(safetyTimer)
          safetyTimer = null
        }
        el.classList.remove(cls.mv)
      }
      el.addEventListener('transitionend', done, { once: true })
      el.addEventListener('animationend', done, { once: true })
      safetyTimer = setTimeout(done, 5000)
    })
  }

  const flipEntry = (entry: ItemEntry, oldPos: DOMRect) => {
    if (!entry.ref.current) return
    const newPos = entry.ref.current.getBoundingClientRect()
    const dx = oldPos.left - newPos.left
    const dy = oldPos.top - newPos.top
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
    const el = entry.ref.current
    el.style.transform = `translate(${dx}px, ${dy}px)`
    el.style.transition = 'none'
    startMoveAnimation(entry, el)
  }

  /** Apply FLIP move animations for items that shifted position. */
  const applyFlipMoves = (oldPositions: Map<string | number, DOMRect>) => {
    requestAnimationFrame(() => {
      for (const [key, entry] of entries) {
        if (entry.leaving) continue
        const oldPos = oldPositions.get(key)
        if (!oldPos) continue
        flipEntry(entry, oldPos)
      }
    })
  }

  const recordOldPositions = (): Map<string | number, DOMRect> => {
    const oldPositions = new Map<string | number, DOMRect>()
    for (const [key, entry] of entries) {
      if (!entry.leaving && entry.ref.current) {
        oldPositions.set(key, entry.ref.current.getBoundingClientRect())
      }
    }
    return oldPositions
  }

  const reorderEntries = (items: readonly T[], container: HTMLElement) => {
    for (let i = 0; i < items.length; i++) {
      const key = keyFn(items[i] as T, i)
      const entry = entries.get(key)
      if (!entry || entry.leaving || !entry.ref.current) continue
      container.appendChild(entry.ref.current)
    }
  }

  const animateNewEntries = (newEntries: ItemEntry[]) => {
    for (const entry of newEntries) {
      queueMicrotask(() => {
        if (entry.ref.current) applyEnter(entry, entry.ref.current)
      })
    }
  }

  const e = effect(() => {
    if (!ready()) return
    const container = containerRef.current
    if (!container) return

    const items = itemsFn()
    const newKeys = new Set(items.map((item, i) => keyFn(item, i)))
    const isFirst = firstRun
    firstRun = false

    const oldPositions = recordOldPositions()
    processLeaves(newKeys)
    const newEntries = mountNewItems(items, container)
    reorderEntries(items, container)

    if (!isFirst || props.appear) animateNewEntries(newEntries)
    if (!isFirst && oldPositions.size > 0) applyFlipMoves(oldPositions)
  })

  // Fire the effect once the container is in the DOM
  onMount(() => {
    ready.set(true)
  })

  onUnmount(() => {
    e.dispose()
    for (const entry of entries.values()) {
      // Cancel any in-progress enter/leave/move transition so the 5s
      // safety timer doesn't keep running past container unmount and
      // onAfterEnter / onAfterLeave don't fire on a detached element.
      entry.cancelTransition?.()
      entry.cancelTransition = null
      entry.cleanup()
    }
    entries.clear()
  })

  return h(tag, { ref: containerRef })
}

// Marked native so compat-mode jsx() runtimes skip wrapCompatComponent — this
// component needs Pyreon's setup frame. ASSIGNMENT + /* @__PURE__ */ rather than
// a bare `nativeCompat(X)` statement: inside the built lib's shared chunk a bare
// call is an unremovable side effect that RETAINS the whole component body in
// every consumer bundle that never imports it (~1.5KB gz measured). The PURE
// annotation lets the bundler drop it when the export is unused.
const _TransitionGroup = /* @__PURE__ */ nativeCompat(TransitionGroup)
export { _TransitionGroup as TransitionGroup }
