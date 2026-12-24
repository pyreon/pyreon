import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { _tpl, mount, TransitionGroup as _TransitionGroup } from '../index'

const TransitionGroup = _TransitionGroup as unknown as ComponentFn<Record<string, unknown>>

/**
 * An item that comes back while it is leaving. The group skipped a key it still
 * knew, so the item finished its leave and was gone while the list had it.
 * It now does what `<Transition>` does when `show` flips back: the leave stops,
 * the same element enters again, and onAfterLeave is not called for it.
 */
const setup = (initial: number[], extra: Record<string, unknown> = {}) => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const items = signal(initial)
  const log: string[] = []
  const note = (name: string) => (el: HTMLElement) => log.push(`${name} ${el.id}`)
  const dispose = mount(
    h(TransitionGroup, {
      tag: 'ul',
      name: 'l',
      items: () => items(),
      keyFn: (id: number) => id,
      render: (id: number) => h('li', { id: `i${id}` }, h('input', null)),
      onBeforeEnter: note('beforeEnter'),
      onAfterEnter: note('afterEnter'),
      onBeforeLeave: note('beforeLeave'),
      onAfterLeave: note('afterLeave'),
      ...extra,
    }),
    host,
  )

  return {
    items,
    log,
    dispose,
    host,
    ids: () => [...host.querySelectorAll('li')].map((li) => li.id),
    item: (id: number) => query<HTMLElement>(host, `#i${id}`),
  }
}

const getAnimations = Object.getOwnPropertyDescriptor(Element.prototype, 'getAnimations') ?? {}

const end = (el: HTMLElement) => el.dispatchEvent(new Event('transitionend'))
const frame = () => vi.advanceTimersByTimeAsync(20)
const microtasks = () => vi.advanceTimersByTimeAsync(0)

describe('TransitionGroup: an item that returns while it leaves', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // happy-dom runs no CSS, so its `getAnimations` finds nothing and a phase
    // ends in the next frame. Without it a phase lasts until its end event.
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, writable: true, value: undefined })
  })
  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(Element.prototype, 'getAnimations', getAnimations)
    document.body.textContent = ''
  })

  test('stops leaving and enters again on the same element, in its place', async () => {
    const g = setup([1, 2])
    await frame()
    const one = g.item(1)
    query<HTMLInputElement>(one, 'input').value = 'typed'

    g.items.set([2])
    await frame()
    expect(one.className).toBe('l-leave-active l-leave-to')

    g.items.set([1, 2])
    await microtasks()
    expect(one.className).toBe('l-enter-from l-enter-active')
    await frame()
    expect(one.className).toBe('l-enter-active l-enter-to')
    end(one)
    await vi.advanceTimersByTimeAsync(6000)

    expect(g.ids()).toEqual(['i1', 'i2'])
    expect(g.item(1)).toBe(one)
    expect(query<HTMLInputElement>(one, 'input').value).toBe('typed')
    expect(one.className).toBe('')
    expect(g.log).toEqual(['beforeLeave i1', 'beforeEnter i1', 'afterEnter i1'])
    g.dispose()
  })

  test('returns before the leave had its first frame', async () => {
    const g = setup([1, 2])
    await frame()
    g.items.set([2])
    await microtasks()
    g.items.set([1, 2])
    await frame()
    expect(g.item(1).className).toBe('l-enter-active l-enter-to')
    end(g.item(1))
    await vi.advanceTimersByTimeAsync(6000)
    expect(g.ids()).toEqual(['i1', 'i2'])
    expect(g.log).toEqual(['beforeLeave i1', 'beforeEnter i1', 'afterEnter i1'])
    g.dispose()
  })

  test('takes its place in the new order', async () => {
    const g = setup([1, 2, 3])
    await frame()
    g.items.set([2, 3])
    await frame()
    // A leaving item stays where it was.
    expect(g.ids()).toEqual(['i1', 'i2', 'i3'])
    g.items.set([3, 1, 4, 2])
    await frame()
    expect(g.ids()).toEqual(['i3', 'i1', 'i4', 'i2'])
    g.dispose()
  })

  test('leaves and returns twice, also in one tick', async () => {
    const g = setup([1, 2])
    await frame()
    const one = g.item(1)
    for (let i = 0; i < 2; i++) {
      g.items.set([2])
      await frame()
      g.items.set([1, 2])
      await frame()
    }
    end(one)
    expect(g.log).toEqual([
      'beforeLeave i1',
      'beforeEnter i1',
      'beforeLeave i1',
      'beforeEnter i1',
      'afterEnter i1',
    ])

    g.log.length = 0
    g.items.set([2])
    g.items.set([1, 2])
    g.items.set([2])
    g.items.set([1, 2])
    await frame()
    end(one)
    await vi.advanceTimersByTimeAsync(6000)
    expect(g.item(1)).toBe(one)
    expect(g.log).toEqual(['beforeLeave i1', 'beforeEnter i1', 'beforeLeave i1', 'beforeEnter i1', 'afterEnter i1'])
    g.dispose()
  })

  test('leaves for good after a return', async () => {
    const g = setup([1, 2])
    await frame()
    g.items.set([2])
    await frame()
    g.items.set([1, 2])
    await frame()
    const one = g.item(1)
    g.items.set([2])
    await frame()
    end(one)
    expect(g.ids()).toEqual(['i2'])
    await vi.advanceTimersByTimeAsync(6000)
    expect(g.log).toEqual(['beforeLeave i1', 'beforeEnter i1', 'beforeLeave i1', 'afterLeave i1'])
    g.dispose()
  })

  test('an item removed while it enters gets no afterEnter', async () => {
    const g = setup([2])
    await frame()
    g.items.set([1, 2])
    await frame()
    const one = g.item(1)
    g.items.set([2])
    // The enter's own end event must not count for the leave, nor the other way round.
    end(one)
    expect(g.log).toEqual(['beforeEnter i1', 'beforeLeave i1'])
    await frame()
    end(one)
    await vi.advanceTimersByTimeAsync(6000)
    expect(g.ids()).toEqual(['i2'])
    expect(g.log).toEqual(['beforeEnter i1', 'beforeLeave i1', 'afterLeave i1'])
    g.dispose()
  })

  test('an item added and removed in one tick leaves', async () => {
    const g = setup([2])
    await frame()
    g.items.set([1, 2])
    g.items.set([2])
    await vi.advanceTimersByTimeAsync(6000)
    expect(g.ids()).toEqual(['i2'])
    expect(g.log).toEqual(['beforeEnter i1', 'beforeLeave i1', 'afterLeave i1'])
    g.dispose()
  })

  test('returns in the middle of a move, with no move style left behind', async () => {
    const g = setup([1, 2, 3])
    await frame()
    // happy-dom has no layout: an item's place among its siblings is its position.
    for (const id of [1, 2, 3]) {
      const el = g.item(id)
      el.getBoundingClientRect = () => new DOMRect(0, g.ids().indexOf(el.id) * 10, 10, 10)
    }
    g.items.set([3, 2, 1])
    await vi.advanceTimersToNextFrame()
    const one = g.item(1)
    expect(one.style.transition).toBe('none')
    // Leaves with the move's frame still to come.
    g.items.set([3, 2])
    expect(one.getAttribute('style') ?? '').toBe('')
    await frame()
    await frame()
    expect(one.className).toBe('l-leave-active l-leave-to')
    g.items.set([1, 3, 2])
    await frame()
    await frame()
    end(one)
    await vi.advanceTimersByTimeAsync(6000)
    expect(g.ids()).toEqual(['i1', 'i3', 'i2'])
    expect(one.className).toBe('')
    g.dispose()
  })

  test('the group unmounts while an item leaves, before and after its frame', async () => {
    for (const wait of [microtasks, frame]) {
      const g = setup([1, 2])
      await frame()
      const one = g.item(1)
      g.items.set([2])
      await wait()
      const added = vi.spyOn(one, 'addEventListener')
      g.dispose()
      await vi.advanceTimersByTimeAsync(6000)
      expect(g.log).toEqual(['beforeLeave i1'])
      expect(added).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
    }
  })

  test('the group unmounts right after a return', async () => {
    const g = setup([1, 2])
    await frame()
    g.items.set([2])
    await frame()
    g.items.set([1, 2])
    g.dispose()
    await vi.advanceTimersByTimeAsync(6000)
    expect(g.log).toEqual(['beforeLeave i1', 'beforeEnter i1'])
    expect(vi.getTimerCount()).toBe(0)
  })

  test('the group unmounts while it builds a row: the row goes, and no enter runs on', async () => {
    let quit = () => {}
    const g = setup([], {
      render: (id: number) => h('li', { id: `i${id}`, ref: (el: HTMLElement | null) => { if (el) quit() } }),
    })
    quit = g.dispose
    await frame()
    g.items.set([1])
    await vi.advanceTimersByTimeAsync(6000)
    expect(g.ids()).toEqual([])
    expect(g.log).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })

  test('without CSS the item is back and stays past the 5 s limit', async () => {
    const g = setup([1, 2])
    await frame()
    g.items.set([2])
    await vi.advanceTimersByTimeAsync(4000)
    g.items.set([1, 2])
    await vi.advanceTimersByTimeAsync(12000)
    expect(g.ids()).toEqual(['i1', 'i2'])
    expect(g.log).toEqual(['beforeLeave i1', 'beforeEnter i1', 'afterEnter i1'])
    g.dispose()
  })

  test('with `getAnimations` and no CSS, a leave and an enter end in the next frame', async () => {
    Object.defineProperty(Element.prototype, 'getAnimations', getAnimations)
    const g = setup([1, 2])
    await frame()
    g.items.set([2])
    await vi.advanceTimersByTimeAsync(40)
    expect(g.ids()).toEqual(['i2'])
    g.items.set([1, 2])
    await vi.advanceTimersByTimeAsync(40)
    expect(g.item(1).className).toBe('')
    expect(g.log).toEqual(['beforeLeave i1', 'afterLeave i1', 'beforeEnter i1', 'afterEnter i1'])
    expect(vi.getTimerCount()).toBe(0)
    g.dispose()
  })

  test('onAfterLeave puts the item back: a new element', async () => {
    const g = setup([1, 2], { onAfterLeave: () => g.items.set([1, 2]) })
    await frame()
    const one = g.item(1)
    g.items.set([2])
    await frame()
    end(one)
    await vi.advanceTimersByTimeAsync(6000)
    expect(g.ids()).toEqual(['i1', 'i2'])
    expect(g.item(1)).not.toBe(one)
    g.dispose()
  })

  test('onBeforeEnter takes the item out again: it leaves, no afterEnter', async () => {
    const g = setup([2], { onBeforeEnter: () => g.items.set([2]) })
    await frame()
    g.items.set([1, 2])
    await frame()
    end(g.item(1))
    await vi.advanceTimersByTimeAsync(6000)
    expect(g.ids()).toEqual(['i2'])
    expect(g.log).toEqual(['beforeLeave i1', 'afterLeave i1'])
    g.dispose()
  })

  test('an item that is in place is not moved when another one changes', async () => {
    const g = setup([1, 2, 3])
    await frame()
    const moved: string[] = []
    const ul = query<HTMLElement>(g.host, 'ul')
    const insertBefore = ul.insertBefore.bind(ul)
    ul.insertBefore = (node, ref) => {
      if (node instanceof HTMLElement && node.parentNode) moved.push(node.id)
      return insertBefore(node, ref)
    }
    g.items.set([1, 3])
    g.items.set([1, 2, 3])
    g.items.set([1, 4, 2, 3])
    expect(g.ids()).toEqual(['i1', 'i4', 'i2', 'i3'])
    // Mounted at the end, then moved to its place. The others stay.
    expect(moved).toEqual(['i4'])
    g.dispose()
  })

  test('a compiled element from `render` animates, moves and returns', async () => {
    const g = setup([1, 2], {
      render: (id: number) =>
        _tpl('<li></li>', (root) => {
          ;(root as HTMLElement).id = `i${id}`
          return null
        }),
    })
    await frame()
    const one = g.item(1)
    g.items.set([2])
    await frame()
    expect(g.ids()).toEqual(['i1', 'i2'])
    g.items.set([2, 1])
    await frame()
    end(one)
    expect(g.ids()).toEqual(['i2', 'i1'])
    expect(g.item(1)).toBe(one)
    expect(g.log).toEqual(['beforeLeave i1', 'beforeEnter i1', 'afterEnter i1'])
    g.dispose()
  })
})
