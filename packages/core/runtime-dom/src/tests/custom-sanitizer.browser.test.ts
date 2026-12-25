/**
 * `setSanitizer` is the app's policy, so the `innerHTML` prop uses it in every
 * browser, whether or not the element has the Sanitizer API's `setHTML`. Both
 * kinds of browser are run here: `setHTML` is taken away, or given a stand-in
 * where Chromium does not have it.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, sanitizeHtml, setSanitizer } from '../index'
import '../sanitizer'

type WithSetHTML = { setHTML?: ((html: string) => void) | undefined }
const proto = Element.prototype as unknown as WithSetHTML
const native = Object.getOwnPropertyDescriptor(Element.prototype, 'setHTML')

afterEach(() => {
  setSanitizer(null)
  if (native) Object.defineProperty(Element.prototype, 'setHTML', native)
  else delete proto.setHTML
})

/** Mounts `innerHTML`, then writes it again through its signal. */
function render(first: string, second: string): [string, string] {
  const html = signal(first)
  const container = document.createElement('div')
  mount(h('p', { innerHTML: () => html() }), container)
  const p = container.firstElementChild as Element
  const mounted = p.innerHTML
  html.set(second)

  return [mounted, p.innerHTML]
}

const textOnly = (html: string): string => html.replace(/<[^>]*>/g, '')

describe.each([
  ['with setHTML', true],
  ['without setHTML', false],
])('the innerHTML prop in a browser %s', (_label, has) => {
  const setHTML = vi.fn(function (this: Element, html: string) {
    this.innerHTML = html
  })
  const arrange = (): void => {
    setHTML.mockClear()
    if (has) Object.defineProperty(Element.prototype, 'setHTML', { value: setHTML, configurable: true, writable: true })
    else delete proto.setHTML
  }

  it('uses the registered sanitizer, on mount and on update', () => {
    arrange()
    setSanitizer(textOnly)
    expect(render('<b>one</b>', '<b>two</b>')).toEqual(['one', 'two'])
    expect(sanitizeHtml('<b>one</b>')).toBe('one')
    expect(setHTML).not.toHaveBeenCalled()
  })

  it('uses the default once the registered sanitizer is taken away', () => {
    arrange()
    setSanitizer(textOnly)
    setSanitizer(null)
    expect(render('<b>one</b>', '<b>two</b>')).toEqual(['<b>one</b>', '<b>two</b>'])
    expect(setHTML).toHaveBeenCalledTimes(has ? 2 : 0)
  })
})

it('dangerouslySetInnerHTML is written as it is, whatever is registered', () => {
  setSanitizer(textOnly)
  const html = signal({ __html: '<b>one</b>' })
  const container = document.createElement('div')
  mount(h('p', { dangerouslySetInnerHTML: () => html() } as never), container)
  expect(container.innerHTML).toBe('<p><b>one</b></p>')
  html.set({ __html: '<i>two</i>' })
  expect(container.innerHTML).toBe('<p><i>two</i></p>')
})

it.runIf(native !== undefined)("the browser's own setHTML is not asked when a sanitizer is registered", () => {
  setSanitizer(() => '<b id="mine">mine</b>')
  expect(render('<i>one</i>', '<i>two</i>')).toEqual(['<b id="mine">mine</b>', '<b id="mine">mine</b>'])
})
