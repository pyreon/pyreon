/**
 * The first page is refused, and there is no page to stay on (#5495): the route's error state shows, never a blank
 * page. One rule for every way a first navigation ends with nothing shown (`endNavigation` in router.ts).
 */
import { h, Show } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, lazySearch, notFound, redirect, RouterProvider, RouterView, useRoute } from '../index'
import { _asDocument, _beforeHydration } from '../internal'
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
    expect(page.text()).toBe('ERROR [Pyreon] The page was refused')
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

  it('a navigation that is refused as well leaves the error state, and asks nothing of the first page again', async () => {
    const guard = vi.fn(() => false)
    const page = open({ beforeEnter: guard })
    page.show()
    await settle()
    for (let i = 0; i < 3; i++) expect(await page.router.push('/admin')).toBe('cancelled')
    await settle()
    expect(page.text()).toBe(BUILT_IN)
    expect(guard).toHaveBeenCalledTimes(1)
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

  it('a redirect of the first page to one whose `redirect` function throws: its error shows, reported once', async () => {
    const failure = new Error('no such tenant')
    const page = open(
      { beforeEnter: () => '/tenant', errorComponent: (props) => `ERROR ${(props.error as Error).message}` },
      { routes: [{ path: '/tenant', component: () => 'TENANT', redirect: thrower(() => failure) as () => string }] },
    )
    page.show()
    await settle()
    expect(page.text()).toBe('ERROR no such tenant')
    expect(page.onError).toHaveBeenCalledTimes(1)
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

describe('a navigation that starts while the first page is undecided, with nothing on the screen', () => {
  const failure = new Error('stock is down')
  const further: RouteRecord[] = [
    { path: '/stock', component: () => 'STOCK', beforeEnter: thrower(() => failure), errorComponent: () => 'ERROR OF STOCK' },
    { path: '/slow', component: () => 'SLOW', beforeEnter: async () => (await settle(30), true) },
  ]

  it.each([
    ['is refused', '/admin', 0],
    ['fails', '/stock', 1],
  ])('%s: the first page is asked for again, and shows', async (_name, address, errors) => {
    const guard = vi.fn(async () => (await settle(5), true))
    const page = open({ beforeEnter: guard }, { routes: further })
    page.show()
    await settle(1)
    expect(await page.router.push(address)).toBe('cancelled')
    expect(page.text()).toBe('')
    await settle(20)
    expect(page.text()).toBe('ORDERS')
    expect(window.location.pathname).toBe('/orders')
    expect(guard).toHaveBeenCalledTimes(2)
    expect(page.onError).toHaveBeenCalledTimes(errors)
    expect(refusals()).toEqual([])
    // Shown, and the page that the loader ran for.
    expect(ran).toEqual(['loader', 'component'])
  })

  it('is refused because its guards keep adding more, and so is the first page then: that has an end', async () => {
    let runs = 0
    const add = (): void =>
      void page.router.beforeEach(async () => {
        runs++
        await Promise.resolve()
        add()
      })
    const page = open({}, { beforeEach: [() => settle(3)] })
    add()
    page.show()
    await settle(1)
    expect(await page.router.push('/open')).toBe('cancelled')
    await settle(20)
    // Ten rounds each: one guard a round for the navigation, and for the first page all that it has left.
    expect(runs).toBe(10 + 11 * 10)
    expect(page.onError).toHaveBeenCalledTimes(2)
    expect(page.text()).not.toBe('')
    await settle(20)
    expect(runs).toBe(120)
  })

  it.each([1, 12])('is refused before there is a view, %i times: the first page is asked for by the view, once', async (times) => {
    const guard = vi.fn(() => true)
    const page = open({ beforeEnter: guard })
    for (let left = times; left > 0; left--) expect(await page.router.push('/admin')).toBe('cancelled')
    await settle()
    expect(guard).not.toHaveBeenCalled()
    page.show()
    await settle()
    expect(page.text()).toBe('ORDERS')
    expect(guard).toHaveBeenCalledTimes(1)
    expect(refusals()).toEqual([])
  })

  it.each([
    ['reads the route and has no view', (isThere: () => boolean) => h('p', null, () => (isThere() ? 'ORDERS' : 'LOADING'))],
    ['shows its view once there is a page', (isThere: () => boolean) => h(Show, { when: isThere, fallback: 'LOADING' }, h(RouterView, null))],
  ])('is refused in an app that %s: the first page is asked for again', async (_, render) => {
    const App = () => {
      const route = useRoute()

      return render(() => route().matched.length > 0)
    }
    const guard = vi.fn(async () => (await settle(3), true))
    const page = open({ beforeEnter: guard })
    const el = document.createElement('div')
    cleanups.push(mount(h(RouterProvider, { router: page.router }, h(App, null)), el))
    await settle(1)
    expect(await page.router.push('/admin')).toBe('cancelled')
    expect(el.textContent).toBe('LOADING')
    await settle()
    expect(el.textContent).toBe('ORDERS')
    expect(guard).toHaveBeenCalledTimes(2)
  })

  it('is refused before there is a provider, in an app without a view: the provider asks for the first page', async () => {
    const guard = vi.fn(() => true)
    const page = open({ beforeEnter: guard })
    await page.router.push('/admin')
    const App = () => {
      const route = useRoute()

      return h('p', null, () => (route().matched.length > 0 ? 'ORDERS' : 'LOADING'))
    }
    const el = document.createElement('div')
    cleanups.push(mount(h(RouterProvider, { router: page.router }, h(App, null)), el))
    expect(guard).not.toHaveBeenCalled()
    await settle()
    expect(el.textContent).toBe('ORDERS')
    expect(guard).toHaveBeenCalledTimes(1)
  })

  it('a router that a test wrote by hand loads nothing', () => {
    const later = vi.spyOn(globalThis, 'queueMicrotask')
    const router = { currentRoute: () => ({ matched: [] }), push: async () => 'committed' } as unknown as RouterInstance
    const el = document.createElement('div')
    cleanups.push(mount(h(RouterProvider, { router }, 'the unit'), el))
    expect(el.textContent).toBe('the unit')
    expect(later).toHaveBeenCalled()
    for (const [step] of later.mock.calls) expect(step).not.toThrow()
  })

  it('is refused before there is a view: `isReady()` waits for the first page', async () => {
    const page = open({ beforeEnter: async () => (await settle(3), true) })
    const ready = page.router.isReady()
    expect(await page.router.push('/admin')).toBe('cancelled')
    await ready
    expect(ran).toEqual(['loader'])
    page.show()
    expect(page.text()).toBe('ORDERS')
  })

  it('fails for its caller (a `redirect` function that throws): the first page shows, and nothing is reported', async () => {
    const page = open({ beforeEnter: async () => (await settle(5), true) }, { routes: [{ path: '/tenant', component: () => 'TENANT', redirect: thrower(() => failure) as () => string }] })
    page.show()
    await settle(1)
    await expect(page.router.push('/tenant')).rejects.toBe(failure)
    await settle(20)
    expect(page.text()).toBe('ORDERS')
    expect(page.onError).not.toHaveBeenCalled()
  })

  it('is refused, and the first page fails then: its own error', async () => {
    const guard = vi.fn(async () => (await settle(5), thrower(() => failure)()))
    const page = open({ beforeEnter: guard, errorComponent: (props) => `ERROR ${(props.error as Error).message}` })
    page.show()
    await settle(1)
    expect(await page.router.push('/admin')).toBe('cancelled')
    await settle(20)
    expect(page.text()).toBe('ERROR stock is down')
    expect(page.onError).toHaveBeenCalledTimes(1)
  })

  describe('when the app is shown again', () => {
    /** The visitor is at `/account`, and the last provider has left the page. */
    async function away() {
      const first = vi.fn(() => true)
      const state = { isOpen: true, isFound: true }
      const guard = vi.fn(async () => (await settle(5), state.isOpen))
      const loader = async () => state.isFound || notFound()
      const page = open({ beforeEnter: first }, { routes: [{ path: '/account', component: () => 'ACCOUNT', beforeEnter: guard, loader }] })
      page.show()
      await settle()

      return { ...page, state, first, guard, leave: () => cleanups.pop()!() }
    }

    it.each([
      ['approves', true, 'ACCOUNT'],
      ['refuses', false, BUILT_IN],
    ])('is refused: the page at the address is asked for, and %s', async (_name, isOpen, shown) => {
      const page = await away()
      expect(await page.router.push('/account')).toBe('committed')
      page.leave()
      page.state.isOpen = isOpen
      page.first.mockClear()
      page.guard.mockClear()
      page.show()
      await settle(1)
      expect(await page.router.push('/admin')).toBe('cancelled')
      await settle(20)
      expect(page.text()).toBe(shown)
      expect(page.first).not.toHaveBeenCalled()
      expect(page.guard).toHaveBeenCalledTimes(2)
    })

    it('is refused, 14 times in one session: the page shows each time', async () => {
      const page = await away()
      await page.router.push('/account')
      for (let round = 0; round < 14; round++) {
        page.leave()
        page.show()
        await settle(1)
        await page.router.push('/admin')
        await settle(15)
        expect([round, page.text()]).toEqual([round, 'ACCOUNT'])
      }
    })

    it('is refused, each time from the guard of the page: that has an end, also when a page was shown before', async () => {
      const page = await away()
      await page.router.push('/account')
      page.leave()
      page.guard.mockClear()
      page.guard.mockImplementation(async () => {
        await settle(0)
        void page.router.push('/admin')

        return true
      })
      page.show()
      await settle(150)
      expect(page.text()).toBe(BUILT_IN)
      // Once for the provider, and ten times after a refused click.
      expect(page.guard).toHaveBeenCalledTimes(11)
      expect(page.router._loadingSignal.peek()).toBe(0)
    })

    it('is refused: a page that was not found is looked for again', async () => {
      const page = await away()
      page.state.isFound = false
      await page.router.push('/account')
      page.leave()
      page.state.isFound = true
      page.show()
      await settle(1)
      await page.router.push('/admin')
      await settle(20)
      expect(page.text()).toBe('ACCOUNT')
    })

    describe.each([
      ['was refused', () => false, BUILT_IN],
      ['had failed', thrower(() => failure), BUILT_IN],
      ['had sent the document to another site', () => 'https://login.example.com/report.pdf', ''],
    ])('the first page %s before the provider left', (_first, answer, shown) => {
      it.each([
        ['is refused', '/admin', 0],
        ['fails', '/stock', 1],
      ])('%s: the page is asked for, and shows', async (_name, address, errors) => {
        vi.spyOn(window.location, 'replace').mockImplementation(() => {})
        const guard = vi.fn<() => unknown>(answer)
        const page = open({ beforeEnter: guard as never }, { routes: further })
        page.show()
        await settle()
        expect(page.text()).toBe(shown)
        cleanups.pop()!()
        // One while nobody shows the router, and one that is on its way when the next provider comes.
        await page.router.push(address)
        guard.mockReset().mockReturnValue(true)
        page.onError.mockClear()
        const pushed = page.router.push(address)
        page.show()
        expect(await pushed).toBe('cancelled')
        await settle()
        expect(page.text()).toBe('ORDERS')
        expect(guard).toHaveBeenCalledTimes(1)
        expect(page.onError).toHaveBeenCalledTimes(errors)
      })
    })

    it.each([
      ['is refused', () => false, 0],
      ['fails', thrower(() => failure), 1],
    ])('%s, and it went to the address of the document, which had redirected: the page at the address shows', async (_name, answer, errors) => {
      const first = vi.fn<() => unknown>(() => '/account')
      const guard = vi.fn(async () => (await settle(5), true))
      const page = open({ beforeEnter: first as never }, { routes: [{ path: '/account', component: () => 'ACCOUNT', beforeEnter: guard }] })
      page.show()
      await settle(20)
      expect(page.text()).toBe('ACCOUNT')
      cleanups.pop()!()
      first.mockImplementation(answer)
      guard.mockClear()
      page.show()
      await settle(1)
      // The first navigation that the app starts itself.
      expect(await page.router.push('/orders')).toBe('cancelled')
      await settle(20)
      expect(page.text()).toBe('ACCOUNT')
      expect(guard).toHaveBeenCalledTimes(2)
      expect(page.onError).toHaveBeenCalledTimes(errors)
    })

    it('is refused beside a page that shows its own error: that stays', async () => {
      const loader = vi.fn(async () => thrower(() => failure)())
      const page = open({ beforeEnter: () => true, loader, errorComponent: () => 'ERROR OF ORDERS' })
      page.show()
      await settle()
      cleanups.pop()!()
      page.show()
      await settle()
      expect([page.text(), loader.mock.calls.length]).toEqual(['ERROR OF ORDERS', 2])
      expect(await page.router.push('/admin')).toBe('cancelled')
      await settle()
      expect([page.text(), loader.mock.calls.length]).toEqual(['ERROR OF ORDERS', 2])
    })

    it('is refused before that: nothing is asked for until then', async () => {
      const page = await away()
      await page.router.push('/account')
      page.leave()
      page.guard.mockClear()
      expect(await page.router.push('/admin')).toBe('cancelled')
      await settle()
      expect(page.guard).not.toHaveBeenCalled()
      page.state.isOpen = false
      page.show()
      await settle()
      expect(page.text()).toBe(BUILT_IN)
      expect(page.guard).toHaveBeenCalledTimes(1)
    })
  })

  it('a redirect of the first page that is over leaves the page alone that shows since', async () => {
    let asked = 0
    const page = open({ beforeEnter: () => ++asked > 1 || '/slow' }, { routes: further })
    page.show()
    await settle(1)
    // `/slow` is still thinking.
    expect(await page.router.push('/admin')).toBe('cancelled')
    await settle(5)
    expect(page.text()).toBe('ORDERS')
    await settle(50)
    expect(page.text()).toBe('ORDERS')
    expect(page.router._initialGate.peek()).toBe(false)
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

describe('a navigation that starts before the page of the server is taken over', () => {
  /** The page of the server at `/orders`. Its guard answers in the browser when `decide` is called. */
  async function drawn(record: Partial<RouteRecord> = {}, routes: RouteRecord[] = []) {
    const container = document.body.appendChild(document.createElement('div'))
    container.innerHTML = '<div data-pyreon-router-view><p>ORDERS</p></div>'
    cleanups.push(() => container.remove())
    let decide!: (answer: boolean) => void
    const decision = new Promise<boolean>((done) => (decide = done))
    const guard = vi.fn((): unknown => decision)
    const page = open({ beforeEnter: guard as never, ...record }, { routes })
    const answered = vi.fn()
    void _beforeHydration(page.router, false).then(answered)
    // The guard has been asked, and thinks.
    await settle(2)

    return { ...page, guard, decide, answered }
  }
  const failure = new Error('stock is down')
  const further: RouteRecord[] = [{ path: '/stock', component: () => 'STOCK', beforeEnter: thrower(() => failure) }]

  it.each([
    ['is refused', '/admin', 0],
    ['fails', '/stock', 1],
  ])('%s: the page is asked for again, loads its data once and is hydrated', async (_name, address, errors) => {
    const page = await drawn({}, further)
    expect(await page.router.push(address)).toBe('cancelled')
    await settle()
    expect(page.answered).not.toHaveBeenCalled()
    page.decide(true)
    await settle()
    expect(page.answered.mock.calls).toEqual([[true]])
    expect(ran).toEqual(['loader'])
    expect(page.guard).toHaveBeenCalledTimes(2)
    expect(page.onError).toHaveBeenCalledTimes(errors)
    page.show()
    expect(page.text()).toBe('ORDERS')
    expect(refusals()).toEqual([])
  })

  it('twice in a row', async () => {
    const page = await drawn({}, further)
    expect(await page.router.push('/admin')).toBe('cancelled')
    expect(await page.router.push('/stock')).toBe('cancelled')
    page.decide(true)
    await settle()
    expect(page.answered.mock.calls).toEqual([[true]])
    page.show()
    expect(page.text()).toBe('ORDERS')
  })

  it('and comes to a page: that one is mounted', async () => {
    const page = await drawn()
    expect(await page.router.push('/open')).toBe('committed')
    page.decide(true)
    await settle()
    expect(page.answered.mock.calls).toEqual([[false]])
    page.show()
    expect(page.text()).toBe('OPEN')
  })

  it('is refused, and then the page itself: the page of the server stays until there is another one', async () => {
    const page = await drawn()
    expect(await page.router.push('/admin')).toBe('cancelled')
    page.decide(false)
    await settle()
    expect(page.answered).not.toHaveBeenCalled()
    expect(refusals()).toEqual([expect.stringContaining('The first page "/orders" was refused')])
    expect(await page.router.push('/admin')).toBe('cancelled')
    await settle()
    expect(page.answered).not.toHaveBeenCalled()
    expect(await page.router.push('/open')).toBe('committed')
    await settle()
    expect(page.answered.mock.calls).toEqual([[false]])
    expect(ran).toEqual([])
  })

  it('is refused while a lazy `search` loads, the only step of the page', async () => {
    let load!: () => void
    const code = new Promise<void>((done) => (load = done))
    const page = await drawn({ beforeEnter: [], search: lazySearch(async () => (await code, (raw: Record<string, string>) => raw)) })
    const end = page.router.push('/admin')
    load()
    expect(await end).toBe('cancelled')
    await settle()
    expect(page.answered.mock.calls).toEqual([[true]])
  })

  it('goes to another document: the page is not asked for again', async () => {
    vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    const page = await drawn({}, [{ path: '/shop', component: () => 'SHOP', beforeEnter: () => _asDocument('/shop') }])
    await page.router.push('/shop')
    await settle()
    expect(page.guard).toHaveBeenCalledTimes(1)
    expect(page.answered).not.toHaveBeenCalled()
  })

  it('from its own guard, each time, and is refused: that has an end', async () => {
    const page = await drawn({ beforeEnter: () => (void page.router.push('/admin').catch(() => {}), false) })
    await settle(60)
    expect(refusals().length).toBeLessThanOrEqual(1)
    const { length } = warnings
    await settle(60)
    expect(warnings).toHaveLength(length)
    expect(ran).toEqual([])
  })
})
