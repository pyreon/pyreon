/** A part opens with a click and fails in two places. Its boundary shows it, and the menu beside it stays and works. */
import { h } from '@pyreon/core'
import { setErrorHandler } from '@pyreon/reactivity'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mount } from '../index'
import { isOpen, Page, user } from './fixtures/one-boundary.fixture'

let host: HTMLElement
let stop: () => void
/** What the error handler of the app hears. */
let told: string[]

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  host = document.createElement('div')
  document.body.append(host)
  told = []
  setErrorHandler((err) => told.push((err as Error).message))
  user.set(null)
  isOpen.set(false)
  stop = mount(h(Page, null), host)
})

afterEach(() => {
  stop()
  setErrorHandler(undefined as never)
  vi.restoreAllMocks()
  host.remove()
})

const click = (text: string): void => {
  const button = [...host.querySelectorAll('button')].find((b) => b.textContent === text)
  expect(button, text).toBeDefined()
  button!.click()
}

it('the menu stays, and "Try again" shows the fallback until the part can be built', () => {
  const menu = host.querySelector('nav')
  click('Profile')
  expect(host.textContent).toBe('ProfileNo profile Try again')
  click('Try again')
  expect(host.textContent).toBe('ProfileNo profile Try again')

  user.set({ name: 'Ann', age: 7 })
  click('Try again')
  expect(host.querySelector('section')?.textContent).toBe('Ann7')
  expect(host.querySelector('nav')).toBe(menu)

  user.set(null)
  expect(host.textContent).toBe('ProfileNo profile Try again')
  expect(host.querySelector('nav')).toBe(menu)
  // The second computed of the part, each time that it was built and failed. Browsers differ in the message.
  expect(told).toHaveLength(2)
})

it('the menu closes the part that failed', () => {
  click('Profile')
  click('Profile')
  user.set({ name: 'Ann', age: 7 })
  click('Try again')
  expect(host.textContent).toBe('Profile')
  click('Profile')
  expect(host.querySelector('section')?.textContent).toBe('Ann7')
  expect(told).toHaveLength(1)
})
