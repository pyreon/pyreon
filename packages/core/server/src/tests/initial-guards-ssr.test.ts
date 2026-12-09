import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import type { RouteRecord } from '@pyreon/router'
import { createRouter, lazy, notFound, RouterView, useLoaderData } from '@pyreon/router'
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

// Review round 3: a guard's notFound() DENIES its record. The not-found page is
// chosen only above it; the denying layout (chrome, own not-found page, lazy
// module) never renders.
describe("review round 3 of #5102: a guard's notFound() never renders the denying layout", () => {
  const RootLayout: ComponentFn = () => h('div', { id: 'root' }, 'ROOT LAYOUT ', h(RouterView, null))
  const AdminLayout: ComponentFn = () => h('div', { id: 'admin' }, 'ADMIN LAYOUT ', h(RouterView, null))
  const RootNF: ComponentFn = () => h('p', null, 'ROOT NOT FOUND')
  const AdminNF: ComponentFn = () => h('p', null, 'ADMIN NOT FOUND')

  function tree(opts: { adminGuard?: () => never; childGuard?: () => never; lazyAdmin: boolean }) {
    const counts = { adminImported: 0, loaders: 0 }
    const adminComponent = opts.lazyAdmin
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
        children: [
          {
            path: 'admin',
            component: adminComponent,
            // zero's fs-router shape: `_layout.tsx` + `_404.tsx` put the
            // not-found page on the layout AND on every page under it.
            notFoundComponent: AdminNF,
            ...(opts.adminGuard ? { beforeEnter: opts.adminGuard } : {}),
            loader: async () => {
              counts.loaders++
              return 1
            },
            children: [
              {
                path: 'users',
                component: Secret,
                notFoundComponent: AdminNF,
                ...(opts.childGuard ? { beforeEnter: opts.childGuard } : {}),
                loader: async () => {
                  counts.loaders++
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
  const deny = (): never => notFound()

  for (const lazyAdmin of [true, false]) {
    for (const url of ['/admin/users', '/admin/nope']) {
      test(`the admin layout's guard throws notFound(): root layout + root not-found only (${url}, lazy=${lazyAdmin})`, async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        try {
          const { routes, counts } = tree({ adminGuard: deny, lazyAdmin })
          const res = await createHandler({ App, routes })(new Request(`http://localhost${url}`))
          const body = await res.text()
          expect(res.status).toBe(404)
          expect(body).toContain('ROOT LAYOUT')
          expect(body).toContain('ROOT NOT FOUND')
          expect(body).not.toContain('ADMIN')
          expect(body).not.toContain('TOP-SECRET')
          expect(counts).toEqual({ adminImported: 0, loaders: 0 })
        } finally {
          warn.mockRestore()
        }
      })
    }
  }

  test("a child's guard throws notFound() under a passing admin layout: admin layout + admin not-found", async () => {
    const { routes, counts } = tree({ childGuard: deny, lazyAdmin: true })
    const res = await createHandler({ App, routes })(new Request('http://localhost/admin/users'))
    const body = await res.text()
    expect(res.status).toBe(404)
    expect(body).toContain('ADMIN LAYOUT')
    expect(body).toContain('ADMIN NOT FOUND')
    expect(body).not.toContain('TOP-SECRET')
    expect(counts.loaders).toBe(0)
  })

  test('a global beforeEach throwing notFound() renders nothing of the target chain (404)', async () => {
    const { routes, counts } = tree({ lazyAdmin: true })
    const result = await renderPage(
      App,
      () => createRouter({ routes, url: '/admin/users', mode: 'history', beforeEach: [deny] }),
      '/admin/users',
    )
    expect(result.kind).toBe('html')
    if (result.kind !== 'html') return
    expect(result.status).toBe(404)
    expect(result.appHtml).not.toContain('LAYOUT')
    expect(result.appHtml).not.toContain('NOT FOUND')
    expect(counts).toEqual({ adminImported: 0, loaders: 0 })
  })
})
