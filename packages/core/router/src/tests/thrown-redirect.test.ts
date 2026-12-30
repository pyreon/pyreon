/**
 * A step that throws `redirect()` has answered as if it had returned the path: the same navigation, the same page, the
 * same history, the same steps asked. Every case runs twice, once with each spelling, and both have to say the same.
 * What a server does with one: `navigation-order-ssr.test.ts`, `initial-navigation-guards-ssr.test.ts`.
 */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, redirect, RouterProvider, RouterView } from '../index'
import type { RouteRecord, RouterInstance, RouterOptions } from '../types'

const settle = (ms = 15) => new Promise<void>((r) => setTimeout(r, ms))
const cleanups: (() => void)[] = []

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0).toReversed()) cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

type Say = (to: string) => string

const SPELLINGS: [string, Say][] = [
  ['returned', (to) => to],
  ['thrown', (to) => redirect(to)],
]

/** An app whose `/orders` sends the visitor on in one of its steps; `options` says which. */
function open(at: string, record: Partial<RouteRecord>, { routes = [], ...options }: Partial<RouterOptions> = {}) {
  window.history.replaceState(null, '', at)
  const asked: string[] = []
  const onError = vi.fn()
  const router = createRouter({
    mode: 'history',
    routes: [
      { path: '/', component: () => 'HOME' },
      { path: '/orders', component: () => 'ORDERS', ...record },
      { path: '/login', component: () => 'LOGIN' },
      { path: '/private', component: () => 'PRIVATE', beforeEnter: () => false },
      ...routes,
    ],
    onError,
    ...options,
  }) as unknown as RouterInstance
  router.beforeEach((to) => void asked.push(to.path))
  const el = document.createElement('div')
  cleanups.push(() => router.destroy(), mount(h(RouterProvider, { router }, h(RouterView, null)), el))
  const entries = window.history.length

  return {
    router,
    /** Everything that can differ. */
    stands: () => ({
      shows: el.textContent,
      at: window.location.pathname + window.location.search + window.location.hash,
      entries: window.history.length - entries,
      asked,
      errors: onError.mock.calls.map(([error]) => (error as Error).message.split(':')[0]),
      failure: router._initialError.peek()?.isRefused,
    }),
  }
}

/** Runs `path` with both spellings; answers how both ended. */
async function both<T>(run: (say: Say) => Promise<T>): Promise<T> {
  const ends: T[] = []
  for (const [, say] of SPELLINGS) {
    ends.push(await run(say))
    for (const cleanup of cleanups.splice(0).toReversed()) cleanup()
  }
  expect(ends[1]).toEqual(ends[0])

  return ends[1]!
}

type Step = [string, (answer: () => string | true) => [Partial<RouteRecord>, Partial<RouterOptions>?]]

const STEPS: Step[] = [
  ['beforeEnter', (answer) => [{ beforeEnter: answer }]],
  ['an async beforeEnter', (answer) => [{ beforeEnter: async () => (await settle(2), answer()) }]],
  [
    'middleware',
    (answer) => {
      const middleware = () => {
        const said = answer()
        if (said !== true) return said
      }

      return [{ middleware }]
    },
  ],
  ['a global guard', (answer) => [{}, { beforeEach: [(to) => to.path !== '/orders' || answer()] }]],
]

describe.each(STEPS)('%s', (_name, step) => {
  it.each(['push', 'replace'] as const)('on %s', async (how) => {
    const end = await both(async (say) => {
      const page = open('/', ...step(() => say('/login?next=/orders#form')))
      await settle()
      const result = await page.router[how]('/orders')
      await settle()

      return { result, ...page.stands() }
    })
    expect(end).toMatchObject({ result: 'committed', shows: 'LOGIN', at: '/login?next=/orders#form', entries: how === 'push' ? 1 : 0, errors: [] })
  })

  it('on Back', async () => {
    let isOpen = true
    const end = await both(async (say) => {
      isOpen = true
      const page = open('/orders', ...step(() => (isOpen ? true : say('/login'))))
      await settle()
      await page.router.push('/')
      isOpen = false
      page.router.back()
      await vi.waitFor(() => expect(page.stands().shows).toBe('LOGIN'))

      return page.stands()
    })
    expect(end).toMatchObject({ at: '/login', errors: [] })
  })

  it.each([
    ['the first page', (_: RouterInstance) => {}],
    ['the first page and its replay (a client-only app of zero)', (router: RouterInstance) => void router.replace('/orders')],
  ])('on %s: the entry is replaced', async (_what, start) => {
    const end = await both(async (say) => {
      const page = open('/orders', ...step(() => say('/login')))
      start(page.router)
      await settle()

      return page.stands()
    })
    expect(end).toMatchObject({ shows: 'LOGIN', at: '/login', entries: 0, errors: [], failure: undefined })
  })

  it('to a page that is refused: a click stays, the first page shows the error state', async () => {
    const click = await both(async (say) => {
      const page = open('/', ...step(() => say('/private')))
      await settle()

      return { result: await page.router.push('/orders'), ...page.stands() }
    })
    expect(click).toMatchObject({ result: 'cancelled', shows: 'HOME', at: '/' })
    const first = await both(async (say) => {
      const page = open('/orders', ...step(() => say('/private')))
      await settle()

      return page.stands()
    })
    expect(first).toMatchObject({ failure: true, errors: [] })
  })

  it('to another site', async () => {
    const assigned = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    await both(async (say) => {
      const page = open('/', ...step(() => say('https://login.example.com/')))
      await settle()

      return { result: await page.router.push('/orders'), ...page.stands() }
    })
    expect(assigned.mock.calls).toEqual([['https://login.example.com/'], ['https://login.example.com/']])
  })

  it('to a script: the start page', async () => {
    const end = await both(async (say) => {
      const page = open('/login', ...step(() => say('javascript:alert(1)')))
      await settle()
      await page.router.push('/orders')

      return page.stands()
    })
    expect(end).toMatchObject({ shows: 'HOME', at: '/' })
  })
})

describe("the route's own `redirect`", () => {
  it.each(['push', 'replace'] as const)('on %s', async (how) => {
    const end = await both(async (say) => {
      const page = open('/', { redirect: () => say('/login?next=/orders#form') })
      await settle()

      return { result: await page.router[how]('/orders'), ...page.stands() }
    })
    expect(end).toMatchObject({ result: 'committed', shows: 'LOGIN', at: '/login?next=/orders#form', entries: how === 'push' ? 1 : 0, errors: [] })
  })

  it('on the first page', async () => {
    const end = await both(async (say) => {
      const page = open('/orders', { redirect: () => say('/login') })
      await settle()

      return page.stands()
    })
    expect(end).toMatchObject({ shows: 'LOGIN', at: '/login', entries: 0, errors: [], failure: undefined })
  })

  it('to another site: as `redirect()` does everywhere', async () => {
    const assigned = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    const page = open('/', { redirect: () => redirect('https://login.example.com/') })
    await settle()
    await page.router.push('/orders')
    expect(assigned.mock.calls).toEqual([['https://login.example.com/']])
  })

  it('that throws anything else fails the navigation, as before', async () => {
    const failure = new Error('no such tenant')
    const page = open('/', {
      redirect: () => {
        throw failure
      },
    })
    await settle()
    await expect(page.router.push('/orders')).rejects.toBe(failure)
    expect(page.stands()).toMatchObject({ shows: 'HOME', at: '/' })
  })
})

it('beforeLeave', async () => {
  const end = await both(async (say) => {
    let asked = 0
    const page = open('/orders', { beforeLeave: () => (asked++ > 0 ? true : say('/login')) })
    await settle()

    return { result: await page.router.push('/'), ...page.stands() }
  })
  expect(end).toMatchObject({ result: 'committed', shows: 'LOGIN', at: '/login' })
})

describe('pages that send the visitor to each other', () => {
  it.each(['/', '/orders'])('stop after ten redirects (from %s)', async (at) => {
    const end = await both(async (say) => {
      let asked = 0
      const page = open(at, { beforeEnter: () => (asked++, say('/b')) }, { routes: [{ path: '/b', component: () => 'B', beforeEnter: () => (asked++, say('/orders')) }] })
      if (at === '/') await settle()
      const result = at === '/' ? await page.router.push('/orders') : undefined
      await settle(40)

      return { result, count: asked, ...page.stands() }
    })
    expect(end.count).toBeLessThanOrEqual(12)
    expect(end.errors).toEqual([expect.stringContaining('[Pyreon Router] Navigation to')])
    expect(end.at).toBe(at)
  })
})

it('a guard that resets first (`await resetScope()`): where it says to go counts', async () => {
  const end = await both(async (say) => {
    const page = open('/', {
      beforeEnter: async () => {
        await resetScope('user', { tabs: false })

        return say('/login')
      },
    })
    await settle()
    void page.router.push('/orders')
    await vi.waitFor(() => expect(page.stands().shows).toBe('LOGIN'))
    await settle()

    return page.stands()
  })
  expect(end).toMatchObject({ at: '/login', errors: [] })
})

it('a newer navigation wins over a late redirect', async () => {
  const end = await both(async (say) => {
    const page = open('/', { beforeEnter: async () => (await settle(10), say('/login')) })
    await settle()
    const first = page.router.push('/orders')
    await settle(2)
    const second = page.router.push('/private?x=1')
    await second
    const late = page.router.push('/?again=1')
    await late

    return { results: await Promise.all([first, second, late]), ...page.stands() }
  })
  expect(end).toMatchObject({ results: ['superseded', 'cancelled', 'committed'], at: '/?again=1' })
})
