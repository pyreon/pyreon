/** A field whose component gives its `value` as a function, with real keys: the text, the cursor and the options. */
import { h } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { useState } from './hooks'
import { jsx as typedJsx } from './jsx-runtime'

const jsx = typedJsx as (type: unknown, props: Record<string, unknown>) => VNodeChild
const settled = () => new Promise((resolve) => setTimeout(resolve, 20))

interface Given {
  value: string
  title?: string
  options?: string[]
  onChangeText?: (text: string) => void
}

const textOf = (event: Event) => (event.target as HTMLInputElement).value

const Box = (props: Given) =>
  h('input', {
    title: props.title,
    value: () => props.value,
    onInput: (event: Event) => props.onChangeText?.(textOf(event)),
  })

const Area = (props: Given) =>
  h('textarea', {
    title: () => props.title,
    value: () => props.value,
    onInput: (event: Event) => props.onChangeText?.(textOf(event)),
  })

const Choice = (props: Given) =>
  h(
    'select',
    { value: () => props.value },
    ...(props.options ?? []).map((value) => h('option', { key: value, value }, value)),
  )

let unmount = () => {}
let change: (next: Partial<Given>) => void

const show = (type: unknown, first: Given): HTMLInputElement => {
  const App = () => {
    const [given, set] = useState(first)
    change = (next) => set((now: Given) => ({ ...now, ...next }))

    return jsx(type, { ...given, onChangeText: (value: string) => change({ value }) })
  }
  const mounted = mountInBrowser(jsx(App, {}) as never)
  unmount = mounted.unmount

  return mounted.container.querySelector<HTMLInputElement>('input, textarea, select')!
}

afterEach(() => unmount())

it.each([
  ['input', Box],
  ['textarea', Area],
])('<%s>: from outside, typed in the middle, from outside again', async (_, type) => {
  const field = show(type, { value: '' })
  change({ value: 'abcd' })
  await settled()
  expect(field.value).toBe('abcd')

  await userEvent.click(field)
  field.setSelectionRange(2, 2)
  await userEvent.keyboard('x')
  await settled()
  await userEvent.keyboard('y')
  await settled()
  expect(field.value).toBe('abxycd')
  expect(field.selectionStart).toBe(4)

  // Another prop changes while the user types.
  change({ title: 'new' })
  await settled()
  expect(field.title).toBe('new')
  expect(field.selectionStart).toBe(4)
  expect(document.activeElement).toBe(field)
  await userEvent.keyboard('z')
  await settled()
  expect(field.value).toBe('abxyzcd')
  expect(field.selectionStart).toBe(5)

  change({ value: 'other' })
  await settled()
  expect(field.value).toBe('other')
  expect(document.activeElement).toBe(field)
})

it('<select>: the options and the value change in one render', async () => {
  const field = show(Choice, { value: 'a', options: ['a', 'b'] })
  await userEvent.selectOptions(field, 'b')
  change({ value: 'd', options: ['c', 'd'] })
  await settled()
  expect(field.value).toBe('d')
  change({ value: 'c' })
  await settled()
  expect(field.value).toBe('c')
})
