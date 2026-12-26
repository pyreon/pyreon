/**
 * The element-spread table (#5405) in Chromium: the fixture compiled by the
 * REAL transform, mounted and hydrated from the HTML that
 * `element-spread.test.ts` pins (the server renderer cannot run here).
 */
import { h } from '@pyreon/core'
import type { ComponentFn, Props } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { mount } from '../index'
import * as fixture from './fixtures/element-spread.fixture'
import html from './fixtures/element-spread.json'
import { elementSpreadTable } from './_element-spread-table'
import type { Fixture, ServerHtml } from './_element-spread-table'

elementSpreadTable(fixture as unknown as Fixture, () => html as ServerHtml)

it.each([
  ['a function: the corrected value is shown at each key', true, '1'],
  ['a plain value that stays the same: the typed text stays', false, '1a'],
] as const)('typing into a field that takes digits only, %s', async (_, asFunction, shown) => {
  const text = signal('')
  const keys = signal(0)
  const digits = () => text().replaceAll(/\D/g, '')
  const make = () => ({
    value: asFunction ? digits : digits(),
    title: `${keys()} keys`,
    onInput: (e: Event) => {
      text.set((e.target as HTMLInputElement).value)
      keys.update((n) => n + 1)
    },
  })
  const box = document.createElement('div')
  document.body.append(box)
  const stop = mount(h(fixture.CALLS['an object by name'] as unknown as ComponentFn, { make } as Props), box)
  const input = box.querySelector('input')!
  await userEvent.type(input, '1a')
  expect([input.title, input.value]).toEqual(['2 keys', shown])
  await userEvent.type(input, '2')
  expect([input.title, input.value]).toEqual(['3 keys', '12'])
  stop()
  box.remove()
})
