/**
 * The first page is refused, and there is no page to stay on (#5495): the route's error state shows, never a blank
 * page. One rule for every way a first navigation ends with nothing shown (`endFirst` in router.ts).
 */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, notFound, redirect, RouterProvider, RouterView } from '../index'
import type { RouteRecord, RouterInstance, RouterOptions } from '../types'

const settle = (ms = 15) => new Promise<void>((r) => setTimeout(r, ms))
const BUILT_IN = 'This page could not be loaded. Reload the page to try again.'

const cleanups: (() => void)[] = []
let warnings: string[] = []

beforeEach(() => {
  warnings = []
  vi.spyOn(console, 'warn').mockImplementation((...said) => void warnings.push(said.map(String).join(' ')))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0).toReversed()) cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

/** What the refused page did: nothing may be in here. */
const ran: string[] = []

/** An app at `/orders`, the page the visitor opens; `record` says how it is refused. */
function open(record: Partial<RouteRecord>, options: Partial<RouterOptions> = {}) {
  ran.length = 0
  const onError = vi.fn()
  const { routes = [], ...more } = options
  window.history.replaceState(null, '', '/orders')
  const router = createRouter({
    mode: 'history',
    routes: [
      { path: '/orders', component: () => (ran.push('component'), 'ORDERS'), loader: async () => void ran.push('loader'), ...record },
      { path: '/open', component: () => 'OPEN' },
      { path: '/admin', component: () => (ran.push('component'), 'ADMIN'), beforeEnter: () => false },
      ...routes,
    ],
    onError,
    ...more,
  }) as unknown as RouterInstance
  cleanups.push(() => router.destroy())
  const el = document.createElement('div')
  const show = () => {
    cleanups.push(mount(h(RouterProvider, { router }, h(RouterView, null)), el))
  }

  return { router, onError, show, text: () => el.textContent }
}

/** The warning of a refused first page. */
const refusals = () => warnings.filter((said) => said.includes('was refused, and there is no page to stay on'))

const thrower = (thrown: () => unknown) => () => {
  throw thrown()
}

const WAYS: [string, Partial<RouteRecord>, Partial<RouterOptions>?][] = [
  ['a guard returns false', { beforeEnter: () => false }],
  ['a guard returns false later', { beforeEnter: async () => (await settle(3), false) }],
  ['route middleware returns false', { middleware: () => false }],
  ['a global guard returns false', {}, { beforeEach: [(to) => to.path === '/open'] }],
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an answer the router does not know
  ['a guard returns null', { beforeEnter: () => null as unknown as boolean }],
  ['a guard throws redirect()', { beforeEnter: thrower(() => redirect('/open')) }],
  ['a guard says notFound(), and there is no page for it', { beforeEnter: () => notFound() }],
]

describe.each([
  ['the router starts it', (_: RouterInstance) => {}],
  ['a navigation to the page on screen (a client-only app of zero)', (router: RouterInstance) => void router.replace('/orders')],
])('nothing on the page yet, and %s', (_name, start) => {
  it.each(WAYS)('%s: the built-in message, one warning', async (way, record, options) => {
    const page = open(record, options)
    page.show()
    start(page.router)
    await settle()
    expect(page.text()).toBe(BUILT_IN)
    expect(refusals()).toEqual([expect.stringContaining('The first page "/orders" was refused')])
    expect(refusals()[0]).toContain("return '/login'")
    // Only an answer the router does not know is an error of the app.
    expect(page.onError.mock.calls.map(([error]) => (error as Error).message)).toEqual(way.endsWith('null') ? [expect.stringContaining('returned null')] : [])
    expect(ran).toEqual([])
  })

  it('a redirect to a page that is refused: the error state of that page', async () => {
    const page = open({ beforeEnter: () => '/admin' })
    page.show()
    start(page.router)
    await settle()
    expect(page.text()).toBe(BUILT_IN)
    expect(refusals()).toEqual([expect.stringContaining('The first page "/admin" was refused')])
    expect(ran).toEqual([])
  })

  it('pages that send the visitor to each other: the error state, once the router gives up', async () => {
    const page = open({ beforeEnter: () => '/b' }, { routes: [{ path: '/b', component: () => 'B', beforeEnter: () => '/orders' }] })
    page.show()
    start(page.router)
    await settle(40)
    expect(page.text()).toBe(BUILT_IN)
    expect(ran).toEqual([])
  })

  it("the route's errorComponent, with an error that says so", async () => {
    const errorComponent = vi.fn((props: { error?: unknown }) => `ERROR ${(props.error as Error).message}`)
    const page = open({ beforeEnter: () => false, errorComponent })
    page.show()
    start(page.router)
    await settle()
    expect(page.text()).toBe('ERROR [Pyreon Router] The page was refused')
    expect(errorComponent).toHaveBeenCalledTimes(1)
  })

  it('a guard that throws keeps its own error, reported once, without the warning', async () => {
    const failure = new Error('auth is down')
    const page = open({ beforeEnter: thrower(() => failure), errorComponent: (props) => `ERROR ${(props.error as Error).message}` })
    page.show()
    start(page.router)
    await settle()
    expect(page.text()).toBe('ERROR auth is down')
    expect(page.onError.mock.calls.map(([error]) => error)).toEqual([failure])
    expect(refusals()).toEqual([])
  })
})

describe('what comes after', () => {
  it('a navigation that commits shows its page', async () => {
    const page = open({ beforeEnter: () => false })
    page.show()
    await settle()
    expect(await page.router.push('/open')).toBe('committed')
    expect(page.text()).toBe('OPEN')
    expect(await page.router.push('/admin')).toBe('cancelled')
    // Now there is a page to stay on.
    expect(page.text()).toBe('OPEN')
    expect(refusals()).toHaveLength(1)
  })

  it('the same page again, once its guard approves: shown by the first click', async () => {
    let isOpen = false
    const page = open({ beforeEnter: () => isOpen })
    page.show()
    await settle()
    expect(await page.router.push('/orders')).toBe('cancelled')
    expect(page.text()).toBe(BUILT_IN)
    const again = open({ beforeEnter: () => isOpen })
    again.show()
    await settle()
    isOpen = true
    expect(await again.router.push('/orders')).toBe('committed')
    expect(again.text()).toBe('ORDERS')
  })

  it('a navigation that is refused as well leaves the error state', async () => {
    const page = open({ beforeEnter: () => false })
    page.show()
    await settle()
    expect(await page.router.push('/admin')).toBe('cancelled')
    expect(page.text()).toBe(BUILT_IN)
  })

  it('a guard that goes on by itself (`push()` and `false`) shows the page it went to, and no error state before', async () => {
    const page = open({ beforeEnter: () => (void page.router.push('/open'), false) })
    const seen: (string | null)[] = []
    page.show()
    for (let i = 0; i < 8; i++) {
      seen.push(page.text())
      await Promise.resolve()
    }
    await settle()
    expect(seen).not.toContain(BUILT_IN)
    expect(page.text()).toBe('OPEN')
    expect(refusals()).toEqual([])
  })

  it('a `redirect` function that throws on the way to the first page: its error shows, and the caller has it too', async () => {
    const failure = new Error('no such tenant')
    const page = open({ redirect: thrower(() => failure) as () => string, errorComponent: (props) => `ERROR ${(props.error as Error).message}` })
    page.show()
    await expect(page.router.replace('/orders')).rejects.toBe(failure)
    expect(page.text()).toBe('ERROR no such tenant')
    expect(refusals()).toEqual([])
  })

  it('a first page after a reset that is refused shows the error state as well', async () => {
    let isOpen = true
    const page = open({ beforeEnter: () => isOpen })
    page.show()
    await settle()
    expect(page.text()).toBe('ORDERS')
    isOpen = false
    await resetScope('user', { tabs: false })
    await settle()
    expect(page.text()).toBe(BUILT_IN)
    expect(refusals()).toHaveLength(1)
  })

  it('a router that is gone says nothing', async () => {
    const page = open({ beforeEnter: async () => (await settle(3), false) })
    page.router.destroy()
    await settle()
    expect(refusals()).toEqual([])
    expect(page.router._initialError.peek()).toBeNull()
  })
})

describe('a step that sends the document elsewhere', () => {
  const leaves = () => vi.spyOn(window.location, 'replace').mockImplementation(() => {})

  it('by its address: nothing shows while the browser is on its way', async () => {
    const assigned = leaves()
    const page = open({ beforeEnter: () => 'https://login.example.com/' })
    page.show()
    await settle()
    expect(assigned).toHaveBeenCalledTimes(1)
    expect(page.text()).toBe('')
    expect(refusals()).toEqual([])
  })

  it('and the document stayed after all: the next first page shows its refusal', async () => {
    leaves()
    let answer: string | false = 'https://login.example.com/report.pdf'
    const page = open({ beforeEnter: () => answer })
    page.show()
    await settle()
    expect(page.text()).toBe('')
    answer = false
    await resetScope('user', { tabs: false })
    await settle()
    expect(page.text()).toBe(BUILT_IN)
  })

  it('a memory router does not follow it: the page is refused', async () => {
    const assigned = leaves()
    const page = open({ beforeEnter: () => 'https://login.example.com/' }, { mode: 'memory', initialEntries: ['/orders'] })
    page.show()
    await settle()
    expect(page.text()).toBe(BUILT_IN)
    expect(assigned).not.toHaveBeenCalled()
  })
})
