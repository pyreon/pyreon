/** A first page that is refused, in Chromium: at an address behind `#`, and with two providers of one router (#5495). */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createRouter, Link, type Router, type RouterOptions, RouterProvider, RouterView } from '../index'

const REFUSED = 'This page could not be loaded. Reload the page to try again.'
const start = location.href
const cleanups: (() => void)[] = []

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))

afterEach(() => {
  for (const cleanup of cleanups.splice(0).toReversed()) cleanup()
  vi.restoreAllMocks()
  history.replaceState(null, '', start)
})

/** A router whose page `/orders` opens for whoever `isAllowed`, and what its guard was asked. */
function app(mode: RouterOptions['mode']) {
  const page = { isAllowed: false, asked: 0 }
  const router = createRouter({
    ...(mode && { mode }),
    routes: [
      { path: '/', component: () => h('p', null, 'HOME') },
      { path: '/orders', component: () => h('p', null, 'ORDERS'), beforeEnter: () => (page.asked++, page.isAllowed) },
      { path: '/open', component: () => h(Link, { to: '/orders' }, 'to the orders') },
    ],
  })

  return { page, router }
}

/** Shows `router` in a place of its own. */
function show(router: Router): { el: HTMLElement; leave: () => void } {
  const el = document.body.appendChild(document.createElement('div'))
  const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), el)
  let isThere = true
  const leave = (): void => {
    if (!isThere) return
    isThere = false
    unmount()
    el.remove()
  }
  cleanups.push(leave)

  return { el, leave }
}

it('behind #: the error state, then the page of a new address, and a click asks for the first one again', async () => {
  history.replaceState(null, '', '#/orders')
  const { page, router } = app('hash')
  const { el } = show(router)
  await vi.waitFor(() => expect(el.textContent).toBe(REFUSED))
  expect([location.hash, page.asked]).toEqual(['#/orders', 1])

  // As the visitor types it.
  location.hash = '#/open'
  await vi.waitFor(() => expect(el.textContent).toBe('to the orders'))
  history.back()
  await vi.waitFor(() => expect(page.asked).toBe(2))
  await vi.waitFor(() => expect(location.hash).toBe('#/open'))
  expect(el.textContent).toBe('to the orders')

  page.isAllowed = true
  el.querySelector('a')!.click()
  await vi.waitFor(() => expect(el.textContent).toBe('ORDERS'))
  expect(location.hash).toBe('#/orders')
})

it('two providers: both show the error state, the guard is asked once, and the one that stays goes on', async () => {
  history.replaceState(null, '', '/orders')
  const { page, router } = app('history')
  const [first, second] = [show(router), show(router)]
  await vi.waitFor(() => expect([first.el.textContent, second.el.textContent]).toEqual([REFUSED, REFUSED]))
  expect(page.asked).toBe(1)

  first.leave()
  await router.push('/orders')
  expect([second.el.textContent, page.asked]).toEqual([REFUSED, 2])
  page.isAllowed = true
  await router.push('/orders')
  await vi.waitFor(() => expect(second.el.textContent).toBe('ORDERS'))

  const third = show(router)
  await vi.waitFor(() => expect(third.el.textContent).toBe('ORDERS'))
  expect(second.el.textContent).toBe('ORDERS')
})
