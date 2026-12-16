import type { VNode } from '@pyreon/core'
import { createRef, cx, Show } from '@pyreon/core'
import { watch } from '@pyreon/reactivity'
import { readCallbacks, readLive, resolveLive } from '../live-prop'
import { decorationClass, decorationStyle, liveDecorationRef } from '../live-decoration'
import type { ClassTransitionProps, StyleTransitionProps, TransitionCallbacks } from '../types'
import useAnimationEnd from '../useAnimationEnd'
import { useReducedMotion } from '../useReducedMotion'
import { applyReducedMotionEnd } from '../reduced-motion'
import useTransitionState from '../useTransitionState'
import {
  addClasses,
  cloneVNode,
  consumerRef,
  mergeRefs,
  mergeStyles,
  nextFrame,
  removeClasses,
  resolveChildren,
  setTransition,
} from '../utils'

type TransitionItemProps = ClassTransitionProps &
  StyleTransitionProps &
  TransitionCallbacks & {
    show: () => boolean
    /** Construction-time — a first-mount question, spent once the ref wires up. */
    appear?: boolean | undefined
    unmount?: boolean | undefined
    /** Live: the animation-end deadline is re-armed per cycle. */
    timeout?: number | (() => number | undefined) | undefined
    delay?: number | undefined
    children: VNode
  }

const applyEnter = (el: HTMLElement, config: ClassTransitionProps & StyleTransitionProps) => {
  // Symmetric to applyLeave: clear residual leave-cycle classes — including
  // the `leaveTo`/`enterFrom` class the SSR/initially-hidden render path
  // inlines (see the `wasInitiallyShown` branch below). Without this, the
  // SSR-baked hidden class would compete with `enterTo`'s CSS rules.
  removeClasses(el, config.leave)
  removeClasses(el, config.leaveFrom)
  removeClasses(el, config.leaveTo)

  addClasses(el, config.enter)
  addClasses(el, config.enterFrom)
  if (config.enterStyle) Object.assign(el.style, config.enterStyle)
  if (config.enterTransition) setTransition(el, config.enterTransition)

  return nextFrame(() => {
    removeClasses(el, config.enterFrom)
    addClasses(el, config.enterTo)
    if (config.enterToStyle) Object.assign(el.style, config.enterToStyle)
  })
}

const applyLeave = (el: HTMLElement, config: ClassTransitionProps & StyleTransitionProps) => {
  removeClasses(el, config.enter)
  removeClasses(el, config.enterTo)

  addClasses(el, config.leave)
  addClasses(el, config.leaveFrom)
  if (config.leaveStyle) Object.assign(el.style, config.leaveStyle)
  if (config.leaveTransition) setTransition(el, config.leaveTransition, 'leave')

  return nextFrame(() => {
    removeClasses(el, config.leaveFrom)
    addClasses(el, config.leaveTo)
    if (config.leaveToStyle) Object.assign(el.style, config.leaveToStyle)
  })
}

const applyReducedMotion = (
  stage: string,
  callbacks: Partial<TransitionCallbacks>,
  complete: () => void,
  // Lands the element on the END state (see `applyReducedMotionEnd`) between
  // the two callbacks, so `onEnter` sees the start and `onAfterEnter` the end.
  settle: () => void,
) => {
  if (stage === 'entering') {
    callbacks.onEnter?.()
    settle()
    callbacks.onAfterEnter?.()
    complete()
  } else if (stage === 'leaving') {
    callbacks.onLeave?.()
    settle()
    callbacks.onAfterLeave?.()
    complete()
  }
}

/**
 * Internal per-child transition component. Used by StaggerRenderer and
 * GroupRenderer to give each child its own animation state.
 *
 * Uses cloneVNode to inject ref onto the child — the child must accept ref.
 */
const TransitionItem = (props: TransitionItemProps): VNode | null => {
  // The Pyreon compiler wraps `{cloneVNode(child, {...})}` JSX child
  // expressions in StaggerRenderer/GroupRenderer as `() => cloneVNode(...)`
  // (prop-inlining for reactivity — see `resolveChildren` jsdoc). At this
  // boundary `props.children` therefore arrives as a FUNCTION instead of a
  // VNode. cloneVNode-on-a-function silently produces `{type: undefined,
  // props: {ref: ...}}` (spreading a function yields no own properties
  // because functions have none enumerable), which mountElement renders
  // as a literal `<undefined>` tag in the DOM — the SSG'd `<h1>Hello</h1>`
  // becomes an empty `<undefined></undefined>` post-hydrate (reproducer:
  // bokisch.com Intro section). Resolve eagerly so the entire body below
  // can treat `child` as a static VNode.
  const child = resolveChildren(props.children) as VNode
  const appear = props.appear ?? false
  const unmount = props.unmount ?? true
  // Accessor: resolved inside `useAnimationEnd`'s watch, once per active cycle.
  const timeout = () => resolveLive(props.timeout) ?? 5000

  const reducedMotion = useReducedMotion()
  const { stage, ref: stateRef, shouldMount, complete } = useTransitionState({
    show: props.show,
    appear,
  })

  const elementRef = createRef<HTMLElement>()
  // The child's own `ref` (callback or object) is forwarded: `cloneVNode` below
  // sets `ref: mergedRef` over the child's props, which would otherwise drop it.
  const mergedRef = mergeRefs(
    elementRef,
    stateRef,
    consumerRef<HTMLElement>((child?.props ?? {}) as Record<string, unknown>),
  )

  // The four callbacks are read at the POINT OF CALL (`readCallbacks(props)` /
  // `readLive(props, …)` below), never captured here: StaggerRenderer and
  // GroupRenderer forward a thunk that re-reads the user's live holder, and a
  // snapshot taken at setup would freeze it right back.
  //
  // `transitionConfig` below IS captured, and that is correct for this
  // component alone: TransitionItem is internal and its two callers pass
  // `config.*` — values accumulated by the `.preset()` / `.enter()` chain at
  // component-DEFINITION time, which no JSX prop can make reactive. If this
  // ever takes user props directly it needs `Transition.tsx`'s per-cycle read.
  const transitionConfig = {
    enter: props.enter,
    enterFrom: props.enterFrom,
    enterTo: props.enterTo,
    leave: props.leave,
    leaveFrom: props.leaveFrom,
    leaveTo: props.leaveTo,
    enterStyle: props.enterStyle,
    enterToStyle: props.enterToStyle,
    enterTransition: props.enterTransition,
    leaveStyle: props.leaveStyle,
    leaveToStyle: props.leaveToStyle,
    leaveTransition: props.leaveTransition,
  }

  useAnimationEnd({
    ref: elementRef,
    active: () => (stage() === 'entering' || stage() === 'leaving') && !reducedMotion(),
    timeout,
    onEnd: () => {
      // `onEnd` only fires while `active` is true (stage ∈ {entering, leaving}),
      // so the `else` is necessarily the leaving case — a plain `else` avoids
      // an unreachable `else if (stage() === 'leaving')` false arm. See the
      // matching note in Transition.tsx.
      if (stage() === 'entering') {
        readLive<TransitionCallbacks['onAfterEnter']>(props, 'onAfterEnter')?.()
      } else {
        readLive<TransitionCallbacks['onAfterLeave']>(props, 'onAfterLeave')?.()
      }
      complete()
    },
  })

  watch(
    () => stage(),
    (currentStage) => {
      const el = elementRef.current
      if (!el) return

      if (reducedMotion()) {
        applyReducedMotion(currentStage, readCallbacks(props), complete, () =>
          applyReducedMotionEnd(el, currentStage, transitionConfig),
        )

        return
      }

      if (currentStage === 'entering') {
        readLive<TransitionCallbacks['onEnter']>(props, 'onEnter')?.()
        return applyEnter(el, transitionConfig)
      }

      if (currentStage === 'leaving') {
        readLive<TransitionCallbacks['onLeave']>(props, 'onLeave')?.()
        return applyLeave(el, transitionConfig)
      }

      if (currentStage === 'entered') {
        // Untracked like every other config read in a stage watch, for the
        // reason in `live-prop.ts` — even though both callers pass a static
        // `config.*` today, so there is no getter here to fire.
        removeClasses(el, readLive<string>(props, 'enter'))
        el.style.transition = ''
      }
    },
    { immediate: true },
  )

  // Initially-visible items keep the original Show-gated mount, preserving
  // the documented runtime-unmount semantic for visible→hidden. The SSR
  // bug (children dropped from prerendered HTML) only fires for the
  // initially-HIDDEN case below, where `<Show when={false}>` renders `null`
  // on the server. For Stagger/Group usage at SSR (when the parent's
  // `show: () => false`), each per-item TransitionItem hit this and
  // dropped its child — full list missing from prerendered HTML.
  //
  // Mirrors the fix in `<Transition>` and `TransitionRenderer`.
  // Ecosystem norm: content is structural, animation is visual.
  const wasInitiallyShown = props.show()

  if (wasInitiallyShown) {
    return (
      <Show
        when={shouldMount}
        fallback={
          unmount
            ? null
            : cloneVNode(child, {
                ref: mergedRef,
                style: mergeStyles(
                  decorationStyle((child?.props ?? {}) as object),
                  { display: 'none' },
                ),
              })
        }
      >
        {cloneVNode(child, { ref: mergedRef })}
      </Show>
    )
  }

  // Initially-hidden path — always emit the child with hidden-state class +
  // style inlined. `leaveTo`/`leaveToStyle` (explicit hidden-end state)
  // wins; falls back to `enterFrom`/`enterStyle` (pre-enter state — covers
  // both class-based scroll-reveal AND the preset path, where
  // `@pyreon/kinetic-presets` factories populate `enterStyle` as the
  // hidden state but may not set `leaveToStyle`).
  //
  // Trade-off: for an initially-hidden item, `unmount: true` no longer
  // triggers a true DOM removal after a later leave animation completes.
  // Initially-visible items keep the unmount semantic.
  const hiddenClass = props.leaveTo ?? props.enterFrom
  const hiddenStyle = props.leaveToStyle ?? props.enterStyle
  const childProps = (child?.props ?? {}) as Record<string, unknown>
  // The child's class and style as they are now; `liveDecorationRef` applies
  // their later changes without touching kinetic's own classes (#5197).
  const childClass = decorationClass(childProps)
  const mergedClass = hiddenClass
    ? cx([childClass, hiddenClass])
    : undefined
  const mergedStyle = mergeStyles(decorationStyle(childProps), hiddenStyle)

  const liveRef = liveDecorationRef(childProps, [
    ...(mergedClass !== undefined ? (['class'] as const) : []),
    ...(mergedStyle !== undefined ? (['style'] as const) : []),
  ])
  const extra: Record<string, unknown> = { ref: liveRef ? mergeRefs(mergedRef, liveRef) : mergedRef }
  if (mergedClass !== undefined) extra.class = mergedClass
  if (mergedStyle !== undefined) extra.style = mergedStyle

  return cloneVNode(child, extra)
}

export default TransitionItem
