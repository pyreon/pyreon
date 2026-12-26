/**
 * A `revalidate()` that fails keeps the data on the page (#5429), for local and
 * server loaders alike. The other loaders' answers are used, the failure is
 * reported, and the call rejects with it. `redirect()` and `notFound()` are not
 * failures, and a refresh nobody waits for any more does nothing.
 */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, notFound, redirect, RouterProvider, RouterView, useLoaderData } from '../index'
import { prefetchLoaderData } from '../loader'
import { setActiveRouter } from '../router'
import { serverData } from '../server-data'
import type { RouteRecord, RouterInstance, RouterOptions } from '../types'

const settle = (ms = 10) => new Promise<void>((r) => setTimeout(r, ms))
const boom = new Error('boom')

const fail = () => {
  throw boom
}

const unhandled = vi.fn()
/** Node's process; the package's own types only know `process.env`. */
const proc = process as unknown as Record<'on' | 'off', (event: string, fn: () => void) => void>
const cleanups: (() => void)[] = []

beforeEach(() => {
  proc.on('unhandledRejection', unhandled)
})

afterEach(async () => {
  await settle()
  proc.off('unhandledRejection', unhandled)
  for (const c of cleanups.splice(0)) c()
  setActiveRouter(null)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  const [rejection] = unhandled.mock.calls
  if (rejection) throw new Error('unhandled rejection', { cause: rejection[0] })
})

/** `/a` as a layout and a page; every loader answers its first value once, then what `next` says. */
async function open(
  next: { layout?: () => unknown; page?: () => unknown },
  extra: { layout?: Partial<RouteRecord>; page?: Partial<RouteRecord>; router?: Partial<RouterOptions> } = {},
) {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const answer = (first: string, later?: () => unknown) => {
    let runs = 0
    return async () => (runs++ === 0 || !later ? first : later())
  }
  const show = (name: string) => () => {
    const data = useLoaderData()

    return h('div', null, () => `${name}:${String(data())} `, h(RouterView, null))
  }
  const page: RouteRecord = {
    path: '/a',
    component: show('page'),
    loader: answer('one', next.page),
    errorComponent: () => h('p', null, 'ERROR PAGE'),
    ...extra.page,
  }
  const layout: RouteRecord = {
    path: '/a',
    component: show('layout'),
    loader: answer('L1', next.layout),
    notFoundComponent: () => h('p', null, 'NOT FOUND'),
    children: [page],
    ...extra.layout,
  }
  const onError = vi.fn()
  const text = (t: string) => () => h('p', null, t)
  const router = createRouter({
    url: '/',
    onError,
    routes: [{ path: '/', component: text('HOME') }, { path: '/login', component: text('LOGIN') }, layout],
    ...extra.router,
  }) as RouterInstance
  const el = document.createElement('div')
  const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), el)
  cleanups.push(() => {
    unmount()
    router.destroy()
  })
  await router.push('/a')
  await settle()

  return { router, onError, text: () => el.textContent?.trim() }
}

describe('revalidate()', () => {
  it('the data stays, the call rejects with the loader’s error, onError hears of it once', async () => {
    const { router, onError, text } = await open({ page: fail })
    await expect(router.revalidate()).rejects.toBe(boom)
    await settle()
    expect(text()).toBe('layout:L1 page:one')
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0]![0]).toBe(boom)
  })

  it.each([
    ['the page fails', { page: fail, layout: () => 'L2' }, 'layout:L2 page:one'],
    ['the layout fails', { layout: fail, page: () => 'two' }, 'layout:L1 page:two'],
  ])('%s: the other loader’s answer is used', async (_, next, expected) => {
    const { router, text } = await open(next)
    await expect(router.revalidate()).rejects.toBe(boom)
    await settle()
    expect(text()).toBe(expected)
  })

  it('two failures: both are reported', async () => {
    const other = new Error('other')
    const { router, onError } = await open({
      layout: fail,
      page: () => {
        throw other
      },
    })
    await expect(router.revalidate()).rejects.toBe(boom)
    expect(onError.mock.calls.map((c) => c[0])).toEqual([boom, other])
  })

  it('an onError that returns false changes nothing: there is no navigation to cancel', async () => {
    const { router, text } = await open({ page: fail, layout: () => 'L2' }, { router: { onError: () => false } })
    await expect(router.revalidate()).rejects.toBe(boom)
    await settle()
    expect(text()).toBe('layout:L2 page:one')
  })

  it('a later refresh that works shows its data', async () => {
    let down = true
    const { router, text } = await open({ page: () => (down ? fail() : 'back') })
    await expect(router.revalidate()).rejects.toBe(boom)
    down = false
    await router.revalidate()
    await settle()
    expect(text()).toBe('layout:L1 page:back')
  })

  it('redirect() leaves and notFound() shows the not-found page: neither is a failure', async () => {
    const a = await open({ page: () => redirect('/login') })
    await a.router.revalidate()
    await settle()
    expect(a.text()).toBe('LOGIN')
    expect(a.onError).not.toHaveBeenCalled()

    const b = await open({ page: () => notFound() })
    await b.router.revalidate()
    await settle()
    expect(b.text()).toContain('NOT FOUND')
    expect(b.onError).not.toHaveBeenCalled()
  })

  it('a redirect wins over another loader’s failure, which is still reported', async () => {
    const { router, onError, text } = await open({ layout: fail, page: () => redirect('/login') })
    await router.revalidate()
    await settle()
    expect(text()).toBe('LOGIN')
    expect(onError.mock.calls.map((c) => c[0])).toEqual([boom])
  })

  it('a navigation in between: the refresh settles quietly and writes nothing', async () => {
    const { router, onError, text } = await open({
      page: async () => {
        await settle(20)
        fail()
      },
    })
    const refresh = router.revalidate()
    await settle(2)
    await router.push('/')
    await expect(refresh).resolves.toBeUndefined()
    expect(text()).toBe('HOME')
    expect(onError).not.toHaveBeenCalled()
  })
})

describe('a refresh that is overtaken settles quietly', () => {
  const act = {
    'a navigation': (router: RouterInstance) => router.push('/'),
    'a sign-out': () => resetScope('user', { tabs: false }),
    'destroy()': async (router: RouterInstance) => router.destroy(),
  }

  it.each(['a navigation', 'a sign-out', 'destroy()'] as const)('by %s', async (what) => {
    let runs = 0
    const { router, onError } = await open({
      page: async () => {
        if (runs++ > 0) return 'again'
        await settle(20)

        return fail()
      },
    })
    const refresh = router.revalidate()
    await settle(2)
    await act[what](router)
    await expect(refresh).resolves.toBeUndefined()
    await settle()
    expect(onError).not.toHaveBeenCalled()
  })
})

describe('a page that loads its missing data itself', () => {
  it('a redirect that a guard refuses: one run, no loop', async () => {
    const loader = vi.fn(async () => redirect('/login'))
    const router = createRouter({
      url: '/a',
      routes: [
        { path: '/a', component: () => h('p', null, 'PAGE'), loader },
        { path: '/login', component: () => null, beforeEnter: () => false },
      ],
    }) as RouterInstance
    const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), document.createElement('div'))
    cleanups.push(unmount, () => router.destroy())
    await settle(40)
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('a server loader without a client: reported once, no loop', async () => {
    const onError = vi.fn()
    const router = createRouter({ url: '/a', onError, routes: [{ path: '/a', component: () => null, hasServerLoader: true }] }) as RouterInstance
    const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), document.createElement('div'))
    cleanups.push(unmount, () => router.destroy())
    await settle(40)
    expect(onError).toHaveBeenCalledTimes(1)
    expect(String(onError.mock.calls[0]![0])).toContain('serverData')
  })
})

describe('revalidate() with a server loader', () => {
  const server = { hasServerLoader: true, serverData: serverData() } as const
  /** The first request answers, the later ones do what `later` says. */
  function endpoint(later: () => Promise<Response>) {
    let requests = 0
    vi.stubGlobal('fetch', async () => (requests++ === 0 ? Response.json({ data: { 1: 'one' } }) : later()))
  }

  it('it fails: its data stays, the local loader’s answer is used, the call rejects', async () => {
    endpoint(async () => Response.json({ failed: 'loader' }, { status: 500 }))
    const { router, onError, text } = await open({ layout: () => 'L2' }, { page: { ...server, loader: undefined as never } })
    await expect(router.revalidate()).rejects.toThrow('500')
    await settle()
    expect(text()).toBe('layout:L2 page:one')
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('the network fails after a navigation took over: quiet', async () => {
    endpoint(async () => {
      await settle(20)
      throw new TypeError('network')
    })
    const { router, onError, text } = await open({}, { page: { ...server, loader: undefined as never } })
    const refresh = router.revalidate()
    await settle(2)
    await router.push('/')
    await expect(refresh).resolves.toBeUndefined()
    expect(text()).toBe('HOME')
    expect(onError).not.toHaveBeenCalled()
  })

  it('it failed already when a navigation took over: quiet', async () => {
    endpoint(async () => Response.json({ failed: 'loader' }, { status: 500 }))
    const { router, onError, text } = await open(
      { layout: async () => (await settle(20), 'L2') },
      { page: { ...server, loader: undefined as never } },
    )
    const refresh = router.revalidate()
    await settle(8)
    await router.push('/')
    await expect(refresh).resolves.toBeUndefined()
    expect(text()).toBe('HOME')
    expect(onError).not.toHaveBeenCalled()
  })
})

describe('data that is never kept', () => {
  const text = (t: string) => () => h('p', null, t)

  const page = () => {
    const data = useLoaderData()

    return h('p', null, () => `PAGE ${String(data())}`)
  }

  async function me(record: Partial<RouteRecord>, extra: Partial<RouterOptions> = {}) {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const router = createRouter({
      url: '/',
      routes: [{ path: '/', component: text('HOME') }, { path: '/me', component: page, errorComponent: text('ERROR'), ...record }],
      onError: () => {},
      ...extra,
    }) as RouterInstance
    const el = document.createElement('div')
    const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), el)
    cleanups.push(() => {
      unmount()
      router.destroy()
    })

    return { router, shows: () => el.textContent }
  }

  const acts: [string, (router: RouterInstance) => Promise<unknown>][] = [
    ['a query change', (router) => router.push('/me?tab=2')],
    ['a navigation to the same URL', (router) => router.replace('/me')],
  ]

  describe.each(acts)('dropped by invalidateLoader(), then %s fails', (_, act) => {
    it('a local loader', async () => {
      let user: string | null = 'alice'

      const loader = async () => {
        if (user === null) throw boom
        return user
      }

      const { router, shows } = await me({ loader })
      await router.push('/me')
      expect(shows()).toBe('PAGE alice')
      user = null
      router.invalidateLoader()
      expect(shows()).toBe('PAGE alice')
      await act(router).catch(() => {})
      await settle()
      expect(shows()).toBe('ERROR')

      user = 'bob'
      await router.revalidate()
      await settle()
      expect(shows()).toBe('PAGE bob')
      // Bob's own data is not the dropped one: a failure keeps it.
      user = null
      await router.revalidate().catch(() => {})
      expect(shows()).toBe('PAGE bob')
    })
  })

  it.each([
    ['403', () => Response.json({}, { status: 403 })],
    ['a page instead of data', () => new Response('<h1>', { headers: { 'content-type': 'text/html' } })],
  ])('revalidate() refused with %s: reported once, with the error', async (_, answer) => {
    vi.stubGlobal('fetch', async () => Response.json({ data: { 0: 'alice' } }))
    const messages: string[] = []
    const { router, shows } = await me(
      { hasServerLoader: true, serverData: serverData() },
      { mode: 'memory', onError: (e) => void messages.push((e as Error).message) },
    )
    await router.push('/me')
    vi.stubGlobal('fetch', async () => answer())
    await router.revalidate()
    await settle()
    expect(shows()).toBe('ERROR')
    expect(messages).toEqual([expect.stringContaining('the data on screen is no longer shown')])
  })

  it('a refresh after invalidateLoader() keeps the page as every other one does', async () => {
    let ok = true

    const loader = async () => {
      if (!ok) throw boom
      return 1
    }

    const { router, shows } = await me({ loader })
    await router.push('/me')
    ok = false
    router.invalidateLoader()
    await expect(router.revalidate()).rejects.toBe(boom)
    expect(shows()).toBe('PAGE 1')
  })

  it('of another route param, with a `loaderKey` that leaves the param out', async () => {
    const { router, shows } = await me({
      path: '/u/:id',
      loaderKey: () => 'u',
      gcTime: 0,
      loader: async ({ params }) => {
        if (params.id === '2') throw boom
        return params.id
      },
    })
    await router.push('/u/1')
    expect(shows()).toBe('PAGE 1')
    await router.push('/u/2')
    await settle()
    expect(shows()).not.toContain('PAGE 1')
  })

  it('of a page that was only prefetched: opening it fails, so it shows the failure', async () => {
    let ok = true

    const loader = async () => {
      if (!ok) throw boom
      return 1
    }

    const { router, shows } = await me({ loader, gcTime: 0, prefetchLoader: true })
    await settle()
    await prefetchLoaderData(router, '/me')
    ok = false
    await router.push('/me')
    await settle()
    expect(shows()).toBe('ERROR')
  })
})

it('a stale chunk during a refresh: the page stays, the call rejects, no document load', async () => {
  const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
  const replace = vi.spyOn(window.location, 'replace').mockImplementation(() => {})
  const stale = new TypeError('Failed to fetch dynamically imported module: https://x/a.js')
  const o = await open({
    page: () => {
      throw stale
    },
  })
  await expect(o.router.revalidate()).rejects.toBe(stale)
  expect(o.text()).toContain('page:one')
  expect(assign).not.toHaveBeenCalled()
  expect(replace).not.toHaveBeenCalled()
})
