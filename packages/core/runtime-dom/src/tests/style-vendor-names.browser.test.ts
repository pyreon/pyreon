/**
 * The names of a vendor in a style object, in Chromium: happy-dom drops the
 * properties it does not know. The text of a server for the same object is in
 * runtime-server's `ssr.test.ts`.
 */
import { h } from '@pyreon/core'
import { afterEach, expect, it, vi } from 'vitest'
import { mount } from '../index'

const box = document.createElement('div')
document.body.append(box)
afterEach(() => vi.restoreAllMocks())

const paragraph = (style: Record<string, unknown>): HTMLElement => {
  mount(h('p', { style }, 'one two three four five six'), box)

  return box.lastElementChild as HTMLElement
}

it('a number for WebkitLineClamp cuts the text after so many lines', () => {
  const lines = { width: 40, margin: 0, lineHeight: '20px', overflow: 'hidden', display: '-webkit-box', WebkitBoxOrient: 'vertical' }
  // `mount()` empties the box, so each height is read before the next one.
  expect(paragraph(lines).offsetHeight).toBeGreaterThan(40)
  const cut = paragraph({ ...lines, WebkitLineClamp: 2 })
  expect(cut.offsetHeight).toBe(40)

  // What a server writes for it is the same style.
  box.innerHTML = '<p style="-webkit-line-clamp: 2"></p>'
  expect((box.firstElementChild as HTMLElement).style.webkitLineClamp).toBe(cut.style.webkitLineClamp)
})

it('a name that starts with ms gets its first dash', () => {
  const set = vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty')
  paragraph({ msOverflowStyle: 'none' })
  expect(set.mock.calls.map(([name, value]) => [name, value])).toEqual([['-ms-overflow-style', 'none']])
})
