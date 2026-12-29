import type { VNode } from '@pyreon/core'
import { createRef, h, mergeProps, Show } from '@pyreon/core'
import { _keepErrorsIn } from '@pyreon/core/internal'
import { runUntracked, signal, watch } from '@pyreon/reactivity'
import { readLive, resolveLive } from '../live-prop'
import type { TransitionCallbacks, TransitionStage } from '../types'
import { animatedElement } from '../animated-element'
import useAnimationEnd from '../useAnimationEnd'
import { useReducedMotion } from '../useReducedMotion'
import { consumerRef, mergeRefs } from '../utils'
import { decoratedProps, giveBack, shownRef } from '../live-decoration'
import type { KineticConfig } from './types'

type CollapseRendererProps = {
  config: KineticConfig
  htmlProps: Record<string, unknown>
  show: () => boolean
  /** Construction-time — a first-mount question, spent once the ref wires up. */
  appear?: boolean | undefined
  /** Live: the animation-end deadline is re-armed per cycle. */
  timeoutMs?: number | (() => number | undefined) | undefined
  /** Live: written to `style.transition` on every stage change. */
  transition?: string | (() => string | undefined) | undefined
  /** A LIVE HOLDER — read each entry through `readLive` at the point of call. */
  callbacks: Partial<TransitionCallbacks>
  children: VNode | VNode[]
}

/** What the wrapper has as long as it is not open. */
const CUT_OFF = { overflow: 'hidden' } as const

/**
 * Renders a height-animated collapse. The config.tag becomes the outer
 * wrapper (overflow:hidden + animated height). An inner div measures
 * scrollHeight for the target value.
 */
const CollapseRenderer = ({
  config,
  htmlProps,
  show,
  appear,
  timeoutMs: timeout,
  transition,
  callbacks,
  children,
}: CollapseRendererProps): VNode | null => {
  const reducedMotion = useReducedMotion()
  let wrapperRef: { current: HTMLElement | null } = createRef<HTMLElement>()

  // `appear` is a construction-time question (see the prop doc); the other two
  // are accessors resolved at each point of USE, so a prop that arrived as a
  // compiler `_rp` getter is re-read per cycle rather than frozen at setup.
  const effectiveAppear = appear ?? config.appear ?? false
  const effectiveTimeout = () => resolveLive(timeout) ?? config.timeoutMs ?? 5000
  const effectiveTransition = () =>
    resolveLive(transition) ?? config.transition ?? 'height 300ms ease'

  const initialShow = show()
  const needsAppear = effectiveAppear && initialShow
  const stage = signal<TransitionStage>(initialShow ? 'entered' : 'hidden')
  const shown = animatedElement<HTMLDivElement>(stage)
  const contentRef = shown.ref
  let isInitialMount = true
  let appearTriggered = false

  // Intercept ref assignment to trigger appear after all refs are wired
  if (needsAppear) {
    const orig = wrapperRef
    const proxy = { current: null as HTMLElement | null }
    Object.defineProperty(proxy, 'current', {
      get() {
        return orig.current
      },
      set(node: HTMLElement | null) {
        orig.current = node
        if (node && !appearTriggered) {
          appearTriggered = true
          queueMicrotask(() => stage.set('entering'))
        }
      },
    })
    wrapperRef = proxy
  }

  // What is on its way out, or hidden, does not replace the page around it when it fails.
  let isOut = false
  _keepErrorsIn(() => isOut)

  // State machine transitions
  watch(
    show,
    (showVal) => {
      if (isInitialMount) {
        isInitialMount = false
        // appear case is handled by ref proxy above
        return
      }
      isOut = !showVal

      // `show` is a computed boolean, so each run after the first is a change
      // of it (see useTransitionState.ts).
      const currentStage = runUntracked(() => stage())
      if (showVal && (currentStage === 'hidden' || currentStage === 'leaving')) {
        stage.set('entering')
      } else {
        stage.set('leaving')
      }
    },
    { immediate: true },
  )

  // Animate height
  watch(
    shown.stage,
    (currentStage) => {
      const wrapper = wrapperRef.current
      const content = contentRef.current
      // Reduced motion measures nothing, so it needs only the wrapper.
      if (!wrapper) return

      if (reducedMotion()) {
        if (currentStage === 'entering') {
          readLive<TransitionCallbacks['onEnter']>(callbacks, 'onEnter')?.()
          wrapper.style.height = 'auto'
          giveBack(wrapper, htmlProps, CUT_OFF)
          readLive<TransitionCallbacks['onAfterEnter']>(callbacks, 'onAfterEnter')?.()
          stage.set('entered')
        } else if (currentStage === 'leaving') {
          readLive<TransitionCallbacks['onLeave']>(callbacks, 'onLeave')?.()
          wrapper.style.height = '0px'
          wrapper.style.overflow = 'hidden'
          readLive<TransitionCallbacks['onAfterLeave']>(callbacks, 'onAfterLeave')?.()
          stage.set('hidden')
        }

        return
      }

      if (!content) return

      if (currentStage === 'entering') {
        readLive<TransitionCallbacks['onEnter']>(callbacks, 'onEnter')?.()
        const height = content.scrollHeight
        wrapper.style.transition = 'none'
        wrapper.style.height = '0px'
        wrapper.style.overflow = 'hidden'
        // Force reflow
        void wrapper.offsetHeight
        wrapper.style.transition = effectiveTransition()
        wrapper.style.height = `${height}px`
      }

      if (currentStage === 'leaving') {
        readLive<TransitionCallbacks['onLeave']>(callbacks, 'onLeave')?.()
        const height = content.scrollHeight
        wrapper.style.transition = 'none'
        wrapper.style.height = `${height}px`
        wrapper.style.overflow = 'hidden'
        // Force reflow
        void wrapper.offsetHeight
        wrapper.style.transition = effectiveTransition()
        wrapper.style.height = '0px'
      }
    },
    { immediate: true },
  )

  useAnimationEnd({
    ref: wrapperRef,
    active: () => (shown.stage() === 'entering' || shown.stage() === 'leaving') && !reducedMotion(),
    timeoutMs: effectiveTimeout,
    onEnd: () => {
      const wrapper = wrapperRef.current
      // `onEnd` only fires while `active` is true (stage ∈ {entering, leaving}),
      // so the `else` is necessarily the leaving case — a plain `else` avoids
      // an unreachable `else if (stage() === 'leaving')` false arm.
      if (stage() === 'entering') {
        if (wrapper) {
          wrapper.style.height = 'auto'
          giveBack(wrapper, htmlProps, { ...CUT_OFF, transition: wrapper.style.transition })
        }
        readLive<TransitionCallbacks['onAfterEnter']>(callbacks, 'onAfterEnter')?.()
        stage.set('entered')
      } else {
        readLive<TransitionCallbacks['onAfterLeave']>(callbacks, 'onAfterLeave')?.()
        stage.set('hidden')
      }
    },
  })

  const shouldRender = () => stage() !== 'hidden'

  // The `height` ternary's final `: {}` tail fires only for the transient
  // entering/leaving stage during a live re-render — reachable only when
  // mounted + animating (real Chromium: kinetic.browser.test.tsx). SSR is
  // one-shot at entered (height:auto) / hidden (height:0px). Split across
  // lines so a single `/* v8 ignore next */` targets ONLY the unreachable
  // tail, leaving the two SSR-covered `?` arms measured.
  // Merged into the user's style by `decoratedProps` below, which keeps that
  // style live (#5197).
  const collapseStyle = {
    ...(stage() === 'entered' ? {} : CUT_OFF),
    ...(stage() === 'hidden'
      ? { height: '0px' }
      : stage() === 'entered'
        ? { height: 'auto' }
        : /* v8 ignore next */ {}),
  }


  // Initially-visible Collapses keep the original Show-gated inner content,
  // preserving the runtime-unmount semantic that frees the inner subtree
  // when the collapse is closed long-term. The SSR bug fires only when
  // `show: () => false` at setup — the outer wrapper renders (with
  // `height: 0; overflow: hidden`) but its children are stripped by the
  // inner `<Show when={false}>` → empty wrapper in the prerendered HTML.
  // Bad for SEO / social scrapers / accessibility / no-JS.
  //
  // Mirrors the fix shape applied to `<Transition>`,
  // `TransitionRenderer`, and `TransitionItem`. Ecosystem norm:
  // content is structural, animation is visual.
  //
  // For initially-hidden Collapses, the inner content always renders —
  // the outer wrapper's `height: 0px; overflow: hidden` already provides
  // the visual hiding (genuinely layout-safe — no flex slot collapse;
  // the outer wrapper participates in flex as a 0-height box, which is
  // the standard CSS collapse behavior). When `show` flips true, the
  // existing `watch(stage)` measures `content.scrollHeight` and animates
  // height from 0 → that value — no change to the animation path.
  //
  // Trade-off: for initially-hidden Collapses, the inner subtree is
  // ALWAYS mounted (never unmounted after a later close). Initially-
  // visible Collapses keep the unmount behavior. Matches the trade-off
  // documented across the other three kinetic renderers.
  const wasInitiallyShown = show()
  const innerContent = wasInitiallyShown ? (
    <Show when={shouldRender}>
      <div ref={contentRef}>{children}</div>
    </Show>
  ) : (
    <div ref={contentRef}>{children}</div>
  )

  // mergeProps (descriptor-preserving) instead of `{ ...htmlProps }` —
  // every non-style HTML attr keeps its reactive getter; ref + the
  // collapse-controlled style come last so they win (mergeProps is
  // last-source-wins). `decoratedProps` seeds the first render with the
  // user's style plus the collapse's height/overflow and applies later
  // changes to the user's style per declaration, never touching the
  // height/overflow/transition the animation writes (their values are not
  // the user's; see live-track.ts).
  //
  // The internal ref winning would drop the consumer's own `ref`, so it is
  // merged in — `wrapperRef` stays an OBJECT for `useAnimationEnd`.
  const refs = mergeRefs<HTMLElement>(wrapperRef, consumerRef<HTMLElement>(htmlProps))

  return h(
    config.tag,
    mergeProps(
      htmlProps,
      decoratedProps(
        htmlProps,
        { style: collapseStyle },
        wasInitiallyShown ? shownRef(htmlProps, { style: CUT_OFF }, refs) : refs,
      ),
    ),
    innerContent,
  )
}

export default CollapseRenderer
