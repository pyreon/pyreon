import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import type { RouteRecord } from '@pyreon/router'
import { createRouter, lazy, notFound, RouterView, useLoaderData } from '@pyreon/router'
import type { NavigationGuard } from '@pyreon/router'
import { createHandler } from '../handler'
import type { ServerErrorInfo } from '../middleware'
import { renderPage } from '../render-page'

// A deep link to a guarded route must be gated on the SERVER too: the handler
// preloads the initial route, which runs its `beforeEnter` / `beforeEach`, so a
// guard redirect is an HTTP redirect and a cancelled route never reaches the HTML.
const App: ComponentFn = () => h(RouterView, null)
const Home: ComponentFn = () => h('h1', null, 'home')
const Secret: ComponentFn = () => h('h1', null, 'TOP-SECRET')

for (const mode of ['string', 'stream'] as const) {
  describe(`initial-navigation guards in createHandler (${mode})`, () => {
    test('a beforeEnter redirect answers with a redirect, before any render', async () => {
      const handler = createHandler({
        App,
        mode,
        routes: [
          { path: '/', component: Home },
          { path: '/login', component: Home },
          { path: '/admin', component: Secret, beforeEnter: () => '/login' },
        ],
      })
      const res = await handler(new Request('http://localhost/admin'))
      expect(res.status).toBe(307)
      expect(res.headers.get('Location')).toBe('/login')
    })

    test('a cancelling beforeEnter keeps the guarded content and its loader out of the response', async () => {
      let loaderRan = false
      const handler = createHandler({
        App,
        mode,
        routes: [
          { path: '/', component: Home },
          {
            path: '/admin',
            component: Secret,
            beforeEnter: () => false,
            loader: async () => {
              loaderRan = true
              return 1
            },
          },
        ],
      })
      const res = await handler(new Request('http://localhost/admin'))
      expect(await res.text()).not.toContain('TOP-SECRET')
      expect(loaderRan).toBe(false)
    })
  })
}

// #5102: a guard or route middleware that THROWS on the server fails CLOSED.
// The response is the handler's 500, through `onError`, never stored by a
// shared cache, and it carries neither the route's markup, its head tags nor
// its loader data. Before, a throw was read as "browser-only guard, let the
// client decide": the server answered 200 with the guarded page and its
// embedded loader data.
describe('a guard or route middleware that throws on the server fails closed', () => {
  const SecretPage: ComponentFn = () => {
    const data = useLoaderData<{ secret: string }>()
    useHead({ title: 'SECRET-TITLE' })
    return h('h1', null, 'TOP-SECRET ', () => data()?.secret ?? '')
  }
  const fail = (): never => {
    throw new Error('auth service down')
  }
  const secretRoute = (ran: { n: number }, extra: Partial<RouteRecord>): RouteRecord => ({
    path: '/admin',
    component: SecretPage,
    loader: async () => {
      ran.n++
      return { secret: 'LOADER-DATA-42' }
    },
    ...extra,
  })

  const shapes: Array<[string, (ran: { n: number }) => RouteRecord[], string]> = [
    ['beforeEnter throws synchronously', (ran) => [{ path: '/', component: Home }, secretRoute(ran, { beforeEnter: fail })], '/admin'],
    [
      'beforeEnter returns a rejected promise',
      (ran) => [
        { path: '/', component: Home },
        secretRoute(ran, { beforeEnter: () => Promise.reject(new Error('auth service down')) }),
      ],
      '/admin',
    ],
    ['route middleware throws', (ran) => [{ path: '/', component: Home }, secretRoute(ran, { middleware: fail })], '/admin'],
    [
      'the layout guard passes and the child guard throws',
      (ran) => [
        { path: '/', component: Home },
        secretRoute(ran, {
          beforeEnter: () => true,
          children: [{ path: 'users', component: SecretPage, beforeEnter: fail, loader: async () => ({ secret: 'LOADER-DATA-42' }) }],
        }),
      ],
      '/admin/users',
    ],
  ]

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

  for (const mode of ['string', 'stream'] as const) {
    test(`control (${mode}): a passing guard renders the page, its head and its data`, async () => {
      const ran = { n: 0 }
      const handler = createHandler({
        App,
        mode,
        routes: [{ path: '/', component: Home }, secretRoute(ran, { beforeEnter: () => true })],
      })
      const res = await handler(new Request('http://localhost/admin'))
      const body = await res.text()
      expect(res.status).toBe(200)
      expect(body).toContain('TOP-SECRET')
      expect(body).toContain('LOADER-DATA-42')
      expect(ran.n).toBe(1)
    })

    for (const [label, make, url] of shapes) {
      test(`${label} (${mode}): 500 through onError, no content, no data, no-store`, async () => {
        const ran = { n: 0 }
        const seen: Array<{ error: unknown; info: ServerErrorInfo }> = []
        const handler = createHandler({
          App,
          mode,
          routes: make(ran),
          onError: (error, info) => void seen.push({ error, info }),
        })
        const res = await handler(new Request(`http://localhost${url}`))
        const body = await res.text()
        expect(res.status).toBe(500)
        expect(body).not.toContain('TOP-SECRET')
        expect(body).not.toContain('LOADER-DATA-42')
        expect(body).not.toContain('SECRET-TITLE')
        expect(body).not.toContain('__PYREON_LOADER_DATA__')
        expect(res.headers.get('Cache-Control')).toBe('no-store')
        expect(ran.n).toBe(0)
        expect(seen.map((s) => [s.info.phase, (s.error as Error).message])).toEqual([['render', 'auth service down']])
      })
    }
  }

  test('renderPage (SSG prerender, zero dev SSR) rejects: a throwing global beforeEach', async () => {
    const ran = { n: 0 }
    const page = renderPage(
      App,
      () =>
        createRouter({
          routes: [{ path: '/', component: Home }, secretRoute(ran, {})],
          url: '/admin',
          mode: 'history',
          beforeEach: [fail],
        }),
      '/admin',
    )
    await expect(page).rejects.toThrow('auth service down')
    expect(ran.n).toBe(0)
  })
})

describe('review round 1 of #5102 through createHandler', () => {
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

  test('with a base, a doubled base prefix routes to the base-prefixed route (base stripped once)', async () => {
    const OtherPage: ComponentFn = () => {
      const data = useLoaderData<{ other: string }>()
      return h('p', null, 'APP-ADMIN ', () => data()?.other ?? '')
    }
    const handler = createHandler({
      App,
      base: '/app',
      routes: [
        { path: '/', component: Home },
        {
          path: '/admin',
          component: Secret,
          beforeEnter: () => {
            throw new Error('auth service down')
          },
        },
        { path: '/app/admin', component: OtherPage, loader: async () => ({ other: 'OTHER-DATA' }) },
      ],
    })
    expect((await handler(new Request('http://localhost/app/admin'))).status).toBe(500)
    const res = await handler(new Request('http://localhost/app/app/admin'))
    const body = await res.text()
    expect(res.status).toBe(200)
    expect(body).toContain('APP-ADMIN')
    expect(body).toContain('OTHER-DATA')
    expect(body).not.toContain('TOP-SECRET')
  })

  test('a guard that throws notFound() answers 404 through the not-found chain, without the route', async () => {
    let ran = 0
    const handler = createHandler({
      App,
      routes: [
        { path: '/', component: Home, notFoundComponent: () => h('p', null, 'NOT-FOUND-PAGE') },
        {
          path: '/admin',
          component: Secret,
          beforeEnter: () => notFound(),
          loader: async () => {
            ran++
            return 1
          },
        },
      ],
    })
    const res = await handler(new Request('http://localhost/admin'))
    const body = await res.text()
    expect(res.status).toBe(404)
    expect(body).toContain('NOT-FOUND-PAGE')
    expect(body).not.toContain('TOP-SECRET')
    expect(ran).toBe(0)
  })
})

describe("review round 2 of #5102: a guard's notFound() under lazy layouts", () => {
  test('answers 404 with the lazy ROOT LAYOUT and the not-found page, like a loader notFound()', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const Layout: ComponentFn = () => h('div', { id: 'layout' }, 'ROOT LAYOUT ', h(RouterView, null))
      const shape = (doc: Partial<RouteRecord>): RouteRecord[] => [
        {
          path: '/',
          component: lazy(() => Promise.resolve({ default: Layout })),
          notFoundComponent: () => h('p', null, 'NOT FOUND PAGE'),
          children: [{ path: 'doc', component: lazy(() => Promise.resolve({ default: Secret })), ...doc }],
        },
      ]
      for (const doc of [{ beforeEnter: () => notFound() }, { loader: () => notFound() }]) {
        const handler = createHandler({ App, routes: shape(doc as Partial<RouteRecord>) })
        const res = await handler(new Request('http://localhost/doc'))
        const body = await res.text()
        expect(res.status).toBe(404)
        expect(body).toContain('ROOT LAYOUT')
        expect(body).toContain('NOT FOUND PAGE')
        expect(body).not.toContain('TOP-SECRET')
      }
    } finally {
      warn.mockRestore()
    }
  })
})

// A guard's (or route middleware's) notFound() answers the URL exactly as an
// UNMATCHED one: same status, same rendered chain (the app's top-level
// not-found inside the root layout), same loaders run (the root layout's),
// and nothing of the guarded chain. Each case is compared against the same
// tree's answer for a URL no route matches.
describe("a guard's notFound() is answered exactly like an unmatched URL", () => {
  const RootLayout: ComponentFn = () => {
    const data = useLoaderData<{ user: string }>()
    return h('div', { id: 'root' }, 'ROOT LAYOUT user=', () => data()?.user ?? 'none', ' ', h(RouterView, null))
  }
  const AdminLayout: ComponentFn = () => h('div', { id: 'admin' }, 'ADMIN LAYOUT ', h(RouterView, null))
  const RootNF: ComponentFn = () => h('p', null, 'ROOT NOT FOUND')
  const AdminNF: ComponentFn = () => h('p', null, 'ADMIN NOT FOUND')
  const deny = (): never => notFound()

  type Shape = { adminGuard?: boolean; childGuard?: boolean; adminMiddleware?: boolean; lazyAdmin: boolean }
  function tree(shape: Shape) {
    const counts = { adminImported: 0, rootLoader: 0, guardedLoaders: 0 }
    const adminComponent = shape.lazyAdmin
      ? lazy(() => {
          counts.adminImported++
          return Promise.resolve({ default: AdminLayout })
        })
      : AdminLayout
    const routes: RouteRecord[] = [
      {
        path: '/',
        component: lazy(() => Promise.resolve({ default: RootLayout })),
        notFoundComponent: RootNF,
        loader: async () => {
          counts.rootLoader++
          return { user: 'alice' }
        },
        children: [
          {
            path: 'admin',
            component: adminComponent,
            // zero's fs-router shape: `admin/_layout.tsx` + `admin/_404.tsx`
            // put the not-found page on the layout AND every page under it.
            notFoundComponent: AdminNF,
            meta: { title: 'ADMIN SECRET TITLE' },
            ...(shape.adminGuard ? { beforeEnter: deny } : {}),
            ...(shape.adminMiddleware ? { middleware: deny } : {}),
            loader: async () => {
              counts.guardedLoaders++
              return 1
            },
            children: [
              {
                path: 'users',
                component: Secret,
                notFoundComponent: AdminNF,
                ...(shape.childGuard ? { beforeEnter: deny } : {}),
                loader: async () => {
                  counts.guardedLoaders++
                  return 2
                },
              },
            ],
          },
        ],
      },
    ]
    return { routes, counts }
  }
  /** The rendered router view, without the URL-dependent parts. */
  const view = (html: string) => {
    const start = html.indexOf('<div data-pyreon-router-view>')
    return html.slice(start, html.indexOf('<script', start))
  }

  async function baseline(mode: 'string' | 'stream', lazyAdmin: boolean) {
    const { routes, counts } = tree({ lazyAdmin })
    const res = await createHandler({ App, routes, mode })(new Request('http://localhost/__definitely-not-a-route__'))
    return { status: res.status, body: view(await res.text()), counts }
  }

  const cases: Array<[string, Shape, string]> = [
    ['the admin layout guard', { adminGuard: true, lazyAdmin: true }, '/admin/users'],
    ['the admin layout guard (eager admin)', { adminGuard: true, lazyAdmin: false }, '/admin/users'],
    ['the admin layout guard, an unmatched URL under it', { adminGuard: true, lazyAdmin: true }, '/admin/nope'],
    ['a child guard under a passing admin layout', { childGuard: true, lazyAdmin: true }, '/admin/users'],
    ['the admin layout route middleware', { adminMiddleware: true, lazyAdmin: true }, '/admin/users'],
  ]
  for (const mode of ['string', 'stream'] as const) {
    for (const [label, shape, url] of cases) {
      test(`${label} (${mode}): ${url} answers like an unmatched URL`, async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        try {
          const base = await baseline(mode, shape.lazyAdmin)
          expect(base.status).toBe(404)
          expect(base.body).toContain('ROOT LAYOUT user=')
          expect(base.body).toContain('alice')
          expect(base.body).toContain('ROOT NOT FOUND')
          const { routes, counts } = tree(shape)
          const res = await createHandler({ App, routes, mode })(new Request(`http://localhost${url}`))
          const body = view(await res.text())
          expect(res.status).toBe(base.status)
          expect(body).toBe(base.body)
          expect(body).not.toContain('ADMIN')
          expect(body).not.toContain('TOP-SECRET')
          expect(counts).toEqual(base.counts)
        } finally {
          warn.mockRestore()
        }
      })
    }
  }

  test('a global beforeEach notFound() (renderPage): the same chain, status and loaders as an unmatched URL', async () => {
    const make = (url: string, beforeEach: NavigationGuard[]) => {
      const { routes, counts } = tree({ lazyAdmin: true })
      return { counts, page: renderPage(App, () => createRouter({ routes, url, mode: 'history', beforeEach }), url) }
    }
    const base = make('/__definitely-not-a-route__', [])
    const guarded = make('/admin/users', [(to) => (to.path === '/admin/users' ? deny() : true)])
    const [b, g] = [await base.page, await guarded.page]
    if (b.kind !== 'html' || g.kind !== 'html') throw new Error('expected html')
    expect(g.status).toBe(b.status)
    expect(g.appHtml).toBe(b.appHtml)
    expect(g.appHtml).toContain('ROOT NOT FOUND')
    expect(guarded.counts).toEqual(base.counts)
    expect(g.head).not.toContain('ADMIN SECRET TITLE')
  })
})
