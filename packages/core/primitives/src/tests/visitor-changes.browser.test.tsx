// What a visitor typed, ticked and chose before the page of the server is taken over stays in the fields of this package,
// and the app hears of it. The compiler turns this on for `<Field>`, `<Select>` and `<Toggle>` by name.

import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, trackVisitorChanges } from '@pyreon/runtime-dom'
import { flush } from '@pyreon/test-utils/browser'
import { userEvent } from 'vitest/browser'
import { afterEach, expect, it } from 'vitest'
import { Field, Select, Stack, Toggle } from '../index'

trackVisitorChanges()

/** What the server sends for the page below, without the styles. */
const PAGE =
  '<div><input id="line" type="text" value="a" /><textarea id="area" rows="3">a</textarea>' +
  '<select id="fruit"><option value="" disabled></option><option value="a" selected>a</option><option value="b">b</option><option value="c">c</option></select>' +
  '<input id="on" type="checkbox" role="switch" /></div>'

const ends: (() => void)[] = []

afterEach(() => {
  for (const end of ends.splice(0).toReversed()) end()
})

it.each([
  ['props that never change', false],
  ['a prop that can change', true],
])('text, a choice and a tick stay, with %s', async (_name, isLive) => {
  const line = signal('a')
  const area = signal('a')
  const fruit = signal('a')
  const isOn = signal(false)
  const isBusy = signal(false)
  const options = ['a', 'b', 'c'].map((value) => ({ value, label: value }))
  /** One more prop that reads a signal, written as the compiler writes it. */
  const withLive = <P extends object>(props: P): P =>
    isLive ? Object.defineProperty(props, 'disabled', { get: isBusy, enumerable: true, configurable: true }) : props
  const App = () =>
    h(Stack, {},
      h(Field, withLive({ id: 'line', value: () => line(), onChangeText: (next: string) => line.set(next) })),
      h(Field, withLive({ id: 'area', multiline: true, value: () => area(), onChangeText: (next: string) => area.set(next) })),
      h(Select, withLive({ id: 'fruit', options, value: () => fruit(), onChange: (next: string) => fruit.set(next) })),
      h(Toggle, withLive({ id: 'on', value: () => isOn(), onChange: (next: boolean) => isOn.set(next) })),
    )

  const root = document.body.appendChild(document.createElement('div'))
  ends.push(() => root.remove())
  root.innerHTML = PAGE
  const field = (id: string): HTMLInputElement => root.querySelector(`#${id}`)!
  const fields = ['line', 'area', 'fruit', 'on'].map(field)

  for (const id of ['line', 'area']) {
    await userEvent.click(field(id))
    await userEvent.keyboard('{End}b')
  }
  // With the keyboard: a choice that a script makes does not count as one of the visitor.
  field('fruit').focus()
  await userEvent.keyboard('c')
  await userEvent.click(field('on'))

  ends.push(hydrateRoot(root, h(App, null)))
  await flush()

  expect(['line', 'area', 'fruit', 'on'].map(field)).toEqual(fields)
  expect([field('line').value, field('area').value, field('fruit').value, field('on').checked]).toEqual(['ab', 'ab', 'c', true])
  expect([line(), area(), fruit(), isOn()]).toEqual(['ab', 'ab', 'c', true])

  line.set('later')
  isOn.set(false)
  expect([field('line').value, field('on').checked]).toEqual(['later', false])
})
