/**
 * A reactive `class` / `style` on a kinetic surface stays live (#5197).
 *
 * Wherever kinetic merges its own class or style into the user's (the
 * initially-hidden render, the hidden fallback, the stagger variables, the
 * collapse wrapper), it used to read the user's value ONCE at setup: an
 * accessor (`class={() => …}`, what a compiled component prop passes) went
 * through `cx` / an object spread and vanished, and a compiled `_rp` getter
 * kept its first value forever.
 *
 * Both shapes are exercised, with a static control, and every live case also
 * checks that kinetic's own classes and styles survive the user's update: the
 * update is applied by diffing the user's tokens and declarations, never by
 * rewriting the whole attribute.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { _rp, h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { query } from '@pyreon/test-utils'
import Stagger from '../Stagger'
import Transition from '../Transition'
import { kinetic } from '../index'

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
})

const mountIn = (vnode: unknown): HTMLElement => {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const dispose = mount(() => vnode as never, el)
  cleanups.push(() => {
    dispose()
    el.remove()
  })

  return el
}

const SHAPES = [
  ['accessor (a compiled `class={() => …}` component prop)', <T,>(read: () => T) => read],
  ['_rp getter (a compiled `class={sig()}` component prop)', <T,>(read: () => T) => _rp(read)],
] as const

const classesOf = (el: Element): string[] => [...el.classList].sort()

describe('kinetic(tag) mounted hidden keeps a reactive class live', () => {
  describe.each(SHAPES)('%s', (label, wrap) => {
    it(`${label}: applied at first render, updated, kinetic's hidden class kept`, () => {
      const open = signal(false)
      const K = kinetic('div').enterClass({ from: 'k-from' }).leaveClass({ to: 'k-gone' })
      const root = mountIn(
        h(
          K,
          {
            show: () => false,
            class: wrap(() => (open() ? 'panel panel--open' : 'panel')),
            'data-id': 'k',
          },
          'hi',
        ),
      )
      const el = query(root, '[data-id="k"]')
      expect(classesOf(el)).toEqual(['k-gone', 'panel'])
      open.set(true)
      expect(classesOf(el)).toEqual(['k-gone', 'panel', 'panel--open'])
      open.set(false)
      expect(classesOf(el)).toEqual(['k-gone', 'panel'])
    })

    it(`${label}: a reactive style is applied and updated, kinetic's hidden style kept`, () => {
      const color = signal('red')
      const K = kinetic('div').enter({ opacity: 0 })
      const root = mountIn(
        h(K, { show: () => false, style: wrap(() => ({ color: color() })), 'data-id': 'k' }, 'hi'),
      )
      const el = query(root, '[data-id="k"]') as HTMLElement
      expect(el.style.color).toBe('red')
      expect(el.style.opacity).toBe('0')
      color.set('blue')
      expect(el.style.color).toBe('blue')
      expect(el.style.opacity).toBe('0')
    })
  })

  it('static control: a plain class string is unchanged', () => {
    const K = kinetic('div').leaveClass({ to: 'k-gone' })
    const root = mountIn(h(K, { show: () => false, class: 'panel', 'data-id': 'k' }, 'hi'))
    expect(classesOf(query(root, '[data-id="k"]'))).toEqual(['k-gone', 'panel'])
  })
})

describe('<Transition> mounted hidden keeps the child element’s reactive class live', () => {
  describe.each(SHAPES)('%s', (label, wrap) => {
    it(label, () => {
      const open = signal(false)
      const root = mountIn(
        h(
          Transition,
          { show: () => false, leaveTo: 'k-gone' },
          h('div', { class: wrap(() => (open() ? 'a b' : 'a')), 'data-id': 't' }, 'hi'),
        ),
      )
      const el = query(root, '[data-id="t"]')
      expect(classesOf(el)).toEqual(['a', 'k-gone'])
      open.set(true)
      expect(classesOf(el)).toEqual(['a', 'b', 'k-gone'])
    })
  })
})

describe('<Stagger> keeps a child element’s reactive style live', () => {
  describe.each(SHAPES)('%s', (label, wrap) => {
    it(label, () => {
      const color = signal('red')
      const root = mountIn(
        h(
          Stagger,
          { show: () => true },
          h('li', { style: wrap(() => ({ color: color() })), 'data-id': 's' }, 'x'),
        ),
      )
      const el = query(root, '[data-id="s"]') as HTMLElement
      expect(el.style.color).toBe('red')
      expect(el.style.getPropertyValue('--stagger-index')).toBe('0')
      color.set('blue')
      expect(el.style.color).toBe('blue')
      expect(el.style.getPropertyValue('--stagger-index')).toBe('0')
    })
  })
})

describe('kinetic(tag).collapse() keeps a reactive wrapper style live', () => {
  describe.each(SHAPES)('%s', (label, wrap) => {
    it(label, () => {
      const color = signal('red')
      const root = mountIn(
        h(
          kinetic('div').collapse(),
          { show: () => false, style: wrap(() => ({ color: color() })), 'data-id': 'c' },
          h('span', {}, 'hi'),
        ),
      )
      const el = query(root, '[data-id="c"]') as HTMLElement
      expect(el.style.color).toBe('red')
      expect(el.style.height).toBe('0px')
      color.set('blue')
      expect(el.style.color).toBe('blue')
      expect(el.style.height).toBe('0px')
    })
  })
})

describe('the diff covers CSS text, removed declarations and the server render', () => {
  it('a CSS-text style accessor: declarations are added, changed and removed', () => {
    const wide = signal(false)
    const K = kinetic('div').enter({ opacity: 0 })
    const root = mountIn(
      h(
        K,
        {
          show: () => false,
          style: () => (wide() ? 'color: blue; margin: 2px; padding:;' : 'color: red'),
          'data-id': 'k',
        },
        'hi',
      ),
    )
    const el = query(root, '[data-id="k"]') as HTMLElement
    expect(el.style.color).toBe('red')
    wide.set(true)
    expect(el.style.color).toBe('blue')
    expect(el.style.margin).toBe('2px')
    wide.set(false)
    expect(el.style.color).toBe('red')
    expect(el.style.margin).toBe('')
    expect(el.style.opacity).toBe('0')
  })

  it('an object style key that goes away is removed; numbers get px; custom properties and no style work', () => {
    const big = signal<boolean | undefined>(true)
    const K = kinetic('div').enter({ opacity: 0 })
    const root = mountIn(
      h(
        K,
        {
          show: () => false,
          style: () =>
            big() === undefined ? undefined : big() ? { width: 10, color: null, '--gap': 2 } : { color: 'red' },
          'data-id': 'k',
        },
        'hi',
      ),
    )
    const el = query(root, '[data-id="k"]') as HTMLElement
    expect(el.style.width).toBe('10px')
    expect(el.style.getPropertyValue('--gap')).toBe('2')
    big.set(false)
    expect(el.style.width).toBe('')
    expect(el.style.getPropertyValue('--gap')).toBe('')
    expect(el.style.color).toBe('red')
    big.set(undefined)
    expect(el.style.color).toBe('')
    expect(el.style.opacity).toBe('0')
  })

  it('stops following the element once it unmounts', () => {
    const open = signal(false)
    const K = kinetic('div').leaveClass({ to: 'k-gone' })
    const root = mountIn(
      h(K, { show: () => false, class: () => (open() ? 'on' : 'off'), 'data-id': 'k' }, 'hi'),
    )
    const el = query(root, '[data-id="k"]')
    cleanups.pop()?.()
    open.set(true)
    expect(classesOf(el)).toEqual(['k-gone', 'off'])
  })

  it('the server render carries the accessor class and style', async () => {
    const K = kinetic('div').leaveClass({ to: 'k-gone' }).leave({ opacity: 0 })
    const html = await renderToString(
      h(K, { show: () => false, class: () => 'panel', style: () => ({ color: 'red' }) }, 'hi'),
    )
    expect(html).toContain('panel')
    expect(html).toContain('k-gone')
    expect(html).toContain('color: red')
  })
})
