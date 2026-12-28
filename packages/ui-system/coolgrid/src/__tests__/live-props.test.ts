/**
 * A live prop on a grid component stays live: the wrapper hands the props on
 * without reading them. The published build turns a JSX spread into an object
 * spread, which reads every value once, so this holds for `lib/` as well.
 */
import { _rp, h, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { PyreonUI } from '@pyreon/ui-core'
import { enrichTheme } from '@pyreon/unistyle'
import { afterEach, describe, expect, it } from 'vitest'
import { Col, Container, Row } from '../index'

let dispose: (() => void) | undefined

afterEach(() => dispose?.())

const render = (grid: VNodeChild, root = document.createElement('div')): HTMLElement => {
  dispose = mount(h(PyreonUI as never, { theme: enrichTheme({} as never) }, grid), root)

  return root
}

describe.each(Object.entries({ Container, Row, Col }))('%s', (_name, Comp) => {
  it('follows a live class, id and aria-label', () => {
    const word = signal('one')
    const live = _rp(() => word()) as never
    const root = document.createElement('div')
    render(h(Comp as never, { class: live, id: live, 'aria-label': live } as never, 'text'), root)
    const el = root.querySelector('[data-coolgrid]')!
    const seen = () => [el.className.split(' ').at(-1), el.id, el.getAttribute('aria-label'), el.textContent]
    expect(seen()).toEqual(['one', 'one', 'one', 'text'])
    word.set('two')
    expect(seen()).toEqual(['two', 'two', 'two', 'text'])
  })
})

describe('the tag', () => {
  const tags = (row: object, col: object, container: object = {}) => {
    const grid = h(
      Container as never,
      { rowComponent: 'ul', ...container } as never,
      h(Row as never, { colComponent: 'li', ...row } as never, h(Col as never, col as never, 'text')),
    )

    return [...render(grid).querySelectorAll('[data-coolgrid]')].map((el) => el.tagName.toLowerCase())
  }

  it('is the default of the parent', () => {
    expect(tags({}, {})).toEqual(['div', 'ul', 'li'])
  })

  it('is the own `as` of a component before the default of its parent', () => {
    expect(tags({ as: 'nav' }, { as: 'section' }, { as: 'main' })).toEqual(['main', 'nav', 'section'])
  })

  it('is the own `component` before `as`', () => {
    const both = { as: 'nav', component: 'section' }
    expect(tags(both, both, both)).toEqual(['section', 'section', 'section'])
  })
})
