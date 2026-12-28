import { reportError } from '@pyreon/core'
import { runUntracked } from '@pyreon/reactivity'
import { _reportLater, _wake, type QueuedEffect } from '@pyreon/reactivity/internal'

/** How long after its computed end an animation is ended by the timer. */
const END_MARGIN = 50

/** The limit where the browser cannot tell what runs (no `getAnimations`). */
const EVENT_LIMIT = 5000

const canAsk = (el: HTMLElement): boolean => typeof el.getAnimations === 'function'

/** The page's animation clock: a phase owns what started at or after its own start. */
const clock = (el: HTMLElement): number => Number(el.ownerDocument.timeline?.currentTime)

/**
 * Which of `all` started since `since`. Left out: what ran before, what never
 * ends (a spinner), and what follows the scroll position instead of the clock.
 */
const startedSince = (el: HTMLElement, since: number, all: readonly Animation[]): Animation[] =>
  all.filter(
    (a) =>
      a.timeline === el.ownerDocument.timeline &&
      (a.startTime === null || Number(a.startTime) >= since) &&
      endOf(a) < Number.POSITIVE_INFINITY,
  )

const endOf = (a: Animation): number => Number(a.effect?.getComputedTiming().endTime ?? 0)

/** The time on its own clock that a running animation still needs. A paused one does not get there: 0. */
const leftOf = (a: Animation): number => (a.playState === 'running' ? endOf(a) - Number(a.currentTime) : 0)

/** One phase that starts in the next frame. */
interface Start {
  el: HTMLElement
  /** Sets the classes. */
  change: () => void
  /** Gets what runs on the element and inside it after that. */
  wait: (running: readonly Animation[]) => void
}

/** What starts in the next frame. `runStarts` takes it, so it holds no element for longer. */
let starts = new Set<Start>()

/** Everything that runs in the documents and shadow trees of `now`. Asking makes the browser apply the classes. */
const allRunning = (now: Set<Start>): Animation[] => {
  const roots = new Set([...now].map((start) => start.el.getRootNode()))

  // An element that is not on the page has no such root, and nothing runs on it.
  return [...roots].flatMap((root) => (root as Partial<Document>).getAnimations?.() ?? [])
}

/**
 * Starts all phases of a frame together, so the browser is asked twice, not
 * twice for each element: every question after a class change computes the
 * style again and lists all that runs, and 1,000 rows blocked the page for 2 s.
 *
 * A class change can run code of the app (a custom element's
 * `attributeChangedCallback`) that stops another start of this frame. That one
 * is deleted from `now`, and the loops then pass it by.
 */
const runStarts = (): void => {
  const now = starts
  starts = new Set()
  // A new element has no style yet. Asking applies its start classes, without
  // which there is nothing to start the transition from.
  allRunning(now)
  for (const start of now) start.change()
  const inside = new Map<Element, Animation[]>()
  for (const { el } of now) inside.set(el, [])
  for (const a of allRunning(now)) {
    let el = (a.effect as KeyframeEffect | null)?.target ?? null
    for (; el; el = el.parentElement) inside.get(el)?.push(a)
  }
  for (const start of now) start.wait(inside.get(start.el) ?? [])
  // The functions that stop a phase live as long as the phase, and know this set.
  now.clear()
}

/**
 * Returns the function that takes `start` back. Each asks for a frame and the
 * first one runs them all: so a frame that never comes (fake timers in a test)
 * stops nothing that starts later.
 */
const startNextFrame = (start: Start): (() => void) => {
  const mine = starts.add(start)
  const frame = requestAnimationFrame(runStarts)

  return () => {
    cancelAnimationFrame(frame)
    mine.delete(start)
  }
}

/**
 * Calls `onEnd` once, when everything of `all` that CSS started since `since`
 * has ended (a cancelled animation has ended). If that is
 * nothing, as without any CSS or with CSS that respects
 * `prefers-reduced-motion`, that is the next frame. Returns the function that
 * stops the wait.
 *
 * An old browser without `getAnimations` waits for the first end event, 5 s at
 * most. Test environments run no CSS: there a dispatched end event works too.
 */
const onCssEnd = (el: HTMLElement, since: number, all: readonly Animation[], onEnd: () => void): (() => void) => {
  let over = false
  let frame = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    over = true
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    el.removeEventListener('transitionend', end)
    el.removeEventListener('animationend', end)
  }
  const end = () => {
    // The animations' promises cannot be taken back, so they may come late.
    if (over) return
    stop()
    onEnd()
  }
  const asked = canAsk(el)
  const running = asked ? startedSince(el, since, all) : []
  // In a hidden tab no frame comes and the promises wait for it, so there the
  // time counts. In a visible one an animation may be slower than the time
  // (DevTools can slow it down): the timer then waits for the rest.
  const endInTime = () => {
    const left = Math.max(...running.map(leftOf))
    if (left > 0 && !el.ownerDocument.hidden) timer = setTimeout(endInTime, left + END_MARGIN)
    else end()
  }
  if (running.length > 0) {
    void Promise.allSettled(running.map((a) => a.finished)).then(end)
    timer = setTimeout(endInTime, Math.max(...running.map(endOf)) + END_MARGIN)
  } else {
    el.addEventListener('transitionend', end)
    el.addEventListener('animationend', end)
    if (asked) frame = requestAnimationFrame(end)
    else timer = setTimeout(end, EVENT_LIMIT)
  }

  return stop
}

/** `"opacity-0 scale-95"` is two classes, and a prop may be empty: `classList` throws for both. */
const words = (names: string): string[] => names.split(/\s+/).filter(Boolean)

type Way = 'enter' | 'leave'
type Step = 'From' | 'Active' | 'To'
type ClassProps = { name?: string } & { [K in `${Way}${Step}`]?: string }

/** The classes of a phase that starts now. The props are read now too, so `name` can say in which direction it goes. */
export const phaseClasses = (props: ClassProps, way: Way): string[] =>
  runUntracked(() => (['From', 'Active', 'To'] as const).map((step) => props[`${way}${step}`] ?? `${props.name ?? 'pyreon'}-${way}-${step.toLowerCase()}`))

/** The classes of a leave of `content`, which rests already. When a prop throws there is no leave, so the content goes on. */
export const leaveClasses = (props: ClassProps, content: QueuedEffect | null): string[] => {
  try {
    return phaseClasses(props, 'leave')
  } catch (err) {
    _wake(content)
    throw err
  }
}

/**
 * One phase in CSS classes, `names` in the order of `phaseClasses`: `active` (and `from`) now, `to` instead of `from`
 * in the next frame, and `onEnd` when what they started has ended.
 * Returns the function that stops it at any point before that, the frame that
 * has not run yet included: it takes the classes back and calls nothing.
 */
export const runCssPhase = (
  el: HTMLElement,
  names: readonly string[],
  onEnd: () => void,
): (() => void) => {
  const [from, active, to] = names.map(words) as [string[], string[], string[]]
  const since = clock(el)
  let stopWait: (() => void) | undefined
  let isStopped = false
  const stop = () => {
    isStopped = true
    takeBack()
    stopWait?.()
    el.classList.remove(...from, ...active, ...to)
  }
  const putOn = () => {
    if (!isStopped) el.classList.add(...from, ...active)
  }
  putOn()
  // A class binding of the element that runs later in this update writes over them.
  _reportLater(putOn)
  const takeBack = startNextFrame({
    el,
    change: () => {
      // `active` last: it may share a class with `from`.
      el.classList.remove(...from)
      el.classList.add(...to, ...active)
    },
    wait: (running) => {
      stopWait = onCssEnd(el, since, running, () => {
        el.classList.remove(...active, ...to)
        onEnd()
      })
    },
  })

  return stop
}

/** A FLIP move: in the next frame `moveClass` instead of the inline styles that hold the old position. */
export const runCssMove = (el: HTMLElement, moveClass: string, onEnd: () => void): (() => void) => {
  const move = words(moveClass)
  let stopWait: (() => void) | undefined
  const release = () => {
    el.style.transform = ''
    el.style.transition = ''
  }
  const stop = () => {
    takeBack()
    stopWait?.()
    el.classList.remove(...move)
    release()
  }
  let since = 0
  const takeBack = startNextFrame({
    el,
    change: () => {
      since = clock(el)
      el.classList.add(...move)
      release()
    },
    wait: (running) => {
      stopWait = onCssEnd(el, since, running, () => {
        el.classList.remove(...move)
        onEnd()
      })
    },
  })

  return stop
}

type Callback = 'onBeforeEnter' | 'onAfterEnter' | 'onBeforeLeave' | 'onAfterLeave'

/**
 * Calls the app's callback. One that throws is logged and reported, and the
 * phase goes on: an entering element still appears, a leaving one still goes.
 */
export const tell = (props: { [K in Callback]?: ((el: HTMLElement) => void) | undefined }, name: Callback, el: HTMLElement): void => {
  try {
    runUntracked(() => props[name]?.(el))
  } catch (error) {
    console.error(`[Pyreon] Error in ${name} of a transition:`, error)
    reportError({ component: 'Transition', phase: 'effect', error, timestamp: Date.now() })
  }
}
