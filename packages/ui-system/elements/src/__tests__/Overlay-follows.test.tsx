/** An overlay whose options change: the listeners of now are attached, once, and none is left. */
import { h, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Overlay } from '../index'

type Props = Record<string, unknown>

let root: HTMLElement
let end: () => void

beforeEach(() => {
  root = document.body.appendChild(document.createElement('div'))
})

afterEach(() => {
  end()
  root.remove()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const show = (props: object, content: () => VNodeChild = () => 'content'): void => {
  const options = Object.defineProperties({}, Object.getOwnPropertyDescriptors(props))
  const page = h(Overlay as never, Object.defineProperties(options, {
    trigger: { value: (p: Props) => h('button', { ref: p.ref as never, 'aria-haspopup': () => p['aria-haspopup'] as never }, 'open'), enumerable: true },
    children: { value: (p: Props) => h('section', { ref: p.ref as never }, content()), enumerable: true },
  }) as never)
  const unmount = mount(page, root)
  end = () => {
    unmount()
    end = () => {}
  }
}

const trigger = (): HTMLElement => root.querySelector('button')!
const isOpen = (): boolean => document.querySelector('section') !== null
const escape = (): void => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

/** How many listeners the window holds that were added since. The window of happy-dom has methods of its own. */
const countListeners = (): (() => number) => {
  const held = new Map<unknown, Set<string>>()
  const { addEventListener: add, removeEventListener: remove } = window
  vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: unknown, options?: unknown) => {
    held.set(fn, (held.get(fn) ?? new Set()).add(type))
    add.call(window, type, fn as never, options as never)
  })
  vi.spyOn(window, 'removeEventListener').mockImplementation((type: string, fn: unknown, options?: unknown) => {
    held.get(fn)?.delete(type)
    remove.call(window, type, fn as never, options as never)
  })

  return () => [...held.values()].reduce((sum, types) => sum + types.size, 0)
}

it('opens by a hover once `openOn` says so, and by a click again after that', () => {
  const openOn = signal('click')
  show({ get openOn() { return openOn() }, closeOn: 'manual' })
  openOn.set('hover')
  trigger().click()
  expect(isOpen()).toBe(false)
  trigger().dispatchEvent(new MouseEvent('mouseenter'))
  expect(isOpen()).toBe(true)
})

it('closes by Escape only while `closeOnEsc` says so', () => {
  const closeOnEsc = signal(false)
  show({ isOpen: true, get closeOnEsc() { return closeOnEsc() } })
  escape()
  expect(isOpen()).toBe(true)
  closeOnEsc.set(true)
  escape()
  expect(isOpen()).toBe(false)
})

it('holds the page only while it is a modal', () => {
  const type = signal('modal')
  show({ isOpen: true, get type() { return type() } })
  const locked = document.documentElement.style.overflow + document.body.style.overflow
  expect(locked).toContain('hidden')
  type.set('popover')
  expect(document.documentElement.style.overflow + document.body.style.overflow).not.toContain('hidden')
  type.set('modal')
  expect(document.documentElement.style.overflow + document.body.style.overflow).toBe(locked)
  end()
  expect(document.documentElement.style.overflow + document.body.style.overflow).not.toContain('hidden')
})

it('tells the trigger what kind of popup it has now', () => {
  const type = signal('dropdown')
  show({ get type() { return type() } })
  expect(trigger().getAttribute('aria-haspopup')).toBe('menu')
  type.set('modal')
  expect(trigger().getAttribute('aria-haspopup')).toBe('dialog')
  type.set('tooltip')
  expect(trigger().hasAttribute('aria-haspopup')).toBe(false)
})

it('attaches each listener once and leaves none, however often the options change', () => {
  const count = countListeners()
  const type = signal('dropdown')
  show({ get type() { return type() } })
  const one = count()
  expect(one).toBeGreaterThan(2)
  for (const next of ['modal', 'tooltip', 'modal', 'dropdown']) type.set(next)
  expect(count()).toBe(one)
  end()
  expect(count()).toBe(0)
})

it('an open child still blocks its parent after its options changed', () => {
  const closeOn = signal('clickOnTrigger')
  const child = (): VNodeChild =>
    h(Overlay as never, {
      isOpen: true,
      get closeOn() { return closeOn() },
      trigger: (p: Props) => h('i', { ref: p.ref as never }, 'child'),
      children: (p: Props) => h('b', { ref: p.ref as never }, 'inner'),
    } as never)
  show({ isOpen: true, closeOn: 'click' }, child)
  closeOn.set('manual')
  document.body.click()
  expect(isOpen()).toBe(true)
})

it('a hide that waits for the pointer still happens after its options changed', () => {
  vi.useFakeTimers()
  const type = signal('tooltip')
  show({ openOn: 'click', closeOn: 'hover', hoverDelayMs: 40, get type() { return type() } })
  trigger().click()
  trigger().dispatchEvent(new MouseEvent('mouseleave'))
  type.set('popover')
  expect(isOpen()).toBe(true)
  vi.advanceTimersByTime(40)
  expect(isOpen()).toBe(false)
  // The wait is over: a change does not close what was opened again.
  trigger().click()
  type.set('tooltip')
  vi.advanceTimersByTime(1000)
  expect(isOpen()).toBe(true)
})
