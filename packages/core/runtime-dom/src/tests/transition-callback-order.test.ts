import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h, registerErrorHandler } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { mount, Transition as _Transition, TransitionGroup as _TransitionGroup } from '../index'

const Transition = _Transition as unknown as ComponentFn<Record<string, unknown>>
const TransitionGroup = _TransitionGroup as unknown as ComponentFn<Record<string, unknown>>

/**
 * The rule an app cleans up by: after `onBeforeEnter` comes `onAfterEnter` or
 * `onBeforeLeave`, after `onBeforeLeave` comes `onAfterLeave` or
 * `onBeforeEnter`. The one exception is an unmount in the middle: nothing.
 */
type Build = (shown: () => boolean, callbacks: Record<string, unknown>) => VNodeChild

const box = () => h('p', { class: 'box' }, 'x')

const builds: [string, Build][] = [
  ['Transition', (shown, callbacks) => h(Transition, { name: 'o', show: shown, ...callbacks }, box())],
  [
    'TransitionGroup',
    (shown, callbacks) =>
      h(TransitionGroup, {
        name: 'o',
        items: () => (shown() ? [1] : []),
        keyFn: (id: number) => id,
        render: box,
        ...callbacks,
      }),
  ],
]

const getAnimations = Object.getOwnPropertyDescriptor(Element.prototype, 'getAnimations') ?? {}

describe.each(builds)('%s: which callback follows which', (_name, build) => {
  beforeEach(() => {
    vi.useFakeTimers()
    // happy-dom runs no CSS. Without `getAnimations` a phase lasts until its end event.
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, writable: true, value: undefined })
  })
  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(Element.prototype, 'getAnimations', getAnimations)
    document.body.textContent = ''
  })

  const setup = async (initial: boolean) => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const shown = signal(initial)
    const log: string[] = []
    const names = ['onBeforeEnter', 'onAfterEnter', 'onBeforeLeave', 'onAfterLeave']
    const callbacks = Object.fromEntries(names.map((name) => [name, () => log.push(name)]))
    const dispose = mount(build(() => shown(), callbacks), host)
    await vi.advanceTimersByTimeAsync(20)

    return { shown, log, dispose, end: () => query(host, '.box').dispatchEvent(new Event('transitionend')) }
  }
  const frame = () => vi.advanceTimersByTimeAsync(20)
  const rest = () => vi.advanceTimersByTimeAsync(6000)

  test('an enter and a leave that run to their end', async () => {
    const t = await setup(false)
    t.shown.set(true)
    await frame()
    t.end()
    t.shown.set(false)
    await frame()
    t.end()
    await rest()
    expect(t.log).toEqual(['onBeforeEnter', 'onAfterEnter', 'onBeforeLeave', 'onAfterLeave'])
    t.dispose()
  })

  test('added and removed in one tick', async () => {
    const t = await setup(false)
    t.shown.set(true)
    t.shown.set(false)
    await rest()
    expect(t.log).toEqual(['onBeforeEnter', 'onBeforeLeave', 'onAfterLeave'])
    t.dispose()
  })

  test('removed during the enter', async () => {
    const t = await setup(false)
    t.shown.set(true)
    await frame()
    t.shown.set(false)
    await rest()
    expect(t.log).toEqual(['onBeforeEnter', 'onBeforeLeave', 'onAfterLeave'])
    t.dispose()
  })

  test('returned during the leave', async () => {
    const t = await setup(true)
    t.shown.set(false)
    await frame()
    t.shown.set(true)
    await rest()
    expect(t.log).toEqual(['onBeforeLeave', 'onBeforeEnter', 'onAfterEnter'])
    t.dispose()
  })

  test('unmounted in the middle of an enter or a leave: nothing follows', async () => {
    const enter = await setup(false)
    enter.shown.set(true)
    await frame()
    enter.dispose()
    const leave = await setup(true)
    leave.shown.set(false)
    await frame()
    leave.dispose()
    await rest()
    expect(enter.log).toEqual(['onBeforeEnter'])
    expect(leave.log).toEqual(['onBeforeLeave'])
  })

  test.each(['onBeforeEnter', 'onAfterEnter', 'onBeforeLeave', 'onAfterLeave'])('%s throws: it is reported, and the element still appears and leaves', async (name) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const reported: unknown[] = []
    const stop = registerErrorHandler(({ error }) => reported.push(error))
    const error = new Error('mine')
    const host = document.body.appendChild(document.createElement('div'))
    const shown = signal(false)
    const fail = () => {
      throw error
    }
    const dispose = mount(build(() => shown(), { [name]: fail }), host)
    await frame()
    shown.set(true)
    await rest()
    expect(query(host, '.box').className).toBe('box')
    shown.set(false)
    await rest()
    expect(host.querySelector('.box')).toBeNull()
    expect(reported).toEqual([error])
    expect(logged).toHaveBeenCalledExactlyOnceWith(`[Pyreon] Error in ${name} of a transition:`, error)
    dispose()
    stop()
    logged.mockRestore()
  })
})
