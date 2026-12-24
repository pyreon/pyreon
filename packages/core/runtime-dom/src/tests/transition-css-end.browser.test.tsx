/**
 * When an enter, a leave or a move ends, in Chromium with real CSS: at the
 * animation's own end, and in the next frame when there is no animation (no
 * CSS, or CSS that turns it off under `prefers-reduced-motion`). It used to
 * wait 5 s for an event that never came, with the removed element on screen.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commands } from 'vitest/browser'
import { mount } from '../index'
import { Transition as _Transition, TransitionGroup as _TransitionGroup } from '../transition'
import { targetOf, watchAnimations } from './watch-animations'

const Transition = _Transition as unknown as ComponentFn<Record<string, unknown>>
const TransitionGroup = _TransitionGroup as unknown as ComponentFn<Record<string, unknown>>

const css = document.createElement('style')

css.textContent = `
  .full-enter-active, .full-leave-active, .full-move { transition: all 200ms linear; }
  .full-enter-from, .full-leave-to { opacity: 0; transform: translateX(20px); }
  @media (prefers-reduced-motion: reduce) {
    .full-enter-active, .full-leave-active, .full-move { transition: none; }
  }
  .one-enter-active, .one-leave-active { transition: opacity 200ms linear; }
  .one-enter-from, .one-leave-to { opacity: 0; transform: translateX(20px); }
  .still-enter-active, .still-leave-active { transition: color 100ms linear 100ms; }
  .still-enter-from, .still-leave-to { opacity: 0; }
  @keyframes css-end-pulse { 50% { opacity: 0.5; } }
  .keys-enter-active, .keys-leave-active { animation: css-end-pulse 100ms 2; }
  .spin-enter-active, .spin-leave-active { transition: opacity 200ms linear; }
  .spin-enter-from, .spin-leave-to { opacity: 0; }
  .spin-enter-active .css-end-child, .spin-leave-active .css-end-child { animation: css-end-pulse 1s infinite; }
  .long-leave-active { transition: opacity 2s linear; }
  .long-leave-to { opacity: 0; }
  .inner-enter-active .css-end-child, .inner-leave-active .css-end-child,
  .both-enter-active .css-end-child, .both-leave-active .css-end-child { transition: opacity 200ms linear; }
  .inner-enter-from .css-end-child, .inner-leave-to .css-end-child,
  .both-enter-from .css-end-child, .both-leave-to .css-end-child { opacity: 0; }
  .both-enter-active, .both-leave-active { transition: opacity 60ms linear; }
  .both-enter-from, .both-leave-to { opacity: 0; }
`

document.head.appendChild(css)

const cleanups: (() => void)[] = []
let animations: ReturnType<typeof watchAnimations>

beforeEach(() => {
  animations = watchAnimations()
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

const show = (vnode: VNodeChild) => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const dispose = mount(vnode, host)
  cleanups.push(() => {
    dispose()
    host.remove()
  })

  return host
}

/** The moment of a callback: the frames since `start()`, and the elements whose animations had ended or had not. */
interface Moment {
  frames: number
  finished: string[]
  cancelled: string[]
  open: string[]
}

/** Notes what happened, and what the animations of the element were at that moment. */
const recorder = () => {
  const log: string[] = []
  const at: Record<string, Moment> = {}
  let frames = 0
  let frame = 0
  const count = () => {
    frame = requestAnimationFrame(() => {
      frames++
      count()
    })
  }
  cleanups.push(() => cancelAnimationFrame(frame))
  const names = (list: Animation[]) => list.map((a) => targetOf(a)?.localName ?? '').toSorted()
  const note = (name: string) => (el: HTMLElement) => {
    log.push(name)
    const { finished, cancelled, open } = animations.of(el)
    at[name] = { frames, finished: names(finished), cancelled: names(cancelled), open: names(open) }
  }

  return {
    log,
    at,
    start: () => {
      cancelAnimationFrame(frame)
      frames = 0
      count()
    },
    callbacks: {
      onBeforeEnter: note('beforeEnter'),
      onAfterEnter: note('afterEnter'),
      onBeforeLeave: note('beforeLeave'),
      onAfterLeave: note('afterLeave'),
    },
  }
}

const mountOne = (name: string) => {
  const open = signal(true)
  const r = recorder()
  const host = show(
    h(
      Transition,
      { name, show: () => open(), ...r.callbacks },
      h('p', { class: 'box' }, h('span', { class: 'css-end-child' }, 'x')),
    ),
  )

  return { ...r, open, box: () => host.querySelector<HTMLElement>('.box') }
}

const mountGroup = (name: string) => {
  const items = signal([1, 2])
  const r = recorder()
  const host = show(
    h(TransitionGroup, {
      name,
      items: () => items(),
      keyFn: (id: number) => id,
      render: (id: number) => h('p', { id: `e${id}` }, h('span', { class: 'css-end-child' }, 'x')),
      ...r.callbacks,
    }),
  )

  return { ...r, items, ids: () => [...host.querySelectorAll('p')].map((p) => p.id), host }
}

const seen = async (log: string[], name: string) => {
  await vi.waitFor(() => expect(log).toContain(name), { timeout: 3000, interval: 5 })
}

/** One leave and one enter of both components, and the moment each ended. */
const leaveAndEnter = async (name: string) => {
  const one = mountOne(name)
  const group = mountGroup(name)
  await wait(50)
  one.start()
  group.start()
  one.open.set(false)
  group.items.set([2])
  await seen(one.log, 'afterLeave')
  await seen(group.log, 'afterLeave')
  expect(one.box()).toBeNull()
  expect(group.ids()).toEqual(['e2'])
  const leaves = [one.at.afterLeave, group.at.afterLeave]

  one.start()
  group.start()
  group.items.set([1, 2])
  one.open.set(true)
  await seen(one.log, 'afterEnter')
  await seen(group.log, 'afterEnter')
  const enters = [one.at.afterEnter, group.at.afterEnter]
  expect(one.box()?.className).toBe('box')
  // The neighbour's move is over too.
  await vi.waitFor(() => expect(group.host.querySelector('[class$="-move"]')).toBeNull())
  await wait(300)
  const once = ['beforeLeave', 'afterLeave', 'beforeEnter', 'afterEnter']
  expect(one.log).toEqual(once)
  expect(group.log).toEqual(once)

  return [...leaves, ...enters]
}

/** The browser started nothing, and the phase ended with the frame after its first one. */
const expectAtOnce = (moment: Moment | undefined) => {
  expect(moment).toMatchObject({ finished: [], cancelled: [], open: [] })
  expect(moment?.frames).toBeLessThanOrEqual(3)
}

/** The phase started animations on these elements, and ended when all of them had. */
const expectAfter = (moment: Moment | undefined, finished: string[], open: string[] = []) => {
  expect(moment).toMatchObject({ finished, cancelled: [], open })
}

describe('an enter or leave ends with its CSS animation', () => {
  it('ends at once without any CSS', async () => {
    for (const moment of await leaveAndEnter('no-css')) expectAtOnce(moment)
  })

  it('ends at once when the CSS turns the animation off for reduced motion', async () => {
    await commands.setReducedMotion(true)
    try {
      expect(matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true)
      for (const moment of await leaveAndEnter('full')) expectAtOnce(moment)
    } finally {
      await commands.setReducedMotion(false)
    }
  })

  it('runs the whole transition when motion is allowed', async () => {
    for (const moment of await leaveAndEnter('full')) expectAfter(moment, ['p', 'p'])
  })

  it('waits for the one property of two that has a transition', async () => {
    for (const moment of await leaveAndEnter('one')) expectAfter(moment, ['p'])
  })

  it('ends at once when no property with a transition changes', async () => {
    for (const moment of await leaveAndEnter('still')) expectAtOnce(moment)
  })

  it('waits for every round of a keyframe animation', async () => {
    for (const moment of await leaveAndEnter('keys')) expectAfter(moment, ['p'])
  })

  it('waits for an animation inside the element, when the element has none or a shorter one', async () => {
    for (const moment of await leaveAndEnter('inner')) expectAfter(moment, ['span'])
    for (const moment of await leaveAndEnter('both')) expectAfter(moment, ['p', 'span'])
  })

  it('waits for its transition only, when it starts an endless animation too', async () => {
    for (const moment of await leaveAndEnter('spin')) expectAfter(moment, ['p'], ['span'])
  })

  it('does not wait for a spinner or for what ran before', async () => {
    const one = mountOne('no-css')
    await wait(50)
    const child = query<HTMLElement>(one.box() ?? document.body, '.css-end-child')
    child.style.animation = 'css-end-pulse 1s infinite'
    child.style.color = 'rgb(255, 0, 0)'
    child.style.transition = 'color 2s'
    child.style.color = 'rgb(0, 0, 255)'
    child.animate([{ opacity: 0 }, { opacity: 1 }], 2000)
    await wait(60)
    one.start()
    one.open.set(false)
    await seen(one.log, 'afterLeave')
    expectAfter(one.at.afterLeave, [], ['span', 'span', 'span'])
    expect(one.at.afterLeave?.frames).toBeLessThanOrEqual(3)
  })

  it('a stopped leave ignores the end of its animation', async () => {
    const one = mountOne('full')
    await wait(50)
    const box = query(document.body, '.box')
    one.open.set(false)
    await vi.waitFor(() => expect(animations.of(box).open).toHaveLength(2), { interval: 5 })
    one.open.set(true)
    await seen(one.log, 'afterEnter')
    await wait(300)
    expect(one.box()?.className).toBe('box')
    expect(one.log).toEqual(['beforeLeave', 'beforeEnter', 'afterEnter'])
  })

  it('ends when its animation is cancelled', async () => {
    const one = mountOne('long')
    await wait(50)
    one.open.set(false)
    await wait(60)
    expect(one.log).toEqual(['beforeLeave'])
    one.start()
    for (const a of one.box()?.getAnimations() ?? []) a.cancel()
    await seen(one.log, 'afterLeave')
    expect(one.at.afterLeave).toMatchObject({ finished: [], cancelled: ['p'], open: [] })
    expect(one.at.afterLeave?.frames).toBeLessThanOrEqual(3)
  })
})
