/**
 * Real-Chromium twin of `transition-group-return.test.ts`: the browser runs the
 * CSS transitions and fires their events, so this also shows that nothing cuts
 * a running transition (a moved element loses its own) and that focus stays.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '../index'
import { TransitionGroup as _TransitionGroup } from '../transition'

const TransitionGroup = _TransitionGroup as unknown as ComponentFn<Record<string, unknown>>

const css = document.createElement('style')

css.textContent = `
  .tgr-enter-active, .tgr-leave-active { transition: opacity 200ms linear; }
  .tgr-enter-from, .tgr-leave-to { opacity: 0; }
  .tgr-move { transition: transform 200ms linear; }
`

document.head.appendChild(css)

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

const setup = (initial: number[], extra: Record<string, unknown> = {}) => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const items = signal(initial)
  const log: string[] = []
  const note = (name: string) => (el: HTMLElement) => log.push(`${name} ${el.id}`)
  const dispose = mount(
    h(TransitionGroup, {
      tag: 'ul',
      name: 'tgr',
      items: () => items(),
      keyFn: (id: number) => id,
      render: (id: number) => h('li', { id: `r${id}` }, h('input', null)),
      onBeforeEnter: note('beforeEnter'),
      onAfterEnter: note('afterEnter'),
      onBeforeLeave: note('beforeLeave'),
      onAfterLeave: note('afterLeave'),
      ...extra,
    }),
    host,
  )
  cleanups.push(() => {
    dispose()
    host.remove()
  })

  return {
    items,
    log,
    dispose,
    ids: () => [...host.querySelectorAll('li')].map((li) => li.id),
    item: (id: number) => query<HTMLElement>(host, `#r${id}`),
  }
}

const opacity = (el: HTMLElement) => Number(getComputedStyle(el).opacity)

describe('TransitionGroup: an item that returns while it leaves, real CSS', () => {
  it('a row that unmounts the group while it is built, as others fade: all go, nothing is called later', async () => {
    let quit = () => {}
    const Quit = () => {
      quit()

      return null
    }
    const g = setup([1], { render: (id: number) => h('li', { id: `r${id}` }, id === 3 ? h(Quit, null) : null) })
    quit = g.dispose
    await wait(50)
    const one = g.item(1)
    g.items.set([2])
    await vi.waitFor(() => expect(opacity(one)).toBeLessThan(0.9), { interval: 5 })
    g.items.set([2, 3])
    expect(g.ids()).toEqual([])
    // Longer than the enter and the leave would have needed.
    await wait(400)
    expect(g.log).toEqual(['beforeLeave r1', 'beforeEnter r2'])
  })

  it('fades back in on the same element, with its focus and text', async () => {
    const g = setup([1, 2])
    await wait(50)
    const one = g.item(1)
    const input = query<HTMLInputElement>(one, 'input')
    input.value = 'typed'
    input.focus()

    g.items.set([2])
    await vi.waitFor(() => expect(opacity(one)).toBeLessThan(0.9), { interval: 5 })
    g.items.set([1, 2])
    await vi.waitFor(() => expect(g.log).toContain('afterEnter r1'), { timeout: 2000 })
    // Longer than the leave would have needed.
    await wait(300)

    expect(g.ids()).toEqual(['r1', 'r2'])
    expect(g.item(1)).toBe(one)
    expect(opacity(one)).toBe(1)
    expect(one.className).toBe('')
    expect(input.value).toBe('typed')
    expect(document.activeElement).toBe(input)
    expect(g.log).toEqual(['beforeLeave r1', 'beforeEnter r1', 'afterEnter r1'])
  })

  it('leaves for good when it is removed again', async () => {
    const g = setup([1, 2])
    await wait(50)
    g.items.set([2])
    await wait(60)
    g.items.set([1, 2])
    await wait(60)
    g.items.set([2])
    await vi.waitFor(() => expect(g.ids()).toEqual(['r2']), { timeout: 2000 })
    await wait(300)
    expect(g.log).toEqual(['beforeLeave r1', 'beforeEnter r1', 'beforeLeave r1', 'afterLeave r1'])
  })

  it('a change next to an item that enters does not cut its transition', async () => {
    const g = setup([1, 2])
    await wait(50)
    g.items.set([1, 2, 3])
    // The enter starts in a microtask: do not ask for the style before it.
    await wait(0)
    await vi.waitFor(() => expect(opacity(g.item(3))).toBeGreaterThan(0.1), { interval: 5 })
    expect(opacity(g.item(3))).toBeLessThan(0.9)
    g.items.set([2, 3])
    // With the transition cut, only the 5 s safety timer would end the enter.
    await vi.waitFor(() => expect(g.log).toContain('afterEnter r3'), { timeout: 2000 })
  })

  it('returns at another place while the others move', async () => {
    const g = setup([1, 2, 3])
    await wait(50)
    const one = g.item(1)
    g.items.set([3, 2])
    await wait(60)
    g.items.set([3, 2, 1])
    await vi.waitFor(() => expect(g.log).toContain('afterEnter r1'), { timeout: 2000 })
    await wait(300)
    expect(g.ids()).toEqual(['r3', 'r2', 'r1'])
    expect(g.item(1)).toBe(one)
    for (const id of [1, 2, 3]) {
      const el = g.item(id)
      expect(el.className).toBe('')
      expect(el.style.transform).toBe('')
      expect(getComputedStyle(el).transform).toBe('none')
    }
  })
})
