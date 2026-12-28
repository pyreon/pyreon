/** A component that is not marked as `nativeCompat` can give a field its `value` as a function. */
import { h } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { useState } from '../hooks'
import { jsx as typedJsx } from '../jsx-runtime'

const jsx = typedJsx as (type: unknown, props: Record<string, unknown>) => VNodeChild
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20))

interface Given {
  value?: unknown
  title?: string
}

const Box = (props: Given) => h('input', { title: props.title, value: () => props.value })
const Area = (props: Given) => h('textarea', { value: () => props.value })

const Choice = (props: Given) =>
  h(
    'select',
    { value: () => props.value },
    ...['one', 'two'].map((value) => h('option', { value }, value)),
  )

let page: HTMLElement
let unmount: () => void
let change: (next: Given) => void

const show = (type: unknown, first: Given): HTMLInputElement => {
  const App = () => {
    const [given, set] = useState(first)
    change = set

    return jsx('form', { children: jsx(type, { ...given }) })
  }
  unmount = mount(jsx(App, {}), page)

  return page.querySelector<HTMLInputElement>('input, textarea, select')!
}

beforeEach(() => {
  page = document.body.appendChild(document.createElement('div'))
})

afterEach(() => {
  unmount()
  page.remove()
})

it.each([
  ['input', Box],
  ['textarea', Area],
  ['select', Choice],
])('<%s> shows the value of the last render, on the same element', async (tag, type) => {
  const field = show(type, { value: 'one' })
  change({ value: 'two' })
  await settled()
  expect(page.querySelector(tag)).toBe(field)
  expect(field.value).toBe('two')
})

it('a form that is reset shows the value of the last render', async () => {
  const field = show(Box, { value: 'one' })
  change({ value: 'two' })
  await settled()
  field.value = 'typed'
  page.querySelector('form')!.reset()
  expect(field.value).toBe('two')
})

it('a render leaves the text of a field without a value alone', async () => {
  const field = show(Box, { title: 'one' })
  field.value = 'typed'
  change({ title: 'two' })
  await settled()
  expect(field.title).toBe('two')
  expect(field.value).toBe('typed')
})

it('a field follows the function of the last render, also when both give the same text', async () => {
  const first = signal('same')
  const second = signal('same')
  const Either = (props: Given) =>
    h('input', { value: props.title === 'one' ? () => first() : () => second() })
  const field = show(Either, { title: 'one' })
  change({ title: 'two' })
  await settled()
  second.set('new')
  await settled()
  expect(field.value).toBe('new')
  first.set('old')
  await settled()
  expect(field.value).toBe('new')
})

it('a render does not write a value that the field shows already', async () => {
  const field = show(Box, { value: 'one' })
  const write = vi.spyOn(field, 'value', 'set')
  change({ value: 'one', title: 'two' })
  await settled()
  expect(field.title).toBe('two')
  expect(write).not.toHaveBeenCalled()
})

it.each([undefined, null])('a value that becomes %s empties the field', async (value) => {
  const field = show(Box, { value: 'one' })
  change({ value })
  await settled()
  expect(field.value).toBe('')
})

it('a render with a new `title` function leaves the text of a field without a value alone', async () => {
  const Titled = (props: Given) =>
    h('input', { title: () => props.title, value: () => props.value })
  const field = show(Titled, { title: 'one' })
  field.value = 'typed'
  change({ title: 'two' })
  await settled()
  expect(field.title).toBe('two')
  expect(field.value).toBe('typed')
})

it('a plain text that becomes a function with the same text follows its signal', async () => {
  const name = signal('one')
  const Later = (props: Given) => h('input', { value: props.title ? () => name() : 'one' })
  const field = show(Later, {})
  change({ title: 'two' })
  await settled()
  name.set('new')
  await settled()
  expect(field.value).toBe('new')
})

it('a function that gives a signal follows the signal of the last render only', async () => {
  const first = signal('first')
  const second = signal('second')
  const field = show(Box, { value: first })
  change({ value: second })
  await settled()
  expect(field.value).toBe('second')
  change({ value: first })
  await settled()
  second.set('new')
  await settled()
  expect(field.value).toBe('first')
})
