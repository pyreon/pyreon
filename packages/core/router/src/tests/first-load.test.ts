/**
 * The first page of an app that came without its data (#5466): guards, then its loaders, then the page. Another
 * navigation goes first, and when that one comes to nothing, the page still loads (`loadFirst` in router.ts).
 */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRouter, lazy, preloadRoute, redirect, RouterProvider, RouterView, useBlocker, useLoaderData } from '../index'
import { _beforeHydration } from '../internal'
import { hydrateLoaderData, prefetchLoaderData } from '../loader'
import { setActiveRouter } from '../router'
import { serverData } from '../server-data'
import type { RouteRecord, RouterInstance, RouterOptions } from '../types'

const settle = (ms = 15) => new Promise<void>((r) => setTimeout(r, ms))
const text = (t: string) => () => h('p', null, t)

const page = () => {
  const d = useLoaderData()

  return h('p', null, () => `PAGE ${String(d())}`)
}

const boom = async () => {
  throw new Error('boom')
}

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
  setActiveRouter(null)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  // The time of the last reload.
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})

function create(record: Partial<RouteRecord>, extra: Partial<RouterOptions> = {}) {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const onError = vi.fn()
  const router = createRouter({
    routes: [
      { path: '/a', component: page, errorComponent: text('ERROR'), ...record },
      { path: '/b', component: text('B') },
      { path: '/no', component: text('NO'), beforeEnter: async () => (await settle(3), false) },
      { path: '/bad', component: text('BAD'), loader: boom },
    ],
    url: '/a',
    onError,
    ...extra,
  }) as RouterInstance
  cleanups.push(() => router.destroy())

  return { router, onError }
}

function show(router: RouterInstance, app: () => unknown = () => h(RouterView, null)) {
  const el = document.createElement('div')
  const unmount = mount(h(RouterProvider, { router }, h(app as () => null, null)), el)
  cleanups.unshift(unmount)

  return () => el.textContent
}

const slow = (value: unknown, ms = 10) => vi.fn(async () => (await settle(ms), value))

/** Everything that asks for the data of the first page. */
const askers: [string, (router: RouterInstance) => unknown][] = [
  ['the page on screen', (router) => show(router)],
  ['isReady() before anything is mounted', (router) => router.isReady()],
  ['a client that waits before it hydrates', (router) => _beforeHydration(router, false)],
]

describe('the guards come first', () => {
  describe.each(askers)('asked by %s', (_, ask) => {
    it.each(['beforeEnter', 'beforeEach', 'middleware'] as const)('no loader before %s approved, however late, and one run then', async (where) => {
      let approve!: () => void
      const approval = new Promise<void>((done) => (approve = done))
      const step = vi.fn(async () => void (await approval))
      const loader = slow(1, 2)
      const Page = page
      const { router } = create({
        loader,
        // The code of the page is there long before the approval.
        component: lazy(async () => ({ default: Page })),
        ...(where === 'beforeEach' ? {} : { [where]: step }),
      })
      if (where === 'beforeEach') router.beforeEach(step)
      ask(router)
      await settle(30)
      expect(step).toHaveBeenCalledTimes(1)
      expect(loader).not.toHaveBeenCalled()
      approve()
      await settle(30)
      const shows = show(router)
      await settle()
      expect(shows()).toBe('PAGE 1')
      expect(loader).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['refuses', () => false],
      ['throws', boom],
      ['sends elsewhere', () => '/b'],
    ])('no loader when the guard %s', async (_what, answer) => {
      const loader = slow(1)
      const { router } = create({ loader, beforeEnter: async () => (await settle(5), answer()) })
      ask(router)
      show(router)
      await settle(40)
      expect(loader).not.toHaveBeenCalled()
    })
  })

  it('refused until somebody signs in: the loader runs then, once', async () => {
    let user: string | undefined
    const loader = vi.fn(async () => user)
    const { router } = create({ loader, beforeEnter: () => user !== undefined })
    const shows = show(router)
    await settle()
    expect(shows()).toBe('ERROR')
    user = 'ada'
    await resetScope('user', { tabs: false })
    await settle()
    expect(shows()).toBe('PAGE ada')
    expect(loader).toHaveBeenCalledTimes(1)
  })
})

describe('one run, not two', () => {
  it('`await router.replace(url)` before mount()', async () => {
    const loader = slow(1, 5)
    const { router } = create({ loader })
    await router.replace('/a')
    const shows = show(router)
    expect(shows()).toBe('PAGE 1')
    await settle()
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it.each(['before', 'after'])('a navigation there %s mount() that the server refuses asks it once', async (when) => {
    const fetched = vi.fn(async () => Response.json({ error: 'navigation denied' }, { status: 403 }))
    vi.stubGlobal('fetch', fetched)
    const { router } = create({ hasServerLoader: true, serverData: serverData() })
    const mounted = when === 'after' ? show(router) : undefined
    expect(await router.replace('/a')).toBe('cancelled')
    const shows = mounted ?? show(router)
    await settle(30)
    expect(shows()).toBe('')
    expect(fetched).toHaveBeenCalledTimes(1)
  })

  it('every asker at once', async () => {
    const loader = slow(1, 5)
    const { router } = create({ loader })
    for (const [, ask] of askers) ask(router)
    await settle(30)
    expect(loader).toHaveBeenCalledTimes(1)
  })
})

describe('the pendingComponent of the first page', () => {
  const loading = { pendingComponent: text('LOADING') }

  it('`pendingMs`: not for a loader that is faster', async () => {
    const { router } = create({ ...loading, pendingMs: 40, loader: slow(1, 5) })
    const shows = show(router)
    expect(shows()).toBe('')
    await settle(25)
    expect(shows()).toBe('PAGE 1')
    await settle(40)
    expect(shows()).toBe('PAGE 1')
  })

  it('`pendingMinMs`: once it shows, it stays that long', async () => {
    const { router } = create({ ...loading, pendingMs: 10, pendingMinMs: 80, loader: slow(1, 25) })
    const shows = show(router)
    expect(shows()).toBe('')
    await settle(50)
    expect(shows()).toBe('LOADING')
    await settle(80)
    expect(shows()).toBe('PAGE 1')
  })
})

it('a sign-out ends the wait before hydration and isReady(), also when the loader never answers', async () => {
  let runs = 0
  const { router } = create({ loader: async () => (runs++ === 0 ? new Promise(() => {}) : 1) })
  const wait = Promise.all([_beforeHydration(router, false), router.isReady()])
  await settle(2)
  await resetScope('user', { tabs: false })
  // `false`: the markup is of somebody who has left.
  expect((await Promise.race([wait, settle(50)]))?.[0]).toBe(false)
})

describe('a navigation that takes over', () => {
  it.each(askers)('committed, while a loader that does not listen to its signal still runs: nothing waits for it (%s)', async (_, ask) => {
    const { router } = create({ loader: () => new Promise(() => {}) })
    const asked = ask(router)
    await settle(2)
    expect(await router.push('/b')).toBe('committed')
    await asked
    const shows = show(router)
    await settle(2)
    expect(shows()).toBe('B')
    expect(router.pending()).toBe(false)
  })

  it.each([
    ['accepts', true, '/b', 'B', 1],
    ['refuses', false, '/a', 'PAGE rows', 2],
  ])('the data request of the first page fails while the guard of a click runs, which then %s it: nothing of the failure counts', async (_, isAllowed, path, end, asked) => {
    const fetched = vi.fn(async () => {
      if (fetched.mock.calls.length > 1) return Response.json({ data: { 0: 'rows' } })
      await settle(15)
      throw new TypeError('no network')
    })
    vi.stubGlobal('fetch', fetched)
    const { router, onError } = create({ hasServerLoader: true, serverData: serverData() })
    router.beforeEach(async (to) => (to.path === '/b' ? (await settle(40), isAllowed) : true))
    const shows = show(router)
    await settle(5)
    const seen = new Set<string>()
    const click = router.push('/b')
    for (let i = 0; i < 16; i++) {
      await settle(5)
      seen.add(shows())
    }
    expect(await click).toBe(isAllowed ? 'committed' : 'cancelled')
    expect([...seen]).toEqual(['', end])
    expect(router.currentRoute().path).toBe(path)
    expect(onError).not.toHaveBeenCalled()
    expect(fetched).toHaveBeenCalledTimes(asked)
  })

  it('refused while its loader runs: the page shows', async () => {
    const { router } = create({ loader: slow(1, 20) })
    const shows = show(router)
    await settle(2)
    expect(await router.push('/no')).toBe('cancelled')
    await settle(60)
    expect(shows()).toBe('PAGE 1')
    expect(router.pending()).toBe(false)
  })

  it('committed from the tick of createRouter: nothing of the first page runs', async () => {
    const step = vi.fn(() => undefined)
    const loader = slow(1)
    const { router } = create({ loader, middleware: step, beforeEnter: step })
    await router.push('/b')
    await settle()
    expect(step).not.toHaveBeenCalled()
    expect(loader).not.toHaveBeenCalled()
  })

  it('refused in the tick of createRouter: the page shows', async () => {
    const loader = slow(1)
    const { router } = create({ loader })
    const pushed = router.push('/no')
    const shows = show(router)
    expect(await pushed).toBe('cancelled')
    await settle(40)
    expect(shows()).toBe('PAGE 1')
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('failing in its own loader: the page shows', async () => {
    const { router } = create({ loader: slow(1) }, { onError: () => false })
    const shows = show(router)
    await settle(2)
    expect(await router.push('/bad')).toBe('cancelled')
    await settle(40)
    expect(shows()).toBe('PAGE 1')
  })

  it('failing after a shared layout loaded: the first page gets the layout’s data for its own URL', async () => {
    const layout = () => {
      const d = useLoaderData()

      return h('div', null, () => `L ${String(d())} `, h(RouterView, null))
    }
    const { router } = create(
      {
        path: '/',
        component: layout,
        loader: async ({ query }) => query.q ?? 'none',
        children: [
          { path: '/a', component: page, loader: slow(1, 15) },
          { path: '/c', component: page, loader: async () => (await settle(2), boom()) },
        ],
      },
      { onError: () => false },
    )
    const shows = show(router)
    await settle(1)
    expect(await router.push('/c?q=other')).toBe('cancelled')
    await settle(60)
    expect(shows()).toBe('L none PAGE 1')
  })

  it('started by its own loader, and failing every time: the load ends, with the error page', async () => {
    let go!: () => unknown
    const loader = vi.fn(async () => (await settle(0), void go(), boom()))
    const { router, onError } = create({ loader }, { onError: vi.fn(() => false as const) })
    go = () => router.push('/bad')
    const shows = show(router)
    await settle(300)
    expect(shows()).toBe('ERROR')
    const runs = loader.mock.calls.length
    expect(runs).toBeLessThan(15)
    await settle(60)
    expect(loader).toHaveBeenCalledTimes(runs)
    void onError
  })

  it('refused while the data request of the first page runs: the page shows', async () => {
    const fetched = vi.fn(async () => (await settle(8), Response.json({ data: { 0: 1 } })))
    vi.stubGlobal('fetch', fetched)
    const { router } = create({ hasServerLoader: true, serverData: serverData() })
    router.beforeEach(async (to) => (to.path === '/b' ? (await settle(25), false) : true))
    const shows = show(router)
    await settle(2)
    expect(await router.push('/b')).toBe('cancelled')
    await settle(30)
    expect(shows()).toBe('PAGE 1')
    // The first answer came while the navigation ran, so it was not used.
    expect(fetched.mock.calls.length).toBeLessThanOrEqual(2)
  })

  it('refused fifteen times: guards and loaders of the first page run once', async () => {
    const loader = slow(1, 30)
    const guard = vi.fn(() => true)
    const { router } = create({ loader, beforeEnter: guard })
    const shows = show(router)
    for (let i = 0; i < 15; i++) {
      await settle(1)
      await router.push('/no')
    }
    await settle(60)
    expect(shows()).toBe('PAGE 1')
    expect(loader).toHaveBeenCalledTimes(1)
    expect(guard).toHaveBeenCalledTimes(1)
  })

  it('committed: the first page never shows, and its loader is aborted', async () => {
    let signal!: AbortSignal
    const { router, onError } = create({
      loader: async (ctx) => {
        signal = ctx.signal
        await settle(20)
      },
    })
    const shows = show(router)
    await settle(2)
    expect(await router.push('/b')).toBe('committed')
    expect(signal.aborted).toBe(true)
    await settle(40)
    expect(shows()).toBe('B')
    expect(router.currentRoute().path).toBe('/b')
    expect(onError).not.toHaveBeenCalled()
  })

})

it('a blocker is not asked about the first load, but about the next navigation', async () => {
  const blocker = vi.fn(() => true)
  const { router } = create({ loader: slow(1), beforeEnter: () => true })
  const shows = show(router, () => {
    useBlocker(blocker)

    return h(RouterView, null)
  })
  await settle(30)
  expect(shows()).toBe('PAGE 1')
  expect(blocker).not.toHaveBeenCalled()
  expect(await router.push('/b')).toBe('cancelled')
  expect(shows()).toBe('PAGE 1')
})

it('the page is built once, however many navigations follow', async () => {
  for (const boundary of [{}, { pendingComponent: text('LOADING'), pendingMinMs: 0 }]) {
    const built = vi.fn()
    const component = () => {
      built()

      return page()
    }
    const { router } = create({ component, loader: slow(1, 2), ...boundary })
    const shows = show(router)
    await settle()
    for (let i = 0; i < 3; i++) await router.push('/no')
    await router.revalidate()
    await settle()
    expect(shows()).toBe('PAGE 1')
    expect(built).toHaveBeenCalledTimes(1)
  }
})

describe('destroy()', () => {
  it('in the tick of createRouter: nothing of the first page runs, and isReady() resolves', async () => {
    const guard = vi.fn(() => true)
    const loader = slow(1)
    const { router } = create({ beforeEnter: guard, loader })
    router.destroy()
    await router.isReady()
    await settle()
    expect(guard).not.toHaveBeenCalled()
    expect(loader).not.toHaveBeenCalled()
  })

  it('while the first guard runs: no loader starts', async () => {
    const loader = slow(1)
    const { router } = create({ beforeEnter: async () => (await settle(10), true), loader })
    show(router)
    await settle(2)
    router.destroy()
    await settle(30)
    expect(loader).not.toHaveBeenCalled()
  })

  it('while the first load waits for another navigation: it ends', async () => {
    const loader = slow(1)
    const { router } = create({ beforeEnter: async () => (await settle(5), true), loader })
    show(router)
    await settle(2)
    const other = router.push('/no')
    router.destroy()
    expect(await other).toBe('superseded')
    await settle(30)
    expect(loader).not.toHaveBeenCalled()
    expect(router.pending()).toBe(false)
  })
})

describe('a host that loads the first page’s data itself', () => {
  const hosts = { prefetchLoaderData, preloadRoute }

  it.each(['prefetchLoaderData', 'preloadRoute'] as const)('%s before the first load: one run, then the page', async (name) => {
    for (const mountFirst of [true, false]) {
      const loader = slow(1, 5)
      const { router } = create({ loader })
      let shows = mountFirst ? show(router) : undefined
      const work = hosts[name](router, '/a')
      shows ??= show(router)
      await work
      await settle()
      expect(shows()).toBe('PAGE 1')
      // `preloadRoute` runs a loader itself, as a server does; the other one shares the router's run.
      if (name === 'prefetchLoaderData') expect(loader).toHaveBeenCalledTimes(1)
    }
  })

  it.each(['prefetchLoaderData', 'preloadRoute'] as const)('%s fails: it rejects, and the page shows its error', async (name) => {
    const loader = vi.fn(boom)
    const { router } = create({ loader })
    const work = hosts[name](router, '/a')
    const shows = show(router)
    await expect(work).rejects.toThrow('boom')
    await settle()
    expect(shows()).toBe('ERROR')
  })

  it('prefetchLoaderData whose loader redirects: it rejects, and the page follows', async () => {
    const { router } = create({ loader: async () => redirect('/b') })
    const work = prefetchLoaderData(router, '/a')
    const shows = show(router)
    await expect(work).rejects.toThrow()
    await settle()
    expect(shows()).toBe('B')
  })

  it('what the host leaves out is loaded by the page', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ data: { 0: 1 } }))
    const { router } = create({ hasServerLoader: true, serverData: serverData() })
    const work = prefetchLoaderData(router, '/a')
    const shows = show(router)
    await work
    await settle()
    expect(shows()).toBe('PAGE 1')
  })
})

describe('isReady()', () => {
  it('waits for the data, so an app that awaits it before mount starts with its page', async () => {
    const loader = slow(1, 20)
    const { router } = create({ loader, beforeEnter: () => true, pendingComponent: text('LOADING'), pendingMinMs: 0 })
    expect(await router.isReady()).toBeUndefined()
    expect(show(router)()).toBe('PAGE 1')
    await settle()
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['its loader fails', { loader: boom }],
    ['its guard refuses', { loader: boom, beforeEnter: () => false }],
    ['its guard throws', { loader: boom, beforeEnter: boom }],
    ['its loader leaves', { loader: async () => redirect('/b') }],
  ])('resolves when %s', async (_, record) => {
    expect(await create(record).router.isReady()).toBeUndefined()
  })
})

describe('the server’s data is on screen', () => {
  it('a replace of the same URL fails and `onError` returns false: the data stays', async () => {
    const { router } = create({ loader: boom }, { onError: () => false })
    hydrateLoaderData(router, { '/a': 'server' })
    const shows = show(router)
    await settle()
    await router.replace('/a')
    await settle()
    expect(shows()).toBe('PAGE server')
  })
})

describe('the address', () => {
  it('keeps its #hash and its history state', async () => {
    window.history.replaceState({ mine: 1 }, '', '/a?q=1#section')
    const { router } = create({ loader: slow(1, 2) }, { mode: 'history', url: '' })
    const shows = show(router)
    await settle(20)
    expect(shows()).toBe('PAGE 1')
    expect(window.location.href).toMatch(/\/a\?q=1#section$/)
    expect(window.history.state).toMatchObject({ mine: 1 })
  })

  it('Back that is refused during the first load puts the address back', async () => {
    window.history.replaceState(null, '', '/a')
    const { router } = create({ loader: slow(1, 5) }, { mode: 'history', url: '' })
    const shows = show(router)
    await settle(1)
    window.history.replaceState(null, '', '/no')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await settle(50)
    expect(window.location.pathname).toBe('/a')
    expect(shows()).toBe('PAGE 1')
  })
})

it('Back whose navigation throws during the first load puts the address back', async () => {
  window.history.replaceState(null, '', '/a')
  vi.stubGlobal('fetch', async () => Response.json({}, { status: 500 }))
  const { router } = create({ loader: slow(1, 20) }, {
    mode: 'history',
    url: '',
    routes: [
      { path: '/a', component: page, loader: slow(1, 20) },
      { path: '/remote', component: page, hasServerLoader: true, serverData: serverData() },
    ],
  })
  const shows = show(router)
  await settle(1)
  window.history.replaceState(null, '', '/remote')
  window.dispatchEvent(new PopStateEvent('popstate'))
  await settle(60)
  expect(window.location.pathname).toBe('/a')
  expect(shows()).toBe('PAGE 1')
})

describe('a server loader', () => {
  const layout = () => h('div', null, 'LAYOUT ', h(RouterView, null))
  const answer = (status: number, body: unknown) => vi.stubGlobal('fetch', async () => Response.json(body, { status }))

  function open(local?: RouteRecord['loader']) {
    const leaf: RouteRecord = {
      path: '/a',
      component: page,
      hasServerLoader: true,
      serverData: serverData(),
      errorComponent: text('ERROR'),
    }
    const o = create({ path: '/', component: layout, errorComponent: text('OUTER'), ...(local ? { loader: local } : {}), children: [leaf] })

    return { ...o, shows: show(o.router) }
  }

  it.each([
    ['500 of the loader', 'HTTP 500', () => answer(500, { failed: 'loader' })],
    ['502 of a gateway', 'HTTP 502', () => answer(502, { message: 'bad gateway' })],
    ['502 page of a proxy', 'with a page instead of loader data', () => vi.stubGlobal('fetch', async () => new Response('<h1>', { status: 502, headers: { 'content-type': 'text/html' } }))],
    ['no network', 'boom', () => vi.stubGlobal('fetch', boom)],
  ])('fails (%s): its error page, reported once with its cause', async (_, cause, stub) => {
    stub()
    const { shows, onError } = open(slow('L', 2))
    await settle(40)
    expect(shows()).toBe('ERROR')
    expect(onError).toHaveBeenCalledTimes(1)
    expect(String(onError.mock.calls[0]![0])).toContain(cause)
  })

  it.each([
    ['its guard failed', 500, { failed: 'guard' }, 'ERROR', 1],
    ['its guard refused', 403, { error: 'navigation denied' }, 'LAYOUT ', 0],
  ])('%s: never the page; a later navigation there shows it', async (_, status, body, shown, reports) => {
    answer(status, body)
    const { router, shows, onError } = open()
    await settle(30)
    expect(shows()).toBe(shown)
    expect(onError).toHaveBeenCalledTimes(reports)
    answer(200, { data: { 1: 1 } })
    await router.push('/b')
    await router.push('/a')
    await settle()
    expect(shows()).toBe('LAYOUT PAGE 1')
  })
})

const stale = async () => {
  throw new TypeError('Failed to fetch dynamically imported module')
}

/**
 * An app that has no page of a server mounts, and replaces the address by itself, with its fragment.
 * `html`: what the container has in it, a text that says that the app loads or the page of another address. Then the client waits
 * as for a page that it hydrates, and mounts all the same.
 */
describe.each(['', 'Loading…', '<div data-pyreon-router-view><p>another page</p></div>'].flatMap((html) => ['/a', '/a#x'].map((address) => [address, html] as const)))('the first load, at %s, in a container with "%s"', (address, html) => {
  /** A new document. */
  async function load(record: Partial<RouteRecord>, { isReady = false, ...extra }: Partial<RouterOptions> & { isReady?: boolean } = {}) {
    for (const c of cleanups.splice(0)) c()
    window.history.replaceState(null, '', address)
    const made = create(record, { mode: 'history', ...extra })
    if (html) {
      const container = document.body.appendChild(document.createElement('div'))
      container.innerHTML = html
      const isOver = await Promise.race([_beforeHydration(made.router, true).then(() => true), settle(50)])
      container.remove()
      // The page of the server stays, and nothing is mounted.
      if (!isOver) return { ...made, shows: () => html, result: 'held' }
    }
    const shows = show(made.router)
    if (isReady) await made.router.isReady()
    const result = await made.router.replace(address, { scroll: false })
    await settle()

    return { ...made, shows, result }
  }

  it('succeeds: the page, loaded once, and its whole address', async () => {
    const loader = slow(1)
    const { result, shows } = await load({ loader })
    expect([result, shows(), window.location.pathname + window.location.hash]).toEqual(['committed', 'PAGE 1', address])
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('its loader fails: the error page also when `onError` says false, because there is no page to stay on', async () => {
    const loader = vi.fn(boom)
    const onError = vi.fn(() => false as const)
    const { result, shows } = await load({ loader }, { onError })
    expect([result, shows()]).toEqual(['committed', 'ERROR'])
    expect([loader.mock.calls.length, onError.mock.calls.length]).toEqual([1, 1])
  })

  it('its guard refuses: the error state, or the page of the server; nothing of the refused page, no loader', async () => {
    const loader = slow(1)
    const beforeEnter = vi.fn(async () => false as const)
    const { result, shows, onError } = await load({ loader, beforeEnter })
    const isHeld = html.startsWith('<')
    expect([result, shows()]).toEqual(isHeld ? ['held', html] : ['cancelled', 'ERROR'])
    // The navigation asks again after a wait that has ended with the first no.
    expect([beforeEnter.mock.calls.length, loader.mock.calls.length, onError.mock.calls.length]).toEqual([html && !isHeld ? 2 : 1, 0, 0])
  })

  it('its guard has thrown before the address is replaced: it is asked again, and the page shows once it approves', async () => {
    let isDown = true
    const beforeEnter = vi.fn(async () => (isDown ? boom() : true))
    const { result, router, shows, onError } = await load({ beforeEnter }, { isReady: true })
    expect([result, shows()]).toEqual(['cancelled', 'ERROR'])
    expect([beforeEnter.mock.calls.length, onError.mock.calls.length]).toEqual([2, 2])
    isDown = false
    expect(await router.push(address)).toBe('committed')
    await settle()
    expect(shows()).toBe('PAGE undefined')
  })

  it('its code is gone after a deploy: one reload, and the document that comes then shows the error', async () => {
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    const first = await load({ beforeEnter: stale })
    expect([reload.mock.calls.length, first.onError.mock.calls.length]).toEqual([1, 0])
    const second = await load({ beforeEnter: stale })
    // Whoever waited and mounts with the failure on the screen makes another attempt with the navigation, and hears of that one, too.
    expect([reload.mock.calls.length, second.onError.mock.calls.length, second.shows()]).toEqual([1, html ? 2 : 1, 'ERROR'])
  })
})

it.each(['/a', '/a#x'])('the link of the page that is shown is no first load, also as the first navigation: %s', async (address) => {
  const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
  window.history.replaceState(null, '', '/a')
  let isGone = false
  const { router, onError } = create({ gcTime: 0, loader: async () => (isGone ? stale() : 1) }, { mode: 'history' })
  const shows = show(router)
  await router.isReady()
  await settle()
  expect(shows()).toBe('PAGE 1')
  // Its code is gone after a deploy: the document is loaded, as for every later navigation, and nothing is reported.
  isGone = true
  await router.push(address)
  expect(reload).toHaveBeenCalledTimes(1)
  expect(window.location.pathname + window.location.hash).toBe(address)
  expect(onError).not.toHaveBeenCalled()
  expect(shows()).toBe('PAGE 1')
})

it.each([
  ['/a', '/a', ''],
  ['/a#x', '/a#x', ''],
  ['/a/', '/a', ''],
  ['/a/', '/a', '', 'ignore' as const],
  ['/a?q=1', '/a/?q=1', ''],
  ['/app/a/', '/a', '/app'],
  ['/app', '/', '/app'],
  ['/app/', '/', '/app'],
])('the page of %s replaces its own address, written as %s (base "%s"), on every start, and its code is gone: one reload in a minute, then a report', async (at, address, base, trailingSlash: RouterOptions['trailingSlash'] = 'strip') => {
  const reload = vi.fn()
  vi.spyOn(window.location, 'reload').mockImplementation(reload)
  vi.spyOn(window.location, 'replace').mockImplementation(reload)
  /** A new document, whose page is shown before its address is replaced. */
  const start = async () => {
    for (const c of cleanups.splice(0)) c()
    window.history.replaceState(null, '', at)
    let runs = 0
    const routes = [{ path: address.split(/\/?[?#]/)[0] || '/', component: page, gcTime: 0, loader: async () => (runs++ === 0 ? 1 : stale()) }]
    const { router, onError } = create({}, { mode: 'history', url: '', base, trailingSlash, routes })
    const shows = show(router)
    await router.isReady()
    await settle()
    expect(shows()).toBe('PAGE 1')
    const result = await router.replace(address)
    expect(shows()).toBe('PAGE 1')

    return [result, reload.mock.calls.length, onError.mock.calls.length]
  }
  expect(await start()).toEqual(['committed', 1, 0])
  expect(await start()).toEqual(['cancelled', 1, 1])
  const now = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => now + 61_000)
  expect(await start()).toEqual(['committed', 2, 0])
})
