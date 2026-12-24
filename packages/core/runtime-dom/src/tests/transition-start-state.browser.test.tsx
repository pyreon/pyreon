/**
 * An entering element carries its start classes from the moment it is on the
 * page. It used to get them a microtask later: code that measured the layout in
 * between made Chromium compute the end state first, and nothing faded in.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _tpl, hydrateRoot, mount } from '../index'
import { Transition as _Transition, TransitionGroup as _TransitionGroup } from '../transition'
import { type AnimationsOf, watchAnimations } from './watch-animations'

const Transition = _Transition as unknown as ComponentFn<Record<string, unknown>>
const TransitionGroup = _TransitionGroup as unknown as ComponentFn<Record<string, unknown>>

const css = document.createElement('style')

css.textContent = `
  .start-enter-active, .start-leave-active { transition: opacity 200ms linear; }
  .start-enter-from, .start-leave-to { opacity: 0; }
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
const opacity = (el: Element) => Number(getComputedStyle(el).opacity)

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

/** From now on: starts at 0, fades to 1, and `onAfterEnter` comes when that has ended. */
const expectFadeIn = async (el: HTMLElement, onAfterEnter: ReturnType<typeof vi.fn>) => {
  let atEnd: AnimationsOf | undefined
  onAfterEnter.mockImplementation(() => {
    atEnd = animations.of(el)
  })
  expect(opacity(el)).toBe(0)
  await vi.waitFor(() => expect(onAfterEnter).toHaveBeenCalled(), { timeout: 2000, interval: 10 })
  expect(atEnd).toMatchObject({ finished: [expect.any(Animation)], cancelled: [], open: [] })
  const fade = atEnd?.finished[0]?.effect as KeyframeEffect
  expect(fade.getKeyframes().map((frame) => frame.opacity)).toEqual(['0', '1'])
  await wait(50)
  expect(onAfterEnter).toHaveBeenCalledTimes(1)
  expect(opacity(el)).toBe(1)
}

describe('an entering element has its start classes from the moment it is inserted', () => {
  const children: [string, () => unknown][] = [
    ['h()', () => h('p', { class: 'box' }, 'x')],
    ['a compiled element', () => _tpl('<p class="box">x</p>', () => null)],
  ]
  for (const [kind, child] of children) {
    it(`Transition, ${kind}: read at once, it still fades in`, async () => {
      const open = signal(false)
      const onAfterEnter = vi.fn()
      const host = show(h(Transition, { name: 'start', show: () => open(), onAfterEnter, children: child() }))
      await wait(30)
      open.set(true)
      await expectFadeIn(query<HTMLElement>(host, '.box'), onAfterEnter)
    })

    it(`TransitionGroup, ${kind}: read at once, it still fades in, also when it is moved to its place`, async () => {
      const items = signal([1, 2])
      const onAfterEnter = vi.fn()
      const host = show(
        h(TransitionGroup, {
          name: 'start',
          items: () => items(),
          keyFn: (id: number) => id,
          render: child,
          onAfterEnter,
        }),
      )
      await wait(30)
      items.set([3, 1, 2])
      await expectFadeIn(query<HTMLElement>(host, '.box'), onAfterEnter)
    })
  }

  it('a callback that measures does not take the fade away', async () => {
    const open = signal(false)
    const items = signal<number[]>([])
    const one = vi.fn()
    const many = vi.fn()
    const onBeforeEnter = (el: HTMLElement) => {
      el.getBoundingClientRect()
    }
    const host = show(
      h(Transition, { name: 'start', show: () => open(), onBeforeEnter, onAfterEnter: one }, h('p', { class: 'one' }, 'x')),
    )
    const list = show(
      h(TransitionGroup, {
        name: 'start',
        items: () => items(),
        keyFn: (id: number) => id,
        render: () => h('p', { class: 'many' }, 'x'),
        onBeforeEnter,
        onAfterEnter: many,
      }),
    )
    await wait(30)
    open.set(true)
    items.set([1])
    await Promise.all([
      expectFadeIn(query<HTMLElement>(host, '.one'), one),
      expectFadeIn(query<HTMLElement>(list, '.many'), many),
    ])
  })

  it("the app's own ref comes after the start classes, and gets null when the element goes", async () => {
    const open = signal(false)
    const items = signal<number[]>([])
    const seen: string[] = []
    const ref = (el: HTMLElement | null) => {
      seen.push(el ? `${el.className} ${opacity(el)}` : 'null')
    }
    const box: { current: HTMLElement | null } = { current: null }
    const one = vi.fn()
    const many = vi.fn()
    const host = show(h(Transition, { name: 'start', show: () => open(), onAfterEnter: one }, h('p', { class: 'one', ref }, 'x')))
    const list = show(
      h(TransitionGroup, {
        name: 'start',
        items: () => items(),
        keyFn: (id: number) => id,
        render: () => h('p', { class: 'many', ref: box }, 'x'),
        onAfterEnter: many,
      }),
    )
    await wait(30)
    open.set(true)
    items.set([1])
    expect(seen).toEqual(['one start-enter-from start-enter-active 0'])
    const item = query<HTMLElement>(list, '.many')
    expect(box.current).toBe(item)
    await Promise.all([expectFadeIn(query<HTMLElement>(host, '.one'), one), expectFadeIn(item, many)])
    open.set(false)
    items.set([])
    await vi.waitFor(() => expect(host.querySelector('.one')).toBeNull(), { timeout: 2000 })
    await vi.waitFor(() => expect(box.current).toBeNull(), { timeout: 2000 })
    expect(seen.at(-1)).toBe('null')
  })

  it('`appear` on a new page fades in, the rest of the first render is just there', async () => {
    const onAfterEnter = vi.fn()
    const host = show([
      h(Transition, { name: 'start', show: true, appear: true, onAfterEnter }, h('p', { class: 'appears' }, 'x')),
      h(Transition, { name: 'start', show: true }, h('p', { class: 'there' }, 'x')),
    ])
    expect(opacity(query(host, '.there'))).toBe(1)
    await expectFadeIn(query<HTMLElement>(host, '.appears'), onAfterEnter)
  })

  it('a hydrated element does not enter, also with `appear`', async () => {
    const host = document.createElement('div')
    host.innerHTML = '<p class="box">x</p>'
    document.body.appendChild(host)
    const box = query<HTMLElement>(host, '.box')
    const onBeforeEnter = vi.fn()
    const open = signal(true)
    const dispose = hydrateRoot(
      host,
      h(Transition, { name: 'start', show: () => open(), appear: true, onBeforeEnter }, h('p', { class: 'box' }, 'x')),
    )
    cleanups.push(() => {
      dispose()
      host.remove()
    })
    expect(host.querySelector('.box')).toBe(box)
    await wait(60)
    expect(box.className).toBe('box')
    expect(opacity(box)).toBe(1)
    expect(onBeforeEnter).not.toHaveBeenCalled()
    // It still leaves and enters afterwards.
    open.set(false)
    await vi.waitFor(() => expect(host.querySelector('.box')).toBeNull(), { timeout: 2000 })
    open.set(true)
    expect(opacity(query(host, '.box'))).toBe(0)
  })
})
