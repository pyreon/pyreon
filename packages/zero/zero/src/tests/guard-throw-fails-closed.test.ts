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
        expect(res.headers.get('Cache-Control')).toBe('no-store')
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
      expect(res.headers.get('Cache-Control')).toBe('no-store')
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

    it('a guard that throws notFound() answers { notFound: "route" } (the client then navigates as for an unmatched URL)', async () => {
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
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ notFound: 'route' })
      expect(ran.n).toBe(0)
    })

    it('a failure is logged with a constant format string (the request path is an argument)', async () => {
      const res = await data(createServer({ routes: routes(throwing, { n: 0 }), config: configs[0]![1] }))
      expect(res.status).toBe(500)
      const call = errorSpy.mock.calls.find((c) => String(c[0]).includes('Data endpoint failed'))
      expect(call?.[0]).toBe('[Pyreon] Data endpoint failed for %s:')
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
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      // The failed step is named: the guard, not a loader.
      expect(await res.json()).toEqual({ error: 'guard failed' })
      expect(ran.n).toBe(0)
      expect(seen.map((s) => (s.error as Error).message)).toEqual(['auth service down'])
    })
  })

  // fs-router shape: `admin/_layout.tsx` exporting `guard` (→ beforeEnter) and
  // `admin/_404.tsx` (→ notFoundComponent on the layout and every page under
  // it). The layout's guard throwing notFound() denies the layout: the root
  // not-found renders, never the admin chrome or its own not-found page.
  // fs-router shape: `admin/_layout.tsx` exporting `guard` (→ beforeEnter) and
  // `admin/_404.tsx` (→ notFoundComponent on the layout and every page under
  // it). A guard's notFound() answers the URL exactly like an unmatched one.
  for (const which of ['admin _layout guard', 'child page guard'] as const) {
    it(`${which} notFound(): the page answers exactly like an unmatched URL`, async () => {
      const deny = () => routerMod.notFound()
      const make = () => {
        const counts = { adminImported: 0, rootLoader: 0 }
        const RootLayout: ComponentFn = () => h('div', null, 'ROOT LAYOUT ', h(routerMod.RouterView, null))
        const AdminNF: ComponentFn = () => h('p', null, 'ADMIN NOT FOUND')
        const handler = createServer({
          routes: [
            {
              path: '/',
              component: RootLayout,
              notFoundComponent: () => h('p', null, 'ROOT NOT FOUND'),
              loader: async () => {
                counts.rootLoader++
                return 1
              },
              children: [
                {
                  path: 'admin',
                  component: routerMod.lazy(() => {
                    counts.adminImported++
                    return Promise.resolve({ default: () => h('div', null, 'ADMIN LAYOUT', h(routerMod.RouterView, null)) })
                  }),
                  notFoundComponent: AdminNF,
                  ...(which === 'admin _layout guard' ? { beforeEnter: deny } : {}),
                  children: [
                    {
                      path: 'users',
                      component: Secret,
                      notFoundComponent: AdminNF,
                      ...(which === 'child page guard' ? { beforeEnter: deny } : {}),
                    },
                  ],
                },
              ],
            },
          ],
          config: configs[0]![1],
        })

        return { handler, counts }
      }
      const view = (html: string) => {
        const start = html.indexOf('<div data-pyreon-router-view>')
        return html.slice(start, html.indexOf('<script', start))
      }
      const base = make()
      const b = await base.handler(new Request('http://localhost/__definitely-not-a-route__'))
      const g = make()
      const res = await g.handler(new Request('http://localhost/admin/users'))
      const body = view(await res.text())
      expect(res.status).toBe(b.status)
      expect(body).toBe(view(await b.text()))
      expect(body).toContain('ROOT NOT FOUND')
      expect(body).not.toContain('ADMIN')
      expect(g.counts).toEqual(base.counts)
      const data = await g.handler(new Request(`http://localhost/_pyreon/data?path=${encodeURIComponent('/admin/users')}`))
      expect(await data.json()).toEqual({ notFound: 'route' })
    })
  }
})
