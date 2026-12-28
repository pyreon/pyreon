/** `resetScope('user')` and a WebView outside `<UserScope>`: while its `data` throws the page inside keeps the old one, so the reset fails. */
import { h } from '@pyreon/core'
import { resetScope, setErrorHandler, signal } from '@pyreon/reactivity'
import { _resetState } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { WebView } from '../index'

const undo: (() => void)[] = []

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  setErrorHandler(() => {})
})

afterEach(() => {
  for (const fn of undo.splice(0).reverse()) fn()
  // After a reset that failed, every page that comes stays empty.
  _resetState().joins = undefined
  vi.restoreAllMocks()
})

it('the data of a user who is gone', async () => {
  const user = signal<{ name: string } | null>({ name: 'ada' })
  const props = { html: '<p></p>' }
  Object.defineProperty(props, 'data', { get: () => user()!.name, enumerable: true })
  undo.push(mount(h(WebView, props as never), document.createElement('div')))
  user.set(null)
  await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
})
