// Real Chromium: a view transition calls back a frame after the navigation is
// ready, so a sign-out can start in between. happy-dom has no
// `startViewTransition`; `reset-visit.test.ts` has the same with a stand-in.
import { h } from '@pyreon/core'
import { registerReset, resetScope, signal } from '@pyreon/reactivity'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, expect, it, vi } from 'vitest'
import { createRouter, RouterProvider, RouterView } from '../index'
import type { Router } from '../types'

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
let undo: (() => void)[] = []

afterEach(() => {
  for (const fn of undo.splice(0).reverse()) fn()
  vi.restoreAllMocks()
  window.location.hash = ''
})

it.each([0, 5, 40, 120])('a page whose view transition had started when the user signed out is never on the page (a reset of %i ms)', async (ms) => {
  const user = signal<string | null>('ada')
  window.location.hash = '#/other'
  const router: Router = createRouter({
    mode: 'hash',
    viewTransition: true,
    routes: [
      { path: '/login', component: () => h('h1', null, 'Sign in') },
      { path: '/other', component: () => h('p', null, 'other') },
      { path: '/orders', component: () => h('p', null, `orders of ${user.peek()}`) },
    ],
  })
  router.beforeEach((to) => (to.path === '/login' || user.peek() !== null ? true : '/login'))
  const { container, unmount } = mountInBrowser(h(RouterProvider, { router }, h(RouterView, null)))
  undo.push(unmount)
  await vi.waitFor(() => expect(container.textContent).toBe('other'))

  undo.push(registerReset(() => wait(ms)), registerReset(() => user.set(null)))
  const seen = new Set<string>()
  const watch = new MutationObserver(() => seen.add(container.textContent ?? ''))
  watch.observe(container, { childList: true, subtree: true, characterData: true })
  const real = document.startViewTransition.bind(document)
  let done: Promise<void> | undefined
  vi.spyOn(document, 'startViewTransition').mockImplementation((callback) => {
    const transition = real(callback)
    done ??= resetScope('user')

    return transition
  })
  await expect(router.push('/orders')).resolves.toBe('superseded')
  await done
  await vi.waitFor(() => expect(container.textContent).toBe('Sign in'))
  await wait(50)
  watch.disconnect()
  expect([...seen].filter((text) => text.includes('orders'))).toEqual([])
  expect(container.textContent).toBe('Sign in')
  expect(window.location.hash).toBe('#/login')
})
