/**
 * When a phase of a transition is over. happy-dom runs no CSS, so what runs on
 * the page is made here; `transition-css-end.browser.test.tsx` has real CSS.
 */
import { registerErrorHandler } from '@pyreon/core'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runCssMove, runCssPhase, tell } from '../css-phase'

const timeline = { currentTime: 1000 }
let running: Animation[] = []
let asked = 0
let hidden = false
let box: HTMLElement
let el: HTMLElement
let onEnd: ReturnType<typeof vi.fn<() => void>>

interface Made {
  end?: number
  startTime?: number | null
  playState?: string
  on?: unknown
}

/** An animation that CSS started on `target`, and `finish` to let it end. */
function animate(target: Element, { end = 100, startTime = timeline.currentTime, playState = 'running', on = timeline }: Made = {}) {
  let finish!: () => void
  const finished = new Promise<void>((resolve) => {
    finish = resolve
  })
  const made = { timeline: on, startTime, playState, currentTime: 0, finished, effect: { target, getComputedTiming: () => ({ endTime: end }) } }
  running.push(made as unknown as Animation)

  return Object.assign(made, { finish })
}

const settled = () => vi.advanceTimersByTimeAsync(0)
const frame = () => vi.advanceTimersToNextFrame()
/** Their order says nothing. */
const classes = (one = el) => [...one.classList].sort().join(' ')
const phase = (target = el, done: () => void = onEnd) => runCssPhase(target, ['from', 'active now', 'to'], done)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] })
  running = []
  asked = 0
  hidden = false
  timeline.currentTime = 1000
  Object.defineProperties(document, {
    timeline: { configurable: true, get: () => timeline },
    hidden: { configurable: true, get: () => hidden },
    getAnimations: {
      configurable: true,
      value: () => {
        asked++

        return running
      },
    },
  })
  box = document.body.appendChild(document.createElement('div'))
  el = box.appendChild(document.createElement('p'))
  onEnd = vi.fn<() => void>()
})

afterEach(() => {
  box.remove()
  for (const key of ['timeline', 'hidden', 'getAnimations']) Reflect.deleteProperty(document, key)
  vi.useRealTimers()
})

describe('a phase in CSS classes', () => {
  it('has its start classes now, and its end classes from the next frame until all has ended', async () => {
    phase()
    expect(classes()).toBe('active from now')
    const [short, long] = [animate(el), animate(el, { end: 200 })]
    frame()
    expect(classes()).toBe('active now to')
    short.finish()
    await settled()
    expect(onEnd).not.toHaveBeenCalled()
    long.finish()
    await settled()
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(el.className).toBe('')
    // Its timer is gone too.
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps a class that the start and the whole phase share', () => {
    runCssPhase(el, ['start both', 'both', 'end'], onEnd)
    frame()
    expect(classes()).toBe('both end')
  })

  it.each<[string, Made]>([
    ['ran before', { startTime: 999 }],
    ['never ends', { end: Number.POSITIVE_INFINITY }],
    ['follows the scroll position', { on: { currentTime: 1000 } }],
  ])('does not wait for what %s', (_, made) => {
    animate(el, made)
    phase()
    frame()
    expect(onEnd).not.toHaveBeenCalled()
    frame()
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('waits for what has no start time yet', async () => {
    phase()
    const made = animate(el, { startTime: null })
    frame()
    frame()
    expect(onEnd).not.toHaveBeenCalled()
    made.finish()
    await settled()
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('waits for what runs inside the element, and not for what runs around it', async () => {
    const inside = animate(el.appendChild(document.createElement('b')))
    animate(box)
    phase()
    frame()
    frame()
    expect(onEnd).not.toHaveBeenCalled()
    inside.finish()
    await settled()
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('ends an animation by the time when its promise does not come', () => {
    phase()
    animate(el).currentTime = 100
    frame()
    vi.advanceTimersByTime(149)
    expect(onEnd).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('waits for the rest of one that is slower than the time, in a page that is seen', () => {
    phase()
    const made = animate(el)
    frame()
    made.currentTime = 40
    vi.advanceTimersByTime(150)
    expect(onEnd).not.toHaveBeenCalled()
    made.currentTime = 100
    vi.advanceTimersByTime(60 + 50)
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it.each<[string, () => void]>([
    ['a hidden page', () => (hidden = true)],
    ['an animation that is paused', () => ((running[0] as { playState: string }).playState = 'paused')],
  ])('does not wait for the rest in %s', (_, change) => {
    phase()
    animate(el)
    frame()
    change()
    vi.advanceTimersByTime(150)
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('takes its classes back and tells nobody when it is stopped before its frame', () => {
    const stop = phase()
    const other = box.appendChild(document.createElement('p'))
    phase(other, () => {})
    stop()
    expect(el.className).toBe('')
    frame()
    frame()
    expect(el.className).toBe('')
    expect(onEnd).not.toHaveBeenCalled()
  })

  it('takes its classes back and tells nobody when it is stopped while it runs', async () => {
    const stop = phase()
    const made = animate(el)
    frame()
    stop()
    expect(el.className).toBe('')
    made.finish()
    await settled()
    vi.advanceTimersByTime(1000)
    expect(onEnd).not.toHaveBeenCalled()
  })

  it('starts all phases of a frame together, and asks the browser twice for them', () => {
    const others = [1, 2, 3].map(() => box.appendChild(document.createElement('p')))
    for (const one of [el, ...others]) phase(one)
    frame()
    expect(others.map(classes)).toEqual(Array(3).fill('active now to'))
    expect(asked).toBe(2)
    frame()
    expect(onEnd).toHaveBeenCalledTimes(4)
  })

  it('passes by a phase that the class change of another one has stopped', () => {
    let stop: (() => void) | undefined
    customElements.define(
      'stops-another',
      class extends HTMLElement {
        static observedAttributes = ['class']

        attributeChangedCallback(): void {
          stop?.()
        }
      },
    )
    phase(box.appendChild(document.createElement('stops-another')), () => {})
    stop = phase()
    frame()
    frame()
    expect(el.className).toBe('')
    expect(onEnd).not.toHaveBeenCalled()
  })

  it.each([undefined, 'transitionend', 'animationend'])('waits for the first end event where nobody can tell what runs (%s)', (name) => {
    Object.assign(el, { getAnimations: undefined })
    phase()
    frame()
    vi.advanceTimersByTime(4999)
    expect(onEnd).not.toHaveBeenCalled()
    if (name) el.dispatchEvent(new Event(name))
    else vi.advanceTimersByTime(1)
    expect(onEnd).toHaveBeenCalledTimes(1)
  })
})

describe('a move', () => {
  beforeEach(() => {
    el.style.transform = 'translate(5px)'
    el.style.transition = 'none'
  })

  it('lets go of the old position in the next frame, and counts from there', async () => {
    runCssMove(el, 'move', onEnd)
    expect([el.className, el.style.transform]).toEqual(['', 'translate(5px)'])
    animate(el)
    timeline.currentTime = 1016
    const made = animate(el)
    frame()
    expect([el.className, el.style.transform, el.style.transition]).toEqual(['move', '', ''])
    made.finish()
    await settled()
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(el.className).toBe('')
  })

  it.each([0, 1])('leaves nothing on the element when it is stopped after %i frames', (frames) => {
    const stop = runCssMove(el, 'move', onEnd)
    animate(el)
    if (frames) frame()
    stop()
    vi.advanceTimersByTime(1000)
    expect([el.className, el.style.transform, el.style.transition]).toEqual(['', '', ''])
    expect(onEnd).not.toHaveBeenCalled()
  })
})

describe('the callbacks of the app', () => {
  it('get the element, and one that throws is reported', () => {
    const errors = spyOnErrors()
    const reported = vi.fn()
    const stop = registerErrorHandler(reported)
    const onAfterEnter = vi.fn()
    tell({ onAfterEnter }, 'onAfterEnter', el)
    tell({}, 'onAfterLeave', el)
    expect(onAfterEnter.mock.calls).toEqual([[el]])
    expect(errors).not.toHaveBeenCalled()
    const error = new Error('from the app')
    tell(
      {
        onBeforeLeave: () => {
          throw error
        },
      },
      'onBeforeLeave',
      el,
    )
    expect(errors.mock.calls[0]).toEqual([expect.stringContaining('onBeforeLeave'), error])
    expect(reported).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ component: 'Transition', error }))
    stop()
    errors.mockRestore()
  })
})
