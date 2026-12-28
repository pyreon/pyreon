// Web implementation of `<Transition>` — animate a subtree in and out.

import { onUnmount } from '@pyreon/core'
import type { VNode } from '@pyreon/core'
import { renderEffect, runUntracked } from '@pyreon/reactivity'
import type { TransitionEasing, TransitionPreset, TransitionProps } from '../types/animation'
import { contentOf, draw, styleOf, valueOf } from './passthrough'

/** Mirrors the native `normalizePresetName` — lower-case, strip `-`/`_`. */
const normalizePreset = (name: string | undefined): string =>
  name === undefined ? '' : name.toLowerCase().replace(/[-_]/g, '')

/** The hidden end of a preset. The shown end is always opacity 1 / no transform. */
interface HiddenState {
  opacity: string
  transform: string
}

/**
 * Preset → hidden state, mirroring `swiftTransitionForName` /
 * `kotlinTransitionForName` value-for-value.
 *
 * Direction is the direction of TRAVEL, so a "slide-up" rises INTO place
 * and therefore STARTS below (`translateY(100%)`), matching SwiftUI's
 * `.move(edge: .bottom)` and Compose's `slideInVertically { it }`.
 * A percentage translate is the web spelling of "its own full size",
 * which is what both native forms use.
 *
 * `scale(0)` matches both platforms' defaults (`AnyTransition.scale` is
 * `.scale(scale: 0)`; Compose's `scaleIn()` defaults `initialScale = 0f`).
 * Every preset except the bare fade combines with opacity, exactly as
 * both emitters do via `.combined(with: .opacity)` / `+ fadeIn(...)`.
 *
 * An unrecognized name falls back to a fade — the same graceful answer
 * the emitters give (they additionally warn; here the closed
 * `TransitionPreset` union means a typo is a build error instead).
 */
function hiddenStateFor(name: string | undefined): HiddenState {
  switch (normalizePreset(name)) {
    case 'scale':
    case 'scalein':
      return { opacity: '0', transform: 'scale(0)' }
    case 'slideup':
      return { opacity: '0', transform: 'translateY(100%)' }
    case 'slidedown':
      return { opacity: '0', transform: 'translateY(-100%)' }
    case 'slideleft':
      return { opacity: '0', transform: 'translateX(100%)' }
    case 'slideright':
      return { opacity: '0', transform: 'translateX(-100%)' }
    default:
      return { opacity: '0', transform: 'none' }
  }
}

const DEFAULT_DURATION_MS = 300
const DEFAULT_EASING: TransitionEasing = 'ease-in-out'
/** Only these two properties animate, so only these two are armed. */
const ANIMATED_PROPERTIES = 'opacity, transform'

/**
 * A `spring` timing as CSS: the curve sampled from the same damped spring the
 * native targets run (SwiftUI's definition — `responseMs` is the period of the
 * undamped oscillation, damping fraction `1 - bounce`), and the time it takes
 * to settle within 0.1% of its target, which is how long the transition runs.
 * Exported for its unit test.
 */
export function springTiming(responseMs: number, bounce: number): { ms: number; css: string } {
  const zeta = 1 - Math.min(Math.max(bounce, 0), 0.99)
  const w0 = (2 * Math.PI) / (Math.max(responseMs, 1) / 1000)
  const position = (t: number): number => {
    if (zeta >= 1) return 1 - (1 + w0 * t) * Math.exp(-w0 * t)
    const wd = w0 * Math.sqrt(1 - zeta * zeta)
    return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t))
  }

  // The envelope bounds every later deviation, so the first time it drops
  // under the tolerance is when the spring has settled for good.
  const envelope = (t: number): number =>
    zeta >= 1 ? (1 + w0 * t) * Math.exp(-w0 * t) : Math.exp(-zeta * w0 * t) / Math.sqrt(1 - zeta * zeta)
  let settle = 0
  while (envelope(settle) > 0.001 && settle < 10) settle += 0.001
  const stops: string[] = []
  const samples = 40
  for (let i = 0; i <= samples; i++) stops.push(String(Math.round(position((settle * i) / samples) * 1000) / 1000))
  stops[samples] = '1'

  return { ms: Math.round(settle * 1000), css: `linear(${stops.join(', ')})` }
}

/**
 * One side's CSS timing. A spring runs until it SETTLES, so its transition
 * (and the settle timer) last longer than `duration`, which is its response.
 */
function sideTiming(ms: number, easing: TransitionEasing, bounce: number | undefined): { ms: number; css: string } {
  return easing === 'spring' ? springTiming(ms, bounce ?? 0) : { ms, css: easing }
}

/**
 * Headroom for the `transitionend` safety timer. `transitionend` can
 * legitimately never fire — a zero duration, an ancestor going
 * `display:none` mid-flight, or a `prefers-reduced-motion` user stylesheet
 * zeroing the duration all suppress it — so the settle must not depend on
 * it alone.
 */
const SETTLE_BUFFER_MS = 60

/**
 * `<Transition>` — animate content in and out of view.
 *
 * Compiles to:
 * - Web (this impl): a wrapper `<div>` whose `opacity` / `transform` are
 *   driven by real CSS transitions
 * - iOS (via PMTC): `ZStack { if show { Group { … }.transition(…) } }`
 *   `.animation(…, value: show)`
 * - Android (via PMTC): `AnimatedVisibility(visible = show, enter =, exit =)`
 *
 * ## Only LONGHANDS are ever assigned
 *
 * `el.style.transition = …` (the SHORTHAND) resets every longhand it
 * omits — `transition-delay` included — in spec-compliant engines, and
 * happy-dom does NOT model that reset, so the damage is invisible to a
 * unit test. `@pyreon/kinetic` shipped exactly that bug (it silently
 * erased per-child stagger delays). This impl writes
 * `transitionProperty` / `transitionDuration` / `transitionTimingFunction`
 * individually and never touches `transitionDelay`, so a consumer's own
 * delay survives untouched.
 *
 * ## Children stay mounted while hidden
 *
 * The hidden state is `display:none` on the wrapper, NOT an unmount. Two
 * reasons: an animation wrapper must never gate its children out of SSR
 * (the `@pyreon/kinetic` SSR rule — content is structural, animation is
 * visual), and it is the ecosystem norm (Framer Motion,
 * react-transition-group, react-spring all render children regardless of
 * animation state). `display:none` also removes the wrapper from flex/grid
 * layout entirely, so a hidden `<Transition>` inside a `<Stack gap>`
 * contributes no gap. On native the platform composes the children only
 * while visible; the observable contract — content present and animated
 * when `show`, absent to the eye and to assistive tech when not — matches.
 *
 * ## The initial render never animates
 *
 * Mounting with `show` already true paints the content at rest, matching
 * `AnimatedVisibility(visible = true)` on first composition and SwiftUI's
 * `.animation(_:value:)`, neither of which animates the first frame.
 */
export const Transition = (props: TransitionProps): VNode => {
  const getShow = (): boolean => valueOf(props.show)

  // Asked at the start of each animation, so a change counts from the next one. The native emitters want most of these
  // written out, and warn about a signal.
  const hidden = (): HiddenState => hiddenStateFor(props.name as TransitionPreset | undefined)
  const timing = (side: 'enter' | 'leave'): { ms: number; css: string } =>
    sideTiming(props[`${side}Duration`] ?? props.duration ?? DEFAULT_DURATION_MS, props[`${side}Easing`] ?? props.easing ?? DEFAULT_EASING, props.bounce)

  let el: HTMLElement | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let pendingDone: (() => void) | null = null
  // What the DOM currently reflects. Seeded from the setup-time value so
  // the very first effect run (which happens before `ref` fires) is a
  // no-op rather than a spurious animation.
  let applied = getShow()
  // The styles of the animation that are on the element. An app's `style` that changes meanwhile is written with them on top.
  const written: Record<string, string> = applied ? {} : { display: 'none', ...hidden() }
  /** What the app itself gives the element for one property, whichever way its `style` is written. */
  const appStyle = (node: HTMLElement, name: string): string => {
    const style = valueOf(styleOf(props, (read) => read(), () => ({})))
    const own = node.ownerDocument.createElement('div').style
    if (typeof style === 'string') own.cssText = style
    else Object.assign(own, style)

    return own.getPropertyValue(name)
  }
  /** Write styles of the animation. An empty one gives the property back to the app. */
  const put = (node: HTMLElement, styles: Record<string, string>): void => {
    for (const [name, value] of Object.entries(styles)) {
      if (value === '') delete written[name]
      else written[name] = value
      node.style.setProperty(name, value || appStyle(node, name))
    }
  }

  /**
   * Drop any in-flight completion. Clearing the timer here AND in
   * `settle` is the Class-I discipline: a `Promise.race`-shaped pair of
   * "whichever finishes first" paths must clear the loser on every exit.
   */
  const cancelPending = (): void => {
    pendingDone = null
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }

  const settle = (): void => {
    const done = pendingDone
    cancelPending()
    done?.()
  }

  /**
   * Arming a settle can never orphan the previous one: the clear lives
   * HERE rather than relying on every caller remembering `cancelPending`.
   * A responsibility a caller has to remember is one a future caller will
   * forget, and the cost is a leaked timer holding this closure — and the
   * element it captures — for the whole animation window.
   */
  const scheduleSettle = (ms: number, done: () => void): void => {
    cancelPending()
    pendingDone = done
    timer = setTimeout(settle, ms + SETTLE_BUFFER_MS)
  }

  // Longhands: see "Only LONGHANDS are ever assigned" above.
  const DISARMED = { 'transition-property': '', 'transition-duration': '', 'transition-timing-function': '' }
  const armed = ({ ms, css }: { ms: number; css: string }): Record<string, string> => ({
    'transition-property': ANIMATED_PROPERTIES,
    'transition-duration': `${ms}ms`,
    'transition-timing-function': css,
  })
  /** The shown end: what the app gives the element, or fully there. */
  const shownState = (node: HTMLElement): Record<string, string> => ({ opacity: appStyle(node, 'opacity') || '1', transform: appStyle(node, 'transform') || 'none' })

  /** Snap to an end state with no animation (initial paint / reconcile). */
  const applyResting = (node: HTMLElement, shown: boolean): void => {
    cancelPending()
    put(node, { ...DISARMED, ...(shown ? { display: '', opacity: '', transform: '' } : { display: 'none', ...hidden() }) })
  }

  /**
   * Read a geometry property to force a style + layout flush, so the
   * just-assigned "from" values become the transition's committed start.
   * Without it the browser coalesces both assignments into one style
   * recalculation and nothing animates.
   */
  const flushStyles = (node: HTMLElement): void => {
    node.getBoundingClientRect()
  }

  const enter = (node: HTMLElement): void => {
    cancelPending()
    const { ms, css } = timing('enter')
    // Laid out again first — a `display:none` element cannot transition,
    // and the hidden state has to be its committed starting point.
    put(node, { 'transition-property': 'none', display: '', ...hidden() })
    flushStyles(node)
    put(node, { ...armed({ ms, css }), ...shownState(node) })
    // Resting shown state carries no inline animation styles, so a
    // consumer's own CSS is back in charge once the enter completes.
    scheduleSettle(ms, () => put(node, { ...DISARMED, opacity: '', transform: '' }))
  }

  const leave = (node: HTMLElement): void => {
    cancelPending()
    const { ms, css } = timing('leave')
    put(node, { 'transition-property': 'none', ...shownState(node) })
    flushStyles(node)
    put(node, { ...armed({ ms, css }), ...hidden() })
    scheduleSettle(ms, () => put(node, { ...DISARMED, display: 'none' }))
  }

  const ref = (node: HTMLElement | null): void => {
    el = node
    if (node === null) return
    // `show` can change between setup and mount (the first effect run
    // happens while `el` is still null). Reconcile here so the mounted
    // DOM always reflects the CURRENT value, not the setup-time one.
    const now = getShow()
    if (now !== applied) {
      applied = now
      applyResting(node, now)
    }
  }

  renderEffect(() => {
    const next = getShow()
    const node = el
    if (node === null || next === applied) return
    applied = next
    // Only `show` starts an animation. What it reads is read, not followed.
    runUntracked(() => (next ? enter(node) : leave(node)))
  })

  /**
   * `transitionend` BUBBLES, so a child's own animation would otherwise
   * settle ours — filter to the wrapper itself. Both armed properties
   * fire, and `settle` is idempotent (it nulls `pendingDone` first), so
   * the second event is a no-op. An INTERRUPTED transition fires
   * `transitioncancel` rather than `transitionend`, and `cancelPending`
   * has already dropped that run's completion by then.
   */
  const onTransitionEnd = (e: Event): void => {
    if (e.target !== el) return
    settle()
  }

  onUnmount(cancelPending)

  // The hidden state is in the rendered markup, not applied after mount: SSR
  // must emit the hidden wrapper directly, or a server-rendered page flashes
  // its hidden content before hydration.
  return draw('div', props, { over: () => written, attrs: () => ({ ref, onTransitionEnd }) }, contentOf(props, 'children'))
}
