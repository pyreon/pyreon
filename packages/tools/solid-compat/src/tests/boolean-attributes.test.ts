/**
 * `''`, `0` and `NaN` on a boolean attribute, measured against `spread()` and `ssrElement()` of `solid-js/web` 1.9.21: the property of
 * the element gets it, and it is `false` there. `disabled={error}` without an
 * error is a button that works.
 */
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { jsx } from '../jsx-runtime'

const shown = (tag: string, props: Record<string, unknown>): Element => {
  const host = document.createElement('div')
  mount(jsx(tag, props), host)

  return host.firstElementChild!
}

it.each([
  ['button', 'disabled'],
  ['details', 'open'],
  ['form', 'noValidate'],
  ['input', 'checked'],
  ['input', 'readOnly'],
  ['input', 'readonly'],
  ['select', 'multiple'],
  ['video', 'muted'],
  ['video', 'playsinline'],
  ['div', 'hidden'],
])("<%s %s> is off with '', 0 and NaN", async (tag, name) => {
  const props = (value: unknown) => ({ [name]: value, ...(name === 'checked' && { type: 'checkbox' }) })
  const off = shown(tag, props(false)).outerHTML
  expect(shown(tag, props(true)).outerHTML).not.toBe(off)
  for (const blank of ['', 0, Number.NaN]) {
    expect(shown(tag, props(blank)).outerHTML).toBe(off)
    expect(await renderToString(jsx(tag, props(blank)))).toBe(await renderToString(jsx(tag, props(false))))
  }
})

it.each([
  ['a', 'download'],
  ['div', 'itemScope'],
  ['x-box', 'open'],
])("<%s %s> stays with ''", async (tag, name) => {
  expect(shown(tag, { [name]: '' }).hasAttribute(name)).toBe(true)
  expect(await renderToString(jsx(tag, { [name]: '' }))).toBe(`<${tag} ${name.toLowerCase()}=""></${tag}>`)
})
