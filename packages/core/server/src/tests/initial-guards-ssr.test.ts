import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import type { RouteRecord } from '@pyreon/router'
import { createRouter, isNotFoundError, lazy, notFound, RouterView, useLoaderData } from '@pyreon/router'
import { guardNotFoundPages } from '@pyreon/router/guard-not-found'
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
      expect(res.status).toBe(403)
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

// A guard or route middleware that throws notFound() on the server renders
// the app's not-found page ABOVE the denier (#5114): the page a loader's
// notFound() renders (the deepest notFoundComponent, inside its layouts; a
// catch-all is not chosen), looked up for the deepest layout above the denier
// whose not-found chain runs only through layouts above it, else for `/`.
// Status 404, `private, no-store`. Nothing of the denying record or below
// renders: no layout, no not-found page, no meta, no loader. The bare 404
// answers when no such page exists: the root layout denies, a pathless group
// that denies has its own not-found page (it shadows the root one at `/`), a
// global beforeEach denies while the not-found pages sit on layouts.
describe("a guard's notFound() on the server renders the not-found page above the denier (#5114)", () => {
  const Marked = (name: string): ComponentFn => () => h('div', null, `${name}-MARKER `, h(RouterView, null))
  const deny = (): never => notFound()

  type Where = 'root layout guard' | 'group layout guard' | 'admin layout guard' | 'child guard' | 'admin middleware' | 'catch-all present'
  function tree(where: Where, lazyAdmin: boolean, withPages = true) {
    const loaders: string[] = []
    const load = (name: string) => async () => {
      loaders.push(name)
      return { secret: `${name}-LOADER-SECRET` }
    }
    const nf = (marker: string) => (withPages ? { notFoundComponent: () => h('p', null, marker) } : {})
    const admin: RouteRecord = {
      path: 'admin',
      component: lazyAdmin ? lazy(() => Promise.resolve({ default: Marked('ADMIN') })) : Marked('ADMIN'),
      ...nf('ADMIN-NF-MARKER'),
      meta: { title: 'ADMIN SECRET TITLE' },
      loader: load('admin'),
      ...(where === 'admin layout guard' ? { beforeEnter: deny } : {}),
      ...(where === 'admin middleware' ? { middleware: deny } : {}),
      children: [
        {
          path: 'users',
          component: Marked('USERS'),
          ...nf('ADMIN-NF-MARKER'),
          meta: { title: 'USERS SECRET TITLE' },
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
      ...nf('GROUP-NF-MARKER'),
      meta: { title: 'GROUP SECRET TITLE' },
      loader: load('group'),
      ...(where === 'group layout guard' ? { beforeEnter: deny } : {}),
      children: [admin],
    }
    const routes: RouteRecord[] = [
      {
        path: '/',
        component: lazy(() => Promise.resolve({ default: Marked('ROOT') })),
        ...nf('ROOT-NF-MARKER'),
        meta: { title: 'ROOT TITLE' },
        loader: load('root'),
        ...(where === 'root layout guard' ? { beforeEnter: deny } : {}),
        children: [group, ...(where === 'catch-all present' ? [{ path: '(.*)', component: Marked('CATCHALL') }] : [])],
      },
    ]
    if (where === 'catch-all present') admin.beforeEnter = deny

    return { routes, loaders }
  }

  /** What each denier renders: the markers shown, the loaders run, the title; `null`: the bare 404. */
  const expected: Record<Where, { shows: string[]; loaders: string[]; title: string | null } | null> = {
    // Nothing above the root layout: the bare 404.
    'root layout guard': null,
    // The group's own not-found page shadows the root one at `/` (a limit).
    'group layout guard': null,
    'admin layout guard': { shows: ['ROOT', 'GROUP', 'GROUP-NF'], loaders: ['group', 'root'], title: 'GROUP SECRET TITLE' },
    'admin middleware': { shows: ['ROOT', 'GROUP', 'GROUP-NF'], loaders: ['group', 'root'], title: 'GROUP SECRET TITLE' },
    'child guard': { shows: ['ROOT', 'GROUP', 'ADMIN', 'ADMIN-NF'], loaders: ['admin', 'group', 'root'], title: 'ADMIN SECRET TITLE' },
    // A catch-all is not chosen: the page a loader's notFound() renders at `/`.
    'catch-all present': { shows: ['ROOT', 'GROUP', 'GROUP-NF'], loaders: ['group', 'root'], title: 'GROUP SECRET TITLE' },
  }
  const ALL = ['ROOT', 'GROUP', 'ADMIN', 'USERS', 'CATCHALL', 'ROOT-NF', 'GROUP-NF', 'ADMIN-NF']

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
          const body = await res.text()
          const want = expected[where]
          expect(res.status).toBe(404)
          expect(res.headers.get('Cache-Control')).toBe('private, no-store')
          expect(seen).toEqual([])
          if (want === null) {
            expect(body).toBe('Not Found')
            expect(loaders).toEqual([])

            return
          }
          const shown = ALL.filter((m) => body.includes(`${m}-MARKER`))
          expect(shown).toEqual(want.shows)
          expect(loaders.sort()).toEqual(want.loaders)
          // Only the loaders that ran are in the blob, with the chain marker.
          for (const name of ['root', 'group', 'admin', 'users']) {
            expect(body.includes(`${name}-LOADER-SECRET`), name).toBe(want.loaders.includes(name))
          }
          // The path the not-found page was looked up for (the browser looks it up the same way).
          expect(body).toMatch(/"__pyreonNotFound":"\//)
          expect(body).not.toContain('USERS SECRET TITLE')
          if (where !== 'child guard') expect(body).not.toContain('ADMIN SECRET TITLE')
          // Not an error: onError is not called.
          expect(seen).toEqual([])
        })
      }
    }

    test(`an app with no not-found page still answers the bare 404 (${mode})`, async () => {
      const { routes, loaders } = tree('admin layout guard', false, false)
      const res = await createHandler({ App, routes, mode })(new Request('http://localhost/admin/users'))
      expect(res.status).toBe(404)
      expect(await res.text()).toBe('Not Found')
      expect(res.headers.get('Cache-Control')).toBe('private, no-store')
      expect(loaders).toEqual([])
    })
  }

  test('the not-found page carries only the meta above the denier', async () => {
    for (const where of wheres) {
      const want = expected[where]
      if (want === null) continue
      const { routes } = tree(where, false)
      const router = createRouter({ routes, url: '/admin/users', mode: 'history', guardNotFound: guardNotFoundPages() })
      const page = await renderPage(App, router, '/admin/users')
      expect(page.kind, where).toBe('html')
      expect(router.currentRoute().isNotFound, where).toBe(true)
      expect(router.currentRoute().meta.title ?? null, where).toBe(want.title)
    }
  })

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

  test('a global beforeEach notFound() (renderPage, SSG prerender, zero dev) while the not-found pages sit on layouts: the bare 404 (a limit), no loader', async () => {
    const { routes, loaders } = tree('admin layout guard', false)
    delete (routes[0]!.children![0]!.children![0]! as { beforeEnter?: unknown }).beforeEnter
    // zero's dev server and SSG pass the option to the router they render with.
    const page = await renderPage(
      App,
      () => createRouter({ routes, url: '/admin/users', mode: 'history', beforeEach: [deny], guardNotFound: guardNotFoundPages() }),
      '/admin/users',
    )
    expect(page.kind).toBe('guardNotFound')
    expect(loaders).toEqual([])
  })

  test('the workaround for a global guard: deny from the guarded layout, and the page above it renders', async () => {
    const { routes, loaders } = tree('admin layout guard', false)
    const page = await renderPage(
      App,
      () => createRouter({ routes, url: '/admin/users', mode: 'history', guardNotFound: guardNotFoundPages() }),
      '/admin/users',
    )
    if (page.kind !== 'html') throw new Error(`expected a page, got ${page.kind}`)
    expect(page.status).toBe(404)
    expect(page.appHtml).toContain('GROUP-NF-MARKER')
    expect(page.appHtml).not.toMatch(/(ADMIN|USERS)-MARKER/)
    expect(loaders.sort()).toEqual(['group', 'root'])
  })

  test('a custom host whose router has no guardNotFound option keeps the bare 404: { kind: "guardNotFound" }', async () => {
    const { routes, loaders } = tree('admin layout guard', false)
    const page = await renderPage(App, () => createRouter({ routes, url: '/admin/users', mode: 'history' }), '/admin/users')
    expect(page.kind).toBe('guardNotFound')
    expect(loaders).toEqual([])
  })

  test('a global beforeEach notFound() in an app with no not-found page: { kind: "guardNotFound" }', async () => {
    const { routes, loaders } = tree('admin layout guard', false, false)
    delete (routes[0]!.children![0]!.children![0]! as { beforeEnter?: unknown }).beforeEnter
    const page = renderPage(App, () => createRouter({ routes, url: '/admin/users', mode: 'history', beforeEach: [deny] }), '/admin/users')
    expect((await page).kind).toBe('guardNotFound')
    expect(loaders).toEqual([])
  })

  // The probe of #5114: a route group's guard denies; the group has its own
  // not-found page, which shadows the root one at `/` (a documented limit:
  // the bare 404). Moving the page to the root layout (the workaround) renders it.
  test('the issue probe: a denying pathless group with its own not-found page answers the bare 404; the workaround renders the root page', async () => {
    const loaders: string[] = []
    const M = (n: string): ComponentFn => () => h('div', null, `${n} `, h(RouterView, null))
    // A fresh tree each time: the route index is cached per routes array.
    const tree = (groupPage: boolean): RouteRecord[] => [
      {
        path: '/',
        component: M('ROOT LAYOUT'),
        notFoundComponent: () => h('p', null, 'ROOT NF'),
        loader: async () => (loaders.push('root'), { user: 'alice' }),
        children: [
          {
            path: '/',
            component: M('APP GROUP LAYOUT'),
            ...(groupPage ? { notFoundComponent: () => h('p', null, 'APP NF') } : {}),
            meta: { title: 'APP SECRET TITLE' },
            beforeEnter: () => notFound(),
            loader: async () => (loaders.push('app'), { appSecret: 1 }),
            children: [{ path: 'dash', component: M('DASH') }],
          },
          { path: '(.*)', component: M('CATCH-ALL 404') },
        ],
      },
    ]
    const res = await createHandler({ App, routes: tree(true) })(new Request('http://x/dash'))
    expect(res.status).toBe(404)
    expect(await res.text()).toBe('Not Found')
    expect(loaders).toEqual([])
    // The workaround: the not-found page on the root layout only.
    const fixed = await createHandler({ App, routes: tree(false) })(new Request('http://x/dash'))
    const body = await fixed.text()
    expect(fixed.status).toBe(404)
    expect(body).toContain('ROOT LAYOUT')
    expect(body).toContain('ROOT NF')
    expect(body).toContain('alice')
    for (const hidden of ['APP GROUP LAYOUT', 'APP NF', 'appSecret', 'APP SECRET TITLE', 'DASH', 'CATCH-ALL 404']) expect(body).not.toContain(hidden)
    expect(loaders).toEqual(['root'])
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
