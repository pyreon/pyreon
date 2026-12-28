import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { Transition as _Transition, mount } from '../index'

const Transition = _Transition as unknown as ComponentFn<Record<string, unknown>>

/**
 * The enter used to wait in a microtask. When `show` was false again by then, it
 * still ran, cancelled the leave that had started, and the element stayed on
 * screen. It starts together with the element now.
 */
const setup = (initial: boolean, extra: Record<string, unknown> = {}) => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const show = signal(initial)
  const log: string[] = []
  const note = (name: string) => () => log.push(name)
  const dispose = mount(
    h(
      Transition,
      {
        name: 'f',
        show: () => show(),
        onBeforeEnter: note('beforeEnter'),
        onAfterEnter: note('afterEnter'),
        onBeforeLeave: note('beforeLeave'),
        onAfterLeave: note('afterLeave'),
        ...extra,
      },
      h('p', null, 'x'),
    ),
    host,
  )

  return { show, log, dispose, box: () => host.querySelector('p') }
}

describe('Transition: `show` changes more than once in one tick', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    document.body.textContent = ''
  })

  test('true, then false: the element leaves', async () => {
    const t = setup(false)
    t.show.set(true)
    t.show.set(false)
    await vi.advanceTimersByTimeAsync(6000)
    expect(t.box()).toBeNull()
    expect(t.log).toEqual(['beforeEnter', 'beforeLeave', 'afterLeave'])
    t.dispose()
  })

  test('false, true, false: the element leaves', async () => {
    const t = setup(true)
    t.show.set(false)
    t.show.set(true)
    t.show.set(false)
    await vi.advanceTimersByTimeAsync(6000)
    expect(t.box()).toBeNull()
    expect(t.log).toEqual(['beforeLeave', 'beforeEnter', 'beforeLeave', 'afterLeave'])
    t.dispose()
  })

  test('`appear`, and false before the enter started', async () => {
    const t = setup(true, { appear: true })
    t.show.set(false)
    await vi.advanceTimersByTimeAsync(6000)
    expect(t.box()).toBeNull()
    t.dispose()
  })

  test('true, false, true: the element stays', async () => {
    const t = setup(false)
    t.show.set(true)
    t.show.set(false)
    t.show.set(true)
    await vi.advanceTimersByTimeAsync(6000)
    expect(t.box()).not.toBeNull()
    expect(t.log).toEqual(['beforeEnter', 'beforeLeave', 'beforeEnter', 'afterEnter'])
    t.dispose()
  })

  test('onBeforeEnter hides it again: the element leaves, no afterEnter', async () => {
    const t = setup(false, { onBeforeEnter: () => t.show.set(false) })
    t.show.set(true)
    await vi.advanceTimersByTimeAsync(6000)
    expect(t.box()).toBeNull()
    expect(t.log).toEqual(['beforeLeave', 'afterLeave'])
    t.dispose()
  })

  test('`show` reads two signals: a change that keeps its value does nothing', async () => {
    const a = signal(true)
    const b = signal(false)
    const t = setup(true, { show: () => a() || b() })
    b.set(true)
    a.set(false)
    await vi.advanceTimersByTimeAsync(6000)
    expect(t.log).toEqual([])
    b.set(false)
    a.set(false)
    await vi.advanceTimersByTimeAsync(6000)
    expect(t.log).toEqual(['beforeLeave', 'afterLeave'])
    t.dispose()
  })
})

/** The documented Tailwind form: `classList` throws for a name with a space, and for an empty one. */
describe('Transition: class props that name several classes, or none', () => {
  test('all of them are added and taken away', async () => {
    vi.useFakeTimers()
    const t = setup(false, {
      enterFrom: 'opacity-0 scale-95',
      enterActive: 'transition duration-300',
      enterTo: '',
      leaveFrom: '',
      leaveActive: 'transition  duration-200',
      leaveTo: 'opacity-0 scale-95',
    })
    t.show.set(true)
    await vi.advanceTimersByTimeAsync(0)
    const box = t.box()
    expect(box?.className).toBe('opacity-0 scale-95 transition duration-300')
    await vi.advanceTimersByTimeAsync(6000)
    expect(box?.className).toBe('')
    t.show.set(false)
    expect(box?.className).toBe('transition duration-200')
    await vi.advanceTimersByTimeAsync(6000)
    expect(t.log).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave'])
    t.dispose()
    vi.useRealTimers()
  })
})
