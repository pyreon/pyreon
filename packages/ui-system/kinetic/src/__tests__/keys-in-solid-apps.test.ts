/** `key` is a prop like any other in the JSX of a Solid app. A group finds its rows by it all the same. */
import { createSignal } from '@pyreon/solid-compat'
import { _live } from '@pyreon/solid-compat/internal'
import { jsx } from '@pyreon/solid-compat/jsx-runtime'
import type { Ref } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { kinetic } from '../index'

let end = (): void => {}
afterEach(() => end())

/** A row that is a component hands its `ref` on to the element that is animated, in every framework. */
const Item = (props: { name: string; ref?: Ref<HTMLElement> }) => jsx('li', { ref: props.ref, children: props.name })

it.each([
  ['elements', (name: string) => jsx('li', { children: name }, name)],
  ['components', (name: string) => jsx(Item, { name }, name)],
])('the row that is gone leaves, and not the last one: %s', async (_name, row) => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const Rows = kinetic('ul').group().leaveClass({ active: 'leave' })
  const [names, setNames] = createSignal(['a', 'b', 'c'])
  const root = document.body.appendChild(document.createElement('div'))
  const unmount = mount(jsx(Rows, { children: _live(() => names().map(row)) }), root)
  end = () => {
    unmount()
    root.remove()
  }
  setNames(['b', 'c'])
  await new Promise((resolve) => setTimeout(resolve, 5))
  const items = [...root.querySelectorAll('li')]
  expect(items.map((item) => item.textContent)).toEqual(['a', 'b', 'c'])
  expect(items.map((item) => item.className)).toEqual(['leave', '', ''])
  expect(warn).not.toHaveBeenCalled()
  warn.mockRestore()
})
