/**
 * A visitor types into the form of an island before the island is hydrated
 * (#5583). Its handlers hear of it once, when they are there, and so do those of
 * the page around it. Real input: only that marks a field as changed.
 */
import { type ComponentFn, h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, trackVisitorChanges } from '@pyreon/runtime-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { hydrateIslands } from '../client'
import { type HydrationStrategy, island } from '../island'

trackVisitorChanges()

const ends: (() => void)[] = []

afterEach(() => {
  for (const end of ends.splice(0).toReversed()) end()
})

/** The page of the server, with a visitor who types into its island and leaves the field. */
async function visit(html: string): Promise<{ host: HTMLElement; field: HTMLInputElement }> {
  const host = document.body.appendChild(document.createElement('div'))
  const elsewhere = document.body.appendChild(document.createElement('button'))
  host.innerHTML = html
  ends.push(() => {
    host.remove()
    elsewhere.remove()
  })
  const field = host.querySelector('input')!
  await userEvent.click(field)
  await userEvent.keyboard('b')
  elsewhere.focus()

  return { host, field }
}

const marker = (hydrate: HydrationStrategy): string =>
  `<pyreon-island data-component="Name" data-props="{}" data-hydrate="${hydrate}"><input value="a"></pyreon-island>`

function nameField(): { name: () => string; Name: ComponentFn } {
  const name = signal('a')
  const onInput = (e: Event): void => name.set((e.currentTarget as HTMLInputElement).value)

  return { name, Name: () => h('input', { value: () => name(), onInput }) }
}

it('an island on a static page gets what was typed into it', async () => {
  const { host, field } = await visit(marker('load'))
  const { name, Name } = nameField()
  const events = vi.fn()
  for (const type of ['input', 'change']) host.addEventListener(type, () => events(type))
  ends.push(hydrateIslands({ Name: async () => ({ default: Name }) }))
  await vi.waitFor(() => expect(name()).toBe('ab'))
  expect(field.value).toBe('ab')
  expect(events.mock.calls).toEqual([['input'], ['change']])
})

it('an island in a hydrated page gets it when it is hydrated, and the page has heard of it once', async () => {
  const { host, field } = await visit(`<form><!--$pas-->${marker('load')}<!--$pae--></form>`)
  const { name, Name } = nameField()
  let land!: () => void
  const code = new Promise<{ default: ComponentFn }>((done) => (land = () => done({ default: Name })))
  const Island = island(() => code, { name: 'Name', hydrate: 'load' })
  const onChange = vi.fn()
  ends.push(hydrateRoot(host, h('form', { onChange }, h(Island, {}))))
  expect([field.value, name()]).toEqual(['ab', 'a'])
  expect(onChange).toHaveBeenCalledTimes(1)

  land()
  await vi.waitFor(() => expect(name()).toBe('ab'))
  expect(host.querySelector('input')).toBe(field)
  expect(onChange).toHaveBeenCalledTimes(1)
})

it('the page hears of a field in an island that is never hydrated', async () => {
  const { host } = await visit(`<form><!--$pas-->${marker('never')}<!--$pae--></form>`)
  const Island = island(async () => ({ default: nameField().Name }), { name: 'Name', hydrate: 'never' })
  const onChange = vi.fn()
  ends.push(hydrateRoot(host, h('form', { onChange }, h(Island, {}))))
  expect(onChange).toHaveBeenCalledTimes(1)
})
