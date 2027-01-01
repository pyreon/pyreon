/**
 * What a route shows for each state of its loader (`viewOf`): not answered
 * yet, loaded, failed; with an `errorComponent`, a `pendingComponent`, both,
 * or neither.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRouter, notFound, preloadRoute, redirect, RouterProvider, RouterView, useLoaderData } from '../index'
import { hydrateLoaderData, serializeLoaderData } from '../loader'
import { setActiveRouter } from '../router'
import { serverData } from '../server-data'
import type { RouteRecord, RouterInstance, RouterOptions } from '../types'

const settle = (ms = 15) => new Promise<void>((r) => setTimeout(r, ms))
const text = (t: string) => () => h('p', null, t)

const boundaries = {
  error: { errorComponent: text('ERROR') },
  pending: { pendingComponent: text('LOADING'), pendingMs: 0, pendingMinMs: 0 },
  both: { errorComponent: text('ERROR'), pendingComponent: text('LOADING'), pendingMs: 0, pendingMinMs: 0 },
  neither: {},
} satisfies Record<string, Partial<RouteRecord>>

type Shown = Record<keyof typeof boundaries, string>
const all = (t: string): Shown => ({ error: t, pending: t, both: t, neither: t })
const FAILED: Shown = { error: 'ERROR', pending: 'PAGE undefined', both: 'ERROR', neither: 'PAGE undefined' }
const WAITING: Shown = { error: '', pending: 'LOADING', both: 'LOADING', neither: '' }

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
  setActiveRouter(null)
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

function open(record: Partial<RouteRecord>, url = '/', extra: Partial<RouterOptions> = {}, data?: unknown) {
  const page: RouteRecord = {
    path: '/a',
    component: () => {
      const d = useLoaderData()
      return h('p', null, () => `PAGE ${String(d())}`)
    },
    ...record,
  }
  const onError = vi.fn()
  const router = createRouter({
    routes: [...(page.path === '/' ? [] : [{ path: '/', component: text('HOME') }]), { path: '/login', component: text('LOGIN') }, page],
    url,
    onError,
    ...extra,
  }) as RouterInstance
  if (data) hydrateLoaderData(router, data)
  const el = document.createElement('div')
  document.body.appendChild(el)
  const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), el)
  cleanups.push(() => {
    unmount()
    router.destroy()
  })

  return { router, page, onError, shows: () => el.textContent }
}

/** Runs `act` once per boundary and collects what the route shows. */
async function table(act: (boundary: Partial<RouteRecord>) => Promise<string | null>): Promise<Shown> {
  const shown: Partial<Shown> = {}
  for (const [name, boundary] of Object.entries(boundaries)) shown[name as keyof Shown] = (await act(boundary)) ?? ''

  return shown as Shown
}

const boom = async () => {
  throw new Error('boom')
}

describe('failed', () => {
  it('on a click', async () => {
    const shown = await table(async (b) => {
      const o = open({ loader: boom, ...b })
      await o.router.push('/a')
      await settle()

      return o.shows()
    })
    expect(shown).toEqual(FAILED)
  })

  it('then a refresh works: the page', async () => {
    const shown = await table(async (b) => {
      let ok = false
      const o = open({ loader: async () => (ok ? 1 : boom()), ...b })
      await o.router.push('/a')
      ok = true
      await o.router.revalidate()
      await settle()

      return o.shows()
    })
    expect(shown).toEqual(all('PAGE 1'))
  })

  it('one record through params: loaded, failed, loaded with nothing, loaded', async () => {
    const loader: RouteRecord['loader'] = async ({ params }) => (params.id === '2' ? boom() : params.id === '3' ? undefined : params.id)
    const shown = await table(async (b) => {
      const o = open({ path: '/i/:id', loader, ...b })
      const seen: (string | null)[] = []
      for (const p of ['/i/1', '/i/2', '/i/3', '/i/1']) {
        await o.router.push(p)
        await settle()
        seen.push(o.shows())
      }

      return seen.join(', ')
    })
    expect(shown).toEqual(
      Object.fromEntries(Object.entries(FAILED).map(([k, f]) => [k, `PAGE 1, ${f}, PAGE undefined, PAGE 1`])),
    )
  })

  it('a navigation that only changes the query fails: the failed state, never the data of the other query', async () => {
    const shown = await table(async (b) => {
      const o = open({ loader: async ({ query }) => (query.q === '2' ? boom() : query.q), ...b })
      const seen: (string | null)[] = []
      for (const p of ['/a?q=1', '/a?q=2', '/a?q=3']) {
        await o.router.push(p)
        await settle()
        seen.push(o.shows())
      }

      return seen.join(', ')
    })
    expect(shown).toEqual(Object.fromEntries(Object.entries(FAILED).map(([k, f]) => [k, `PAGE 1, ${f}, PAGE 3`])))
  })
})

describe('never ran: the page loads it', () => {
  for (const [name, data] of [
    ['opened at its URL', undefined],
    ['the server’s data has no entry for it', { '/other': 1 }],
  ] as const) {
    it(`${name}: waits, then shows the page, after one run`, async () => {
      const loader = vi.fn(async () => {
        await settle(5)
        return 1
      })
      const first = await table(async (b) => open({ loader, ...b }, '/a', {}, data).shows())
      expect(first).toEqual(WAITING)
      await settle(30)
      loader.mockClear()
      const later = await table(async (b) => {
        const o = open({ loader, ...b }, '/a', {}, data)
        await settle(1)
        await settle(40)

        return o.shows()
      })
      expect(later).toEqual(all('PAGE 1'))
      expect(loader).toHaveBeenCalledTimes(4)
    })
  }

  it('it fails: the failed state, one run, one report; also when onError returns false', async () => {
    for (const answer of [undefined, false] as const) {
      const loader = vi.fn(boom)
      const onError = vi.fn(() => answer)
      const shown = await table(async (b) => {
        const o = open({ loader, ...b }, '/a', { onError })
        await settle(30)
        return o.shows()
      })
      expect(shown).toEqual(FAILED)
      expect(loader).toHaveBeenCalledTimes(4)
      expect(onError).toHaveBeenCalledTimes(4)
    }
  })

  it('redirect() leaves, notFound() shows the not-found page', async () => {
    const a = open({ loader: async () => redirect('/login') }, '/a')
    await settle(30)
    expect(a.shows()).toBe('LOGIN')
    const b = open({ loader: async () => notFound(), notFoundComponent: text('NOT FOUND') }, '/a')
    await settle(30)
    expect(b.shows()).toBe('NOT FOUND')
  })

  it.each([
    ['the page', async () => 1, async () => notFound()],
    ['its layout', async () => notFound(), async () => 1],
  ])('not when the server answered: notFound() of %s', async (_, layoutLoader, pageLoader) => {
    const loader = vi.fn(async () => 1)
    const chain = (outer: RouteRecord['loader'], inner: RouteRecord['loader']): Partial<RouteRecord> => ({
      path: '/',
      component: () => h('div', null, 'LAYOUT ', h(RouterView, null)),
      loader: outer!,
      notFoundComponent: text('NOT FOUND'),
      children: [{ path: '/a', component: text('PAGE'), loader: inner! }],
    })
    const routes = [chain(layoutLoader, pageLoader) as RouteRecord]
    const server = createRouter({ routes, url: '/a' }) as RouterInstance
    await preloadRoute(server, '/a')
    const blob = JSON.parse(JSON.stringify(serializeLoaderData(server)))
    const shown = await table(async (b) => {
      const o = open({ ...chain(loader, loader), ...b }, '/a', {}, blob)
      await settle(30)
      return o.shows()
    })
    expect(shown).toEqual(all('LAYOUT NOT FOUND'))
    expect(loader).not.toHaveBeenCalled()
  })

  it('not before the guards approved it, and never when they refuse', async () => {
    const loader = vi.fn(async () => 1)
    let allow!: (ok: boolean) => void
    const guard = () => new Promise<boolean>((r) => (allow = r))
    open({ loader, beforeEnter: guard }, '/a')
    await settle(20)
    expect(loader).not.toHaveBeenCalled()
    allow(false)
    await settle(20)
    expect(loader).not.toHaveBeenCalled()

    const o = open({ loader, beforeEnter: guard }, '/a')
    await settle()
    allow(true)
    await settle(20)
    expect(loader).toHaveBeenCalledTimes(1)
    expect(o.shows()).toBe('PAGE 1')
  })

  it('a host that navigates to the same URL right after mounting: one run, one data request', async () => {
    const loader = vi.fn(async () => 1)
    const a = open({ loader }, '/a')
    await a.router.replace('/a')
    await settle()
    expect(a.shows()).toBe('PAGE 1')
    expect(loader).toHaveBeenCalledTimes(1)

    const fetched = vi.fn(async () => Response.json({ data: { 0: 1 } }))
    vi.stubGlobal('fetch', fetched)
    const b = open({ hasServerLoader: true, serverData: serverData() }, '/a')
    await b.router.replace('/a')
    await settle()
    expect(b.shows()).toBe('PAGE 1')
    expect(fetched).toHaveBeenCalledTimes(1)
  })

  it('a navigation that takes over and is cancelled: the page loads after all', async () => {
    const o = open({ loader: async () => (await settle(5), 1) }, '/a')
    o.router.beforeEach(async (to) => {
      await settle(20)
      return to.path !== '/'
    })
    await settle(1)
    expect(await o.router.push('/')).toBe('cancelled')
    await settle(60)
    expect(o.shows()).toBe('PAGE 1')
  })

  it('a server loader: one request, and a refusal does not show the page', async () => {
    const fetched = vi.fn(async () => Response.json({ data: { 0: 1 } }))
    vi.stubGlobal('fetch', fetched)
    const o = open({ hasServerLoader: true, serverData: serverData() }, '/a')
    await settle()
    expect(o.shows()).toBe('PAGE 1')
    expect(fetched).toHaveBeenCalledTimes(1)

    const refused = vi.fn(async () => Response.json({ error: 'navigation denied' }, { status: 403 }))
    vi.stubGlobal('fetch', refused)
    const r = open({ hasServerLoader: true, serverData: serverData() }, '/a')
    await settle(30)
    expect(r.shows()).not.toContain('PAGE')
    expect(refused).toHaveBeenCalledTimes(1)
  })
})

describe('the first load', () => {
  it.each(['history', 'hash', 'memory'] as const)(
    'a client-only app that only creates the router and mounts (%s): the loader of the first page runs once',
    async (mode) => {
      window.history.replaceState(null, '', mode === 'hash' ? '/#/a' : '/a')
      const loader = vi.fn(async () => (await settle(5), 1))
      const rendered: unknown[] = []
      const component = () => {
        const d = useLoaderData()
        rendered.push(d())
        return h('p', null, () => `PAGE ${String(d())}`)
      }
      // '': read from the address.
      const o = open({ component, loader }, mode === 'memory' ? '/a' : '', { mode })
      await settle(30)
      window.history.replaceState(null, '', '/')
      expect(o.shows()).toBe('PAGE 1')
      expect(rendered).toEqual([1])
      expect(loader).toHaveBeenCalledTimes(1)
    },
  )

  it('revalidate() in the tick of createRouter shares the run of the first load', async () => {
    const loader = vi.fn(async () => (await settle(5), 1))
    const o = open({ loader }, '/a')
    await o.router.revalidate()
    await o.router.isReady()
    await settle()
    expect(o.shows()).toBe('PAGE 1')
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('with the server’s data the guards run and nothing else', async () => {
    const loader = vi.fn(async () => 1)
    const guard = vi.fn(() => true)
    const after = vi.fn()
    const o = open({ loader, beforeEnter: guard }, '/a', {}, { '/a': 'server' })
    o.router.afterEach(after)
    await o.router.isReady()
    expect(o.shows()).toBe('PAGE server')
    expect(guard).toHaveBeenCalledTimes(1)
    expect(loader).not.toHaveBeenCalled()
    expect(after).not.toHaveBeenCalled()
  })

  it('a failed data request: the error state, not the page; a later navigation there shows the page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let ok = false
    vi.stubGlobal('fetch', async () => (ok ? Response.json({ data: { 0: 1 } }) : Response.json({ failed: 'loader' }, { status: 500 })))
    const o = open({ hasServerLoader: true, serverData: serverData(), errorComponent: text('ERROR') }, '/a')
    await settle()
    expect(o.shows()).toBe('ERROR')
    expect(o.onError).toHaveBeenCalledTimes(1)
    ok = true
    await o.router.push('/')
    await o.router.push('/a')
    await settle()
    expect(o.shows()).toBe('PAGE 1')
  })

  it('a loader whose redirect() is refused: the error state, and nothing of the page', async () => {
    const loader = vi.fn(async () => redirect('/login'))
    const o = open({ loader }, '/a')
    o.router.beforeEach((to) => to.path !== '/login')
    await o.router.isReady()
    await settle()
    expect(o.shows()).toBe('This page could not be loaded. Reload the page to try again.')
    expect(loader).toHaveBeenCalledTimes(1)
  })
})

describe('server loaders', () => {
  it.each([{}, { message: 'maintenance' }, null, [], { data: null }])(
    'a 200 answer without data (%j): the failed state on a click, and a refresh keeps the page',
    async (body) => {
      const record = { hasServerLoader: true, serverData: serverData(), ...boundaries.error }
      vi.stubGlobal('fetch', async () => Response.json(body))
      const o = open(record)
      await o.router.push('/a')
      await settle()
      expect(o.shows()).toBe('ERROR')

      vi.stubGlobal('fetch', async () => Response.json({ data: { 0: 1 } }))
      await o.router.revalidate()
      vi.stubGlobal('fetch', async () => Response.json(body))
      await o.router.revalidate()
      await settle()
      expect(o.shows()).toBe('PAGE 1')
    },
  )
})

it('leaving a slow page keeps no state for it', async () => {
  const o = open({ loader: () => settle(10) })
  const nav = o.router.push('/a')
  await settle(1)
  await o.router.push('/')
  await nav
  await settle(20)
  expect(o.router._loaderDataKeys.has(o.page)).toBe(false)
})
