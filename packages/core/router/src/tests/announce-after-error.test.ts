/**
 * `<RouterView>` says a page that comes. Not the one that the app starts with, which a screen reader reads by itself, and not
 * a new query. A page that takes the place of an error is said, also at the same address.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearRouteAnnouncer } from '../announcer'
import { createRouter, RouterProvider, RouterView } from '../index'
import { _isAfterError } from '../internal'
import type { RouterInstance } from '../types'

let undo: (() => void) | undefined
const said = (): string | null => document.querySelector('[data-pyreon-route-announcer]')?.textContent ?? null
const settle = () => new Promise((resolve) => setTimeout(resolve, 30))

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))

afterEach(() => {
  undo?.()
  clearRouteAnnouncer()
  vi.restoreAllMocks()
})

/** An app that starts at `/orders`, which only opens for somebody who is signed in. */
function start(isSignedIn: boolean) {
  const visitor = { isSignedIn }
  const router = createRouter({
    mode: 'memory',
    url: '/orders',
    routes: [
      { path: '/orders', component: () => h('p', null, 'orders'), beforeEnter: () => visitor.isSignedIn },
      { path: '/help', component: () => h('p', null, 'help') },
    ],
  }) as RouterInstance
  const root = document.body.appendChild(document.createElement('div'))
  const leave = mount(h(RouterProvider, { router }, h(RouterView, {})), root)
  undo = () => {
    leave()
    root.remove()
    router.destroy()
  }

  return { router, visitor, text: () => root.textContent }
}

it('the first page, and a new query of it, are not said', async () => {
  const { router, text } = start(true)
  await settle()
  await router.push('/orders?page=2')
  await settle()
  expect([text(), said()]).toEqual(['orders', null])
})

it('a first page that was refused is said when it comes through its own link, and a new query after that is not', async () => {
  document.title = ''
  const { router, visitor, text } = start(false)
  await settle()
  expect([text(), said()]).toEqual([expect.stringContaining('could not be loaded'), null])
  visitor.isSignedIn = true
  await router.push('/orders')
  await settle()
  expect([text(), said()]).toEqual(['orders', '/orders'])
  clearRouteAnnouncer()
  await router.push('/orders?page=2')
  await settle()
  expect(said()).toBeNull()
})

it('and another page is said as always', async () => {
  document.title = ''
  const { router } = start(false)
  await settle()
  await router.push('/help')
  await settle()
  expect(said()).toBe('/help')
})

it('an `afterEach` of an announcer can ask whether the page has replaced an error', async () => {
  const { router, visitor } = start(false)
  const answers: boolean[] = []
  router.afterEach(() => void answers.push(_isAfterError(router)))
  await settle()
  visitor.isSignedIn = true
  await router.push('/orders')
  await router.push('/help')
  expect(answers).toEqual([true, false])
})
