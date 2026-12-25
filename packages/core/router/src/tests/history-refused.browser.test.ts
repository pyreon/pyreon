/**
 * Back after a history write the browser refused, in real Chromium, which
 * decides in what order the listeners of the window are called.
 */
import { _isRefused, _location, _onPopstate, _writeHistory } from '@pyreon/reactivity/internal'
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { createRouter, RouterProvider, RouterView } from '../index'

const start = location.href

afterEach(() => {
  vi.restoreAllMocks()
  history.replaceState(null, '', start)
})

it('every listener reads the address of the entry Back went to, also one added before the refusal', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  // Back goes to a pushed entry, not to a replaced one. Every test file is a frame
  // of one page, and once a frame that pushed was removed, WebKit's Back gives a
  // replaced entry the address it had before.
  history.pushState(null, '', '?x=1')
  history.pushState(null, '', '?x=1')
  const seen: string[] = []

  let stop = () => {}

  const back = new Promise<void>((resolve) => {
    stop = _onPopstate(() => {
      seen.push(_location().search)
      resolve()
    })
  })
  vi.spyOn(history, 'replaceState').mockImplementation(() => {
    throw new DOMException('too often', 'SecurityError')
  })
  _writeHistory('replaceState', null, '?x=2')
  expect(_isRefused()).toBe(true)
  expect(_location().search).toBe('?x=2')
  history.back()
  await back
  stop()
  expect(seen).toEqual(['?x=1'])
  expect(_location().search).toBe('?x=1')
})

// A browser runs promises between two listeners of one event, so a router that
// listened first would build the page of the entry while the refused address counts.
it('Back to an entry with the same address shows its page', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const reads: string[] = []

  const A = () => {
    reads.push(_location().search + _location().hash)

    return h('p', null, 'A')
  }
  history.replaceState(null, '', '/a')
  const router = createRouter({
    mode: 'history',
    routes: [
      { path: '/a', component: A },
      { path: '/b', component: () => h('p', null, 'B') },
    ],
  })
  const el = document.createElement('div')
  const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), el)
  await router.push('/a')
  await vi.waitFor(() => expect(el.textContent).toBe('A'))
  history.pushState({ __pyreonIdx: (history.state?.__pyreonIdx ?? 0) + 1 }, '', location.href)
  const refused = vi.spyOn(history, 'pushState').mockImplementation(() => {
    throw new DOMException('too often', 'SecurityError')
  })
  expect(await router.push('/b?q=7')).toBe('committed')
  await vi.waitFor(() => expect(el.textContent).toBe('B'))
  refused.mockRestore()
  reads.length = 0
  history.back()
  await vi.waitFor(() => expect(el.textContent).toBe('A'))
  expect(reads).toEqual([''])
  expect(router.currentRoute().path).toBe('/a')
  unmount()
  router.destroy()
})
