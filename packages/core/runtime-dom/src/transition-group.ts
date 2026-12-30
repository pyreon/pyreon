import type { VNode, VNodeChild } from '@pyreon/core'
import { createRef, h, nativeCompat, onMount, onUnmount } from '@pyreon/core'
import { _createVNode, _isNativeItem, _isVNode } from '@pyreon/core/internal'
import { effect, runUntracked, signal } from '@pyreon/reactivity'
import { _endRest, _ownContent, _rest, _wake, type QueuedEffect } from '@pyreon/reactivity/internal'
import { _inParent, _rootAt } from './child-ns'
import { leaveClasses, phaseClasses, runCssMove, runCssPhase, tell } from './css-phase'
import { mountOwned } from './mount'
import { runMount } from './on-mount'
import { joinRefs } from './teardown'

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
   * reads the array, so both shapes stay reactive. When provided, `by` +
   * `render` drive the per-item enter/leave/FLIP animation. Omit it (and pass
   * `children` instead) for the plain-container shape — see `children`.
   */
  items?: readonly T[] | (() => readonly T[])
  /** Stable key extractor (required with `items`) */
  by?: (item: T, index: number) => string | number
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
   * list owns its rows); use the `items`/`by`/`render` API for that.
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
  el: HTMLElement | null
  cleanup: () => void
  leaving: boolean
  /** The owner of what is in the row, so that it rests while it leaves and the other rows go on. */
  row: QueuedEffect
  /**
   * Stops the running enter or leave, from its first class on: takes back the
   * frame, the listeners, the safety timer and the classes, and does NOT call
   * onAfterEnter / onAfterLeave. Called when the item changes direction and
   * when the whole group unmounts.
   */
  cancelTransition: (() => void) | null
  /** The same for a FLIP move, which may run at the same time as an enter. */
  cancelMove: (() => void) | null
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
 *   by: (item) => item.id,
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
  const keyFn = props.by
  const render = props.render
  if (!keyFn || !render) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        '[Pyreon] <TransitionGroup items={...}> also needs `by` and `render`; ' +
          'rendering children as a plain container instead.',
      )
    }

    return h(tag, {}, props.children)
  }

  const containerRef = createRef<HTMLElement>()
  const entries = new Map<string | number, ItemEntry>()
  // Gates the effect until the container element is in the DOM
  const ready = signal(false)
  let firstRun = true
  let gone = false

  const startEnter = (entry: ItemEntry, el: HTMLElement) => {
    entry.cancelTransition?.()
    entry.cancelTransition = runCssPhase(el, phaseClasses(props, 'enter'), () => {
      entry.cancelTransition = null
      tell(props, 'onAfterEnter', el)
    })
  }

  const applyLeave = (entry: ItemEntry, el: HTMLElement, onDone: () => void) => {
    entry.cancelTransition?.()
    entry.cancelMove?.()
    _rest(entry.row)
    tell(props, 'onBeforeLeave', el)
    // The callback unmounted the group: the row has ended with it.
    if (gone) return
    entry.cancelTransition = runCssPhase(el, leaveClasses(props, entry.row), () => {
      // Removed first, as in <Transition>: a callback that puts the item back
      // then gets a new one instead of the one being taken down.
      onDone()
      tell(props, 'onAfterLeave', el)
    })
  }

  /** Start leave animation for removed items. */
  const processLeaves = (newKeys: Set<string | number>) => {
    for (const [key, entry] of entries) {
      if (newKeys.has(key) || entry.leaving) continue
      entry.leaving = true
      const el = entry.el
      if (el) {
        applyLeave(entry, el, () => {
          entries.delete(key)
          _endRest(entry.row, entry.cleanup)
        })
      } else {
        entry.cleanup()
        entries.delete(key)
      }
    }
  }

  /**
   * Mount the new items, and take back the ones that return while they leave:
   * those keep their element and its state. Returns all that have to enter.
   */
  const mountNewItems = (items: readonly T[], container: HTMLElement, animate: boolean): ItemEntry[] => {
    const entering: ItemEntry[] = []
    for (let i = 0; i < items.length; i++) {
      const item = items[i] as T
      const key = keyFn(item, i)
      const existing = entries.get(key)
      if (existing) {
        if (existing.leaving) {
          existing.leaving = false
          _wake(existing.row)
          if (existing.el) startEnter(existing, existing.el)
          entering.push(existing)
        }
        continue
      }
      const entry: ItemEntry = {
        key,
        el: null,
        cleanup: () => {},
        leaving: false,
        row: () => {},
        cancelTransition: null,
        cancelMove: null,
      }
      // Runs right after the element is inserted, before any other code can make
      // the browser compute its style: an entering item is never on the page
      // without its start classes.
      const setElement = (el: HTMLElement | null) => {
        entry.el = el
        if (el && animate) startEnter(entry, el)
      }
      // Both render AND the mount must run untracked — child component setup
      // must NOT subscribe this effect. Otherwise an unrelated signal flip re-runs
      // TransitionGroup, runCleanup() disposes the children's inner effects, and
      // the next mount skips re-rendering kept entries, losing inner reactivity.
      // Same shape as the mountFor / mountKeyedList fix in nodes.ts.
      const build = (): (() => void) => {
        const rawVNode = render(item, i)
        const vnode =
          _isVNode(rawVNode) && typeof rawVNode.type === 'string'
            ? _createVNode(rawVNode.type, { ...rawVNode.props, ref: joinRefs(rawVNode.props.ref, setElement) }, rawVNode.children, rawVNode.key)
            : rawVNode
        const unmount = mountOwned(vnode, container, null)
        // A compiled element (`render={row}` with `row` declared on its own)
        // takes no injected ref: it has its element once it is mounted.
        if (_isNativeItem(rawVNode)) setElement(rawVNode.el as HTMLElement)

        return unmount
      }
      entry.cleanup = _inParent(_rootAt(container), runUntracked, () => _ownContent(entry.row, build))
      if (gone) {
        // Unmounted while it was built: nobody else will end it.
        entry.cancelTransition?.()
        entry.cleanup()

        return []
      }
      entries.set(key, entry)
      entering.push(entry)
    }

    return entering
  }

  const flipEntry = (entry: ItemEntry, oldPos: DOMRect) => {
    const el = entry.el
    if (!el) return
    // A move that still runs would shift the position measured here.
    entry.cancelMove?.()
    const newPos = el.getBoundingClientRect()
    const dx = oldPos.left - newPos.left
    const dy = oldPos.top - newPos.top
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
    el.style.transform = `translate(${dx}px, ${dy}px)`
    el.style.transition = 'none'
    entry.cancelMove = runCssMove(el, props.moveClass ?? `${props.name ?? 'pyreon'}-move`, () => {
      entry.cancelMove = null
    })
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
      if (!entry.leaving && entry.el) {
        oldPositions.set(key, entry.el.getBoundingClientRect())
      }
    }

    return oldPositions
  }

  /**
   * Put the items in the list's order. Only an element that is out of place is
   * moved: a move takes it out of the document for a moment, which ends its
   * running CSS transition and loses focus and scroll position. Leaving items
   * stay where they are.
   */
  const reorderEntries = (items: readonly T[], container: HTMLElement) => {
    const ordered = new Set<Node>()
    for (let i = 0; i < items.length; i++) {
      const el = entries.get(keyFn(items[i] as T, i))?.el
      if (el) ordered.add(el)
    }
    const nextInPlace = (from: Node | null): Node | null => {
      let node = from
      while (node && !ordered.has(node)) node = node.nextSibling
      return node
    }
    let cursor = nextInPlace(container.firstChild)
    for (const el of ordered) {
      if (el === cursor) cursor = nextInPlace(el.nextSibling)
      else container.insertBefore(el, cursor)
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
    if (gone) return
    const animate = !isFirst || props.appear === true
    let entering!: ItemEntry[]
    // One operation: the `onMount` hooks of the new items run when all are in their places.
    runMount(container, () => {
      entering = mountNewItems(items, container, animate)
      reorderEntries(items, container)
    })

    // In its place by now, for a callback that measures.
    if (animate) {
      for (const { el } of entering) if (el && !gone) tell(props, 'onBeforeEnter', el)
    }
    if (!isFirst && oldPositions.size > 0) applyFlipMoves(oldPositions)
  })

  // Fire the effect once the container is in the DOM
  onMount(() => {
    ready.set(true)
  })

  onUnmount(() => {
    gone = true
    e.dispose()
    for (const entry of entries.values()) {
      // Stop what runs, so no frame or safety timer outlives the group and
      // onAfterEnter / onAfterLeave don't fire on a detached element.
      entry.cancelTransition?.()
      entry.cancelMove?.()
      _endRest(entry.row, entry.cleanup)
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
