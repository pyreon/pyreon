import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import type { RouteRecord } from '@pyreon/router'
import { createRouter, isNotFoundError, lazy, notFound, RouterView, useLoaderData } from '@pyreon/router'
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
        expect(res.headers.get('Cache-Control')).toBe('private, no-store')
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

})

// A guard, route middleware or global beforeEach that throws notFound() on the
// server answers a BARE 404: nothing of the app renders (no layout, no route
// component, no loader, no head, no loader blob), never stored by a shared
// cache. A not-found PAGE comes from a loader's notFound() (unchanged).
describe("a guard's notFound() on the server answers a bare 404", () => {
  const Marked = (name: string): ComponentFn => () => h('div', null, `${name}-MARKER `, h(RouterView, null))
  const deny = (): never => notFound()

  type Where = 'root layout guard' | 'group layout guard' | 'admin layout guard' | 'child guard' | 'admin middleware' | 'catch-all present'
  function tree(where: Where, lazyAdmin: boolean) {
    const loaders: string[] = []
    const load = (name: string) => async () => {
      loaders.push(name)
      return { secret: `${name}-LOADER-SECRET` }
    }
    const admin: RouteRecord = {
      path: 'admin',
      component: lazyAdmin ? lazy(() => Promise.resolve({ default: Marked('ADMIN') })) : Marked('ADMIN'),
      notFoundComponent: () => h('p', null, 'ADMIN-NF-MARKER'),
      meta: { title: 'ADMIN SECRET TITLE' },
      loader: load('admin'),
      ...(where === 'admin layout guard' ? { beforeEnter: deny } : {}),
      ...(where === 'admin middleware' ? { middleware: deny } : {}),
      children: [
        {
          path: 'users',
          component: Marked('USERS'),
          notFoundComponent: () => h('p', null, 'ADMIN-NF-MARKER'),
          loader: load('users'),
          ...(where === 'child guard' ? { beforeEnter: deny } : {}),
        },
      ],
    }
    // A route group (zero's `(app)/_layout.tsx` + `(app)/_404.tsx`): a
    // pathless layout on the top-level not-found chain.
    const group: RouteRecord = {
      path: '/',
      component: Marked('GROUP'),
      notFoundComponent: () => h('p', null, 'GROUP-NF-MARKER'),
      loader: load('group'),
      ...(where === 'group layout guard' ? { beforeEnter: deny } : {}),
      children: [admin],
    }
    const routes: RouteRecord[] = [
      {
        path: '/',
        component: lazy(() => Promise.resolve({ default: Marked('ROOT') })),
        notFoundComponent: () => h('p', null, 'ROOT-NF-MARKER'),
        meta: { title: 'ROOT TITLE' },
        loader: load('root'),
        ...(where === 'root layout guard' ? { beforeEnter: deny } : {}),
        children: [group, ...(where === 'catch-all present' ? [{ path: '(.*)', component: Marked('CATCHALL') }] : [])],
      },
    ]
    if (where === 'catch-all present') admin.beforeEnter = deny

    return { routes, loaders }
  }
  const expectBare = async (res: Response, loaders: string[]) => {
    const body = await res.text()
    expect(res.status).toBe(404)
    expect(body).toBe('Not Found')
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    expect(body).not.toMatch(/MARKER|SECRET|TITLE/)
    expect(loaders).toEqual([])
  }

  const wheres: Where[] = ['root layout guard', 'group layout guard', 'admin layout guard', 'child guard', 'admin middleware', 'catch-all present']
  for (const mode of ['string', 'stream'] as const) {
    for (const where of wheres) {
      for (const lazyAdmin of [true, false]) {
        test(`${where} (${mode}, lazy admin=${lazyAdmin})`, async () => {
          const seen: unknown[] = []
          const { routes, loaders } = tree(where, lazyAdmin)
          const res = await createHandler({ App, routes, mode, onError: (e) => void seen.push(e) })(
            new Request('http://localhost/admin/users'),
          )
          await expectBare(res, loaders)
          // Not an error: onError is not called.
          expect(seen).toEqual([])
        })
      }
    }
  }

  test('control: a loader notFound() still renders the not-found PAGE inside its layouts (unchanged)', async () => {
    const { routes } = tree('admin layout guard', false)
    const users = routes[0]!.children![0]!.children![0]!.children![0]!
    delete (routes[0]!.children![0]!.children![0]! as { beforeEnter?: unknown }).beforeEnter
    users.loader = () => notFound()
    const res = await createHandler({ App, routes })(new Request('http://localhost/admin/users'))
    const body = await res.text()
    expect(res.status).toBe(404)
    expect(body).toContain('ADMIN-NF-MARKER')
  })

  test("a global beforeEach notFound() (renderPage, SSG prerender, zero dev): { kind: 'guardNotFound' }, no loader", async () => {
    const { routes, loaders } = tree('admin layout guard', false)
    delete (routes[0]!.children![0]!.children![0]! as { beforeEnter?: unknown }).beforeEnter
    const page = renderPage(App, () => createRouter({ routes, url: '/admin/users', mode: 'history', beforeEach: [deny] }), '/admin/users')
    expect((await page).kind).toBe('guardNotFound')
    expect(loaders).toEqual([])
  })
})

// Review round 6: the bare 404 is decided by WHERE `notFound()` was caught.
// Only the PRELOAD step (the initial navigation's guards and route
// middleware) answers it; a route COMPONENT that throws `notFound()` outside a
// NotFoundBoundary is an ordinary render failure, as on main.
describe('a component notFound() is a render failure, not the guard bare 404', () => {
  const Throws: ComponentFn = () => notFound()
  for (const mode of ['string', 'stream'] as const) {
    test(`${mode}: a component throwing notFound() fails as on main, never the guard 404`, async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        const seen: Array<{ phase: string }> = []
        const handler = createHandler({
          App,
          mode,
          routes: [
            { path: '/', component: Home },
            { path: '/page', component: Throws },
          ],
          onError: (_e, info) => void seen.push({ phase: info.phase }),
        })
        const res = await handler(new Request('http://localhost/page'))
        const body = await res.text()
        expect(body).not.toBe('Not Found')
        expect(res.headers.get('Cache-Control')).not.toBe('private, no-store')
        // As on main: string mode answers 500 through onError; stream mode
        // has already sent the shell (200) and marks the failure in-stream.
        if (mode === 'string') {
          expect(res.status).toBe(500)
          expect(seen.map((x) => x.phase)).toEqual(['render'])
        } else {
          expect(res.status).toBe(200)
        }
      } finally {
        error.mockRestore()
      }
    })

    test(`${mode}: a guard throwing notFound() is the bare 404`, async () => {
      const handler = createHandler({
        App,
        mode,
        routes: [
          { path: '/', component: Home },
          { path: '/page', component: Home, beforeEnter: () => notFound() },
        ],
      })
      const res = await handler(new Request('http://localhost/page'))
      expect([res.status, await res.text(), res.headers.get('Cache-Control')]).toEqual([404, 'Not Found', 'private, no-store'])
    })
  }

  test("renderPage answers { kind: 'guardNotFound' } for a guard, and rejects for a component", async () => {
    const guarded = await renderPage(
      App,
      () => createRouter({ routes: [{ path: '/', component: Home }, { path: '/p', component: Home, beforeEnter: () => notFound() }], url: '/p', mode: 'history' }),
      '/p',
    )
    expect(guarded.kind).toBe('guardNotFound')
    const rendered = renderPage(
      App,
      () => createRouter({ routes: [{ path: '/', component: Home }, { path: '/p', component: Throws }], url: '/p', mode: 'history' }),
      '/p',
    )
    await expect(rendered).rejects.toSatisfy(isNotFoundError)
  })
})
