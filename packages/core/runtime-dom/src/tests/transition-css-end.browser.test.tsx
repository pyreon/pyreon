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
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cdp } from 'vitest/browser'
import { mount } from '../index'
import { Transition as _Transition, TransitionGroup as _TransitionGroup } from '../transition'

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

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

const media = (features: { name: string; value: string }[]) => {
  const session = cdp() as unknown as { send: (method: string, params: unknown) => Promise<unknown> }

  return session.send('Emulation.setEmulatedMedia', { features })
}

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

/** Notes what happened, and how many ms after `start()`. */
const recorder = () => {
  const log: string[] = []
  const at: Record<string, number> = {}
  let from = 0
  const note = (name: string) => () => {
    log.push(name)
    at[name] = performance.now() - from
  }

  return {
    log,
    at,
    start: () => {
      from = performance.now()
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

/** One leave and one enter of both components, and how long each took. */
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

  return [...leaves, ...enters].map(Number)
}

describe('an enter or leave ends with its CSS animation', () => {
  it('ends at once without any CSS', async () => {
    for (const ms of await leaveAndEnter('no-css')) expect(ms).toBeLessThan(150)
  })

  it('ends at once when the CSS turns the animation off for reduced motion', async () => {
    await media([{ name: 'prefers-reduced-motion', value: 'reduce' }])
    try {
      expect(matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true)
      for (const ms of await leaveAndEnter('full')) expect(ms).toBeLessThan(150)
    } finally {
      await media([])
    }
  })

  it('runs the whole transition when motion is allowed', async () => {
    for (const ms of await leaveAndEnter('full')) {
      expect(ms).toBeGreaterThan(180)
      expect(ms).toBeLessThan(1000)
    }
  })

  it('waits for the one property of two that has a transition', async () => {
    for (const ms of await leaveAndEnter('one')) {
      expect(ms).toBeGreaterThan(180)
      expect(ms).toBeLessThan(1000)
    }
  })

  it('ends at once when no property with a transition changes', async () => {
    for (const ms of await leaveAndEnter('still')) expect(ms).toBeLessThan(150)
  })

  it('waits for every round of a keyframe animation', async () => {
    for (const ms of await leaveAndEnter('keys')) {
      expect(ms).toBeGreaterThan(180)
      expect(ms).toBeLessThan(1000)
    }
  })

  it('waits for an animation inside the element, when the element has none or a shorter one', async () => {
    for (const name of ['inner', 'both']) {
      for (const ms of await leaveAndEnter(name)) {
        expect(ms).toBeGreaterThan(180)
        expect(ms).toBeLessThan(1000)
      }
    }
  })

  it('waits for its transition only, when it starts an endless animation too', async () => {
    for (const ms of await leaveAndEnter('spin')) {
      expect(ms).toBeGreaterThan(180)
      expect(ms).toBeLessThan(1000)
    }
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
    expect(one.at.afterLeave).toBeLessThan(150)
  })

  it('a stopped leave ignores the end of its animation', async () => {
    const one = mountOne('full')
    await wait(50)
    one.open.set(false)
    await wait(100)
    one.open.set(true)
    await seen(one.log, 'afterEnter')
    await wait(300)
    expect(one.box()?.className).toBe('box')
    expect(one.log).toEqual(['beforeLeave', 'beforeEnter', 'afterEnter'])
  })

  it('ends when its animation is cancelled', async () => {
    const one = mountOne('long')
    await wait(50)
    one.start()
    one.open.set(false)
    await wait(60)
    for (const a of one.box()?.getAnimations() ?? []) a.cancel()
    await seen(one.log, 'afterLeave')
    expect(one.at.afterLeave).toBeLessThan(400)
  })
})
