/**
 * #5102 through zero's production entry (`createServer`): a route guard (zero's
 * `export const guard` lowers to `beforeEnter`) or router route middleware that
 * THROWS on the server fails closed in every render mode, and the single-fetch
 * data endpoint runs the same guards before any server loader — so neither the
 * page nor `/_pyreon/data` hands out what the guards did not approve.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import * as routerMod from '@pyreon/router'
import { useLoaderData } from '@pyreon/router'
import type { ServerErrorInfo } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import type { ZeroConfig } from '../types'

const Home: ComponentFn = () => h('p', null, 'home')

const Secret: ComponentFn = () => {
  const data = useLoaderData<{ secret: string }>()
  return h('h1', null, 'TOP-SECRET ', () => data()?.secret ?? '')
}

type Guard = NonNullable<RouteRecord['beforeEnter']>

const throwing: Guard = () => {
  throw new Error('auth service down')
}

function routes(guard: Guard, ran: { n: number }): RouteRecord[] {
  return [
    { path: '/', component: Home },
    {
      path: '/admin',
      component: Secret,
      beforeEnter: guard,
      loader: async () => {
        ran.n++
        return { secret: 'LOADER-DATA-42' }
      },
    },
    {
      path: '/report',
      component: Secret,
      beforeEnter: guard,
      serverLoader: async () => {
        ran.n++
        return { secret: 'LOADER-DATA-42' }
      },
      hasServerLoader: true,
    } as RouteRecord,
  ]
}

const configs: Array<[string, ZeroConfig]> = [
  ['ssr string', { mode: 'ssr', ssr: { mode: 'string' } }],
  ['ssr stream', { mode: 'ssr', ssr: { mode: 'stream' } }],
  ['isr', { mode: 'isr', isr: { revalidate: 60 } }],
]

describe('zero createServer — a throwing guard fails closed', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>
  let warnSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    errorSpy.mockRestore()
    warnSpy.mockRestore()
  })

  for (const [label, config] of configs) {
    it(`${label}: control — a passing guard serves the page and its data`, async () => {
      const ran = { n: 0 }
      const handler = createServer({ routes: routes(() => true, ran), config })
      const res = await handler(new Request('http://localhost/admin'))
      const body = await res.text()
      expect(res.status).toBe(200)
      expect(body).toContain('TOP-SECRET')
      expect(body).toContain('LOADER-DATA-42')
    })

    it(`${label}: the page answers 500 through onError, without content or data, uncached`, async () => {
      const ran = { n: 0 }
      const seen: Array<{ error: unknown; info: ServerErrorInfo }> = []
      const handler = createServer({
        routes: routes(throwing, ran),
        config,
        onError: (error, info) => void seen.push({ error, info }),
      })
      for (let i = 0; i < 2; i++) {
        const res = await handler(new Request('http://localhost/admin'))
        const body = await res.text()
        expect(res.status).toBe(500)
        expect(body).not.toContain('TOP-SECRET')
        expect(body).not.toContain('LOADER-DATA-42')
        expect(res.headers.get('Cache-Control')).toBe('private, no-store')
        // ISR stores nothing: the second request renders (and fails) again.
        expect(res.headers.get('x-isr-cache')).not.toBe('HIT')
      }
      expect(ran.n).toBe(0)
      expect(seen.map((s) => [s.info.phase, (s.error as Error).message])).toEqual([
        ['render', 'auth service down'],
        ['render', 'auth service down'],
      ])
    })
  }

  describe('the /_pyreon/data endpoint runs the target route guards first', () => {
    const data = (handler: (req: Request) => Promise<Response>) =>
      handler(new Request(`http://localhost/_pyreon/data?path=${encodeURIComponent('/report')}`))

    it('a passing guard answers the data', async () => {
      const ran = { n: 0 }
      const res = await data(createServer({ routes: routes(() => true, ran), config: configs[0]![1] }))
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('LOADER-DATA-42')
    })

    it('a cancelling guard answers 403 without running the loader', async () => {
      const ran = { n: 0 }
      const res = await data(createServer({ routes: routes(() => false, ran), config: configs[0]![1] }))
      expect(res.status).toBe(403)
      expect(res.headers.get('Cache-Control')).toBe('private, no-store')
      expect(await res.text()).not.toContain('LOADER-DATA-42')
      expect(ran.n).toBe(0)
    })

    it('a navigation-shaped guard sees the `from` the client sends; without it, or malformed, START', async () => {
      const ran = { n: 0 }
      const wizard: Guard = (_to, from) => from.path === '/step1' || '/step1'
      const handler = createServer({
        routes: [
          { path: '/', component: Home },
          { path: '/step1', component: Home },
          {
            path: '/step2',
            component: Secret,
            beforeEnter: wizard,
            serverLoader: async () => {
              ran.n++
              return { secret: 'STEP2-DATA' }
            },
            hasServerLoader: true,
          } as RouteRecord,
        ],
        config: configs[0]![1],
      })
      const ask = (from?: string) =>
        handler(
          new Request(
            `http://localhost/_pyreon/data?path=${encodeURIComponent('/step2')}${from === undefined ? '' : `&from=${encodeURIComponent(from)}`}`,
          ),
        )
      // A real client navigation from /step1.
      const ok = await ask('/step1')
      expect(ok.status).toBe(200)
      expect(await ok.text()).toContain('STEP2-DATA')
      // A direct request, and malformed or unresolvable `from` values: START.
      for (const from of [undefined, '//step1', '/a/../step1', 'step1', '\\step1', '/no/such/route']) {
        const res = await ask(from)
        expect(await res.json(), String(from)).toEqual({ redirect: { to: '/step1', status: 307 } })
      }
      // A forged but valid `from` passes a UX guard: acceptable and documented
      // (`from` is advisory; access decisions never read it).
      expect((await ask('/step1?forged=1')).status).toBe(200)
      expect(ran.n).toBe(2)
    })

    it("a guard's notFound() answers a bare 404 JSON, no-store, without running the loader", async () => {
      const ran = { n: 0 }
      const res = await data(
        createServer({
          routes: routes(() => {
            const { notFound } = routerMod
            return notFound()
          }, ran),
          config: configs[0]![1],
        }),
      )
      expect(res.status).toBe(404)
      expect(res.headers.get('Cache-Control')).toBe('private, no-store')
      expect(await res.json()).toEqual({ error: 'not found' })
      expect(ran.n).toBe(0)
    })

    it('a failure is logged with a constant format string (the request path is an argument)', async () => {
      const res = await data(createServer({ routes: routes(throwing, { n: 0 }), config: configs[0]![1] }))
      expect(res.status).toBe(500)
      const call = errorSpy.mock.calls.find((c) => String(c[0]).includes('Data endpoint failed'))
      expect(call?.[0]).toBe('[Pyreon] Data endpoint failed for %s (%s):')
      expect(call?.[1]).toBe('/report')
    })

    it('a throwing guard answers a JSON 500 through onError without running the loader', async () => {
      const ran = { n: 0 }
      const seen: Array<{ error: unknown; info: ServerErrorInfo }> = []
      const res = await data(
        createServer({
          routes: routes(throwing, ran),
          config: configs[0]![1],
          onError: (error, info) => void seen.push({ error, info }),
        }),
      )
      expect(res.status).toBe(500)
      expect(res.headers.get('Cache-Control')).toBe('private, no-store')
      // The failed step is named: the guard, not a loader.
      expect(await res.json()).toEqual({ error: 'guard or middleware failed', failed: 'guard' })
      expect(ran.n).toBe(0)
      expect(seen.map((s) => (s.error as Error).message)).toEqual(['auth service down'])
    })
  })

  // fs-router shape: `admin/_layout.tsx` exporting `guard` (→ beforeEnter),
  // `admin/_404.tsx`, a route group `(app)/_layout.tsx` + `(app)/_404.tsx`. A
  // guard's notFound() renders the app's not-found page ABOVE the denier
  // (#5114): the `_404` a loader's notFound() renders, on layouts above the
  // denier only, status 404, `private, no-store` in every render mode (ISR
  // stores nothing). Nothing of the denying layout or below renders and none
  // of their loaders runs. The data endpoint answers 404 with `at` (the path
  // the page is looked up for) and the page chain's server-loader data: a
  // browser whose own guards chose that page renders it with that data, any
  // other cancels. A route group that denies and
  // has its own `_404` (it shadows the root one) answers the bare 404 (a
  // documented limit), and its data request the bare 404 JSON.
  const expected = {
    'group _layout guard': null,
    'admin _layout guard': { shows: ['ROOT', 'GROUP', 'GROUP-NF'], loaders: ['group', 'root'], at: '/' },
    'child page guard': { shows: ['ROOT', 'GROUP', 'ADMIN', 'ADMIN-NF'], loaders: ['admin', 'group', 'root'], at: '/admin' },
  } as const
  const ALL = ['ROOT', 'GROUP', 'ADMIN', 'ROOT-NF', 'GROUP-NF', 'ADMIN-NF']
  for (const [label, config] of configs) {
    for (const which of ['group _layout guard', 'admin _layout guard', 'child page guard'] as const) {
      it(`${label}: ${which} notFound(): the not-found page above the denier, 404, never stored`, async () => {
        const deny = () => routerMod.notFound()
        const loaders: string[] = []
        const load = (name: string) => async () => {
          loaders.push(name)
          return { secret: `${name}-LOADER-SECRET` }
        }
        const Marked = (name: string): ComponentFn => () => h('div', null, `${name}-MARKER `, h(routerMod.RouterView, null))
        const handler = createServer({
          routes: [
            {
              path: '/',
              component: Marked('ROOT'),
              notFoundComponent: () => h('p', null, 'ROOT-NF-MARKER'),
              loader: load('root'),
              children: [
                {
                  path: '/',
                  component: Marked('GROUP'),
                  notFoundComponent: () => h('p', null, 'GROUP-NF-MARKER'),
                  meta: { title: 'APP SECRET TITLE' },
                  loader: load('group'),
                  ...(which === 'group _layout guard' ? { beforeEnter: deny } : {}),
                  children: [
                    {
                      path: 'admin',
                      component: routerMod.lazy(() => Promise.resolve({ default: Marked('ADMIN') })),
                      notFoundComponent: () => h('p', null, 'ADMIN-NF-MARKER'),
                      loader: load('admin'),
                      ...(which === 'admin _layout guard' ? { beforeEnter: deny } : {}),
                      children: [
                        {
                          path: 'users',
                          component: Secret,
                          notFoundComponent: () => h('p', null, 'ADMIN-NF-MARKER'),
                          ...(which === 'child page guard' ? { beforeEnter: deny } : {}),
                          serverLoader: load('users'),
                          hasServerLoader: true,
                        } as RouteRecord,
                      ],
                    },
                  ],
                },
              ],
            },
          ],
          config,
        })
        const want = expected[which]
        for (let i = 0; i < 2; i++) {
          loaders.length = 0
          const res = await handler(new Request('http://localhost/admin/users'))
          const body = await res.text()
          expect(res.status).toBe(404)
          expect(res.headers.get('Cache-Control')).toBe('private, no-store')
          expect(res.headers.get('x-isr-cache')).not.toBe('HIT')
          if (want === null) {
            expect(body).toBe('Not Found')
            expect(loaders).toEqual([])
            continue
          }
          expect(ALL.filter((m) => body.includes(`${m}-MARKER`))).toEqual(want.shows)
          expect([...loaders].sort()).toEqual(want.loaders)
          expect(body).not.toContain('users-LOADER-SECRET')
          expect(body).not.toContain('TOP-SECRET')
          if (which !== 'child page guard') expect(body).not.toContain('admin-LOADER-SECRET')
          if (which === 'group _layout guard') expect(body).not.toContain('APP SECRET TITLE')
        }
        loaders.length = 0
        const data = await handler(new Request(`http://localhost/_pyreon/data?path=${encodeURIComponent('/admin/users')}`))
        expect(data.status).toBe(404)
        // The page chain's SERVER loaders only (its layouts have isomorphic
        // ones, which the browser runs); the denied route's never.
        expect(data.headers.get('Cache-Control')).toBe('private, no-store')
        expect(await data.json()).toEqual(want === null ? { error: 'not found' } : { error: 'not found', at: want.at, data: {} })
        expect(loaders).toEqual([])
      })
    }
  }

  // Review round 6: a server guard's denial on a CLIENT navigation (through the
  // real data endpoint) cancels the navigation cleanly, as a client guard
  // returning false does: the promise resolves 'cancelled', loading() is false
  // and the next navigation works. A 5xx fails the navigation as on main (the
  // target never commits), without leaving loading() stuck.
  describe('a client navigation whose server guard denies', () => {
    afterEach(() => vi.unstubAllGlobals())

    function wire(serverGuard: Guard) {
      const server = createServer({
        routes: [
          { path: '/', component: Home },
          { path: '/ok', component: Home },
          {
            path: '/admin',
            component: Secret,
            beforeEnter: serverGuard,
            serverLoader: async () => ({ secret: 'LOADER-DATA-42' }),
            hasServerLoader: true,
          } as RouteRecord,
        ],
        config: configs[0]![1],
      })
      vi.stubGlobal('fetch', (url: string) => server(new Request(new URL(String(url), 'http://localhost'))))
      // The client's routes: the page has a server loader, its guard runs
      // only on the server.
      return [
        { path: '/', component: Home },
        { path: '/ok', component: Home },
        { path: '/admin', component: Secret, hasServerLoader: true, serverData: routerMod.serverData() } as RouteRecord,
      ]
    }

    for (const [label, guard] of [
      ['returns false (403)', () => false],
      ['throws notFound() (404)', () => routerMod.notFound()],
    ] as const) {
      it(`a server guard that ${label}: cancelled, loading false, the next navigation works`, async () => {
        const router = routerMod.createRouter({ routes: wire(guard as Guard), mode: 'memory', url: '/' })
        expect(await router.push('/admin')).toBe('cancelled')
        expect(router.pending()).toBe(false)
        expect(router.currentRoute().path).toBe('/')
        expect(await router.push('/ok')).toBe('committed')
        expect(router.pending()).toBe(false)
      })
    }

    for (const withOnError of [false, true]) {
      it(`a server guard that throws (500): push rejects, the route never commits, loading false (onError=${withOnError})`, async () => {
        let rendered = 0
        const routes = wire(throwing).map((r) =>
          r.path === '/admin'
            ? {
                ...r,
                component: () => {
                  rendered++
                  return null
                },
              }
            : r,
        ) as RouteRecord[]
        const seen: unknown[] = []
        const router = routerMod.createRouter({
          routes,
          mode: 'memory',
          url: '/',
          ...(withOnError ? { onError: (err: unknown) => void seen.push(err) } : {}),
        })
        await expect(router.push('/admin')).rejects.toThrow(/HTTP 500/)
        expect(router.currentRoute().path).toBe('/')
        expect(rendered).toBe(0)
        expect(router.pending()).toBe(false)
        // As on main, a failed data request is not routed through onError.
        expect(seen).toEqual([])
        expect(await router.push('/ok')).toBe('committed')
        expect(router.pending()).toBe(false)
      })
    }
  })
})
