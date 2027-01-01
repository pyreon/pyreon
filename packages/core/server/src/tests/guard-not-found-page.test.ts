import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { _provideTransfer, type TransferPart } from '@pyreon/reactivity/internal'
import { createRouter, notFound, RouterView } from '@pyreon/router'
import type { RouteRecord } from '@pyreon/router'
import { guardNotFoundPages } from '@pyreon/router/guard-not-found'
import { renderPage } from '../render-page'
import { createHandler } from '../handler'
import { App, denyOnlyInBrowser, ran, routes, SERVER, teamAlone, teamInBrowser, teamRoutes } from './guard-not-found-page.fixture'

// #5114: a guard's `notFound()` renders the app's not-found page inside the
// layouts above the denier, through the real handler. The HTML and blob
// pinned in the fixture (which the Chromium test hydrates) are exactly these.
async function answer(
  url: string,
  mode: 'string' | 'stream' = 'string',
  of = routes,
): Promise<{ status: number; html: string; blob: unknown; cache: string | null }> {
  ran.length = 0
  const res = await createHandler({ App, routes: of, mode })(new Request(`http://localhost${url}`))
  const body = await res.text()
  const html = /<div id="app">([\s\S]*?)<\/div>\s*<script/.exec(body)?.[1] ?? ''
  const blob = /window\.__PYREON_LOADER_DATA__\s*=\s*(\{[\s\S]*?\});?<\/script>/.exec(body)?.[1]

  return { status: res.status, html, blob: blob ? JSON.parse(blob) : undefined, cache: res.headers.get('Cache-Control') }
}

describe("createHandler: a guard's notFound() page (#5114)", () => {
  afterEach(() => denyOnlyInBrowser(false))

  test("404 with the root layout's not-found page; nothing of the denied group renders or loads", async () => {
    const a = await answer('/dash')
    expect(a.status).toBe(404)
    expect(a.html).toBe(SERVER.dash.html)
    expect(a.blob).toEqual(SERVER.dash.blob)
    expect(ran).toEqual(['root-loader', 'root'])
  })

  test.each(['/board', '/unknown'])("a group with its own not-found page refuses %s: the root layout's page", async (url) => {
    const a = await answer(url, 'string', teamRoutes)
    expect(a.status).toBe(404)
    expect(a.html).toBe(SERVER.board.html)
    expect(a.blob).toEqual(SERVER.board.blob)
    expect(ran).toEqual(['root-loader', 'root'])
  })

  test('a group that lets the visitor on the server: its own page, as pinned', async () => {
    for (const of of [teamInBrowser, teamAlone]) {
      const a = await answer('/unknown', 'string', of)
      expect([a.status, a.html, a.blob]).toEqual([404, SERVER.unknown.html, SERVER.unknown.blob])
    }
  })

  test('a group that says false: 403, also for an address without a page', async () => {
    const [root] = teamRoutes as [RouteRecord]
    const closed = [{ ...root, children: root.children!.map((team) => ({ ...team, beforeEnter: () => false })) }]
    for (const url of ['/board', '/unknown']) expect((await answer(url, 'string', closed)).status).toBe(403)
  })

  test('/home renders as pinned (where the browser navigations start)', async () => {
    const a = await answer('/home')
    expect(a.status).toBe(200)
    expect(a.html).toBe(SERVER.home.html)
    expect(a.blob).toEqual(SERVER.home.blob)
  })

  test('no not-found page above the denier (/bare/x): the bare 404', async () => {
    ran.length = 0
    const res = await createHandler({ App, routes })(new Request('http://localhost/bare/x'))
    expect(res.status).toBe(404)
    expect(await res.text()).toBe('Not Found')
    expect(ran).toEqual([])
  })

  test("a deeper layout's page: /shop's, inside /shop", async () => {
    const a = await answer('/shop/item')
    expect(a.status).toBe(404)
    expect(a.html).toBe(SERVER.shopItem.html)
    expect(a.blob).toEqual(SERVER.shopItem.blob)
    expect(ran).not.toContain('item')
  })

  test('a guard that denies only in the browser: the server renders the real page', async () => {
    denyOnlyInBrowser(true)
    const a = await answer('/dash')
    expect(a.status).toBe(200)
    expect(a.html).toBe(SERVER.dashBrowserOnly.html)
    expect(a.blob).toEqual(SERVER.dashBrowserOnly.blob)
    // The guard was asked for this visitor and let the page through.
    expect(a.cache).toBe('private, no-cache')
  })

  // A guard decided the page for this visitor: like the bare 404, no shared
  // cache may store it (another visitor's guard may approve the route).
  for (const mode of ['string', 'stream'] as const) {
    test(`the not-found page is private, no-store (${mode})`, async () => {
      for (const url of ['/dash', '/shop/item']) {
        const a = await answer(url, mode)
        expect(a.status).toBe(404)
        expect(a.cache).toBe('private, no-store')
      }
    })
  }
})

// A denied navigation is ONE run (#5114): every step runs at most once, and
// the page renders and sends the request's state as it stands at the denial,
// the denier's writes included ("what a guard writes before it denies is part
// of the page it denies to"). The denied route's LOADERS never run. FAKE
// registry entries, as `stream-transfer.test.ts`; real stores, and the
// hydration in Chromium, are `@pyreon/store`'s `guard-page-store` tests.
describe("a guard's not-found page: one run, the state as it stands at the denial", () => {
  const SSR = Symbol.for('pyreon.ssr')
  const stores = (): Map<string, unknown> => {
    const resolve = (globalThis as { __PYREON_REQUEST_REGISTRY__?: (n: string) => Map<string, unknown> | undefined })
      .__PYREON_REQUEST_REGISTRY__

    return resolve!('store')!
  }
  // What `@pyreon/store` registers when it loads.
  _provideTransfer('store', () => stores() as Map<string, TransferPart>)
  const put = (id: string, state: Record<string, unknown>): void => void stores().set(id, { state, [SSR]: true })
  const Layout: ComponentFn = () => (put('layout', { shown: 'LAYOUT-STATE' }), h('div', null, h(RouterView, null)))
  let runs: Record<string, number> = {}
  const count = (name: string): void => {
    runs[name] = (runs[name] ?? 0) + 1
  }
  const routes = [
    {
      path: '/',
      component: Layout,
      notFoundComponent: () => h('p', null, 'NF'),
      middleware: () => count('root.mw'),
      beforeEnter: () => (count('root.enter'), true),
      children: [
        {
          path: 'p/:id',
          component: () => h('p', null, 'project'),
          loader: async () => (count('project.loader'), 'PROJECT-LOADER-DATA'),
          beforeEnter: (to: { params: Record<string, string> }) => {
            count('denier')
            put('project', { id: to.params.id, wrote: 'DENIER-WROTE' })
            return notFound()
          },
        },
        { path: 'open', component: () => h('p', null, 'open') },
      ],
    },
  ]
  const App: ComponentFn = () => h(RouterView, null)

  for (const mode of ['string', 'stream'] as const) {
    test(`${mode}: each step once, the denier's writes go out with the page, no loader of the denied route`, async () => {
      runs = {}
      const handler = createHandler({ App, routes, mode })
      const res = await handler(new Request('http://localhost/p/7'))
      const html = await res.text()
      expect(res.status).toBe(404)
      expect(res.headers.get('Cache-Control')).toBe('private, no-store')
      expect(runs).toEqual({ 'root.mw': 1, 'root.enter': 1, denier: 1 })
      expect(html).toContain('NF')
      expect(html).toContain('__PYREON_TRANSFER__')
      expect(html).toContain('LAYOUT-STATE')
      expect(html).toContain('DENIER-WROTE')
      expect(html).not.toContain('PROJECT-LOADER-DATA')
    })
  }
})

// renderPage (zero's dev server and SSG path, a custom host): a global guard
// that denies runs once, the ones after it once for the page (the reviewer's
// MF2: a guard ran twice).
test("renderPage: a global guard's denial runs each global guard once", async () => {
  const runs: string[] = []
  const router = createRouter({
    routes: [
      // A layout-less not-found page: a global guard has no layout above it.
      { path: '/x', component: () => h('p', null, 'x') },
      { path: '/', component: () => h('p', null, 'home'), notFoundComponent: () => h('p', null, 'NF') },
    ],
    url: '/x',
    mode: 'history',
    guardNotFound: guardNotFoundPages(),
  })
  router.beforeEach((to) => {
    runs.push(`g0${to.isNotFound === true ? '*' : ''}`)
    if (to.isNotFound !== true) notFound()
    return true
  })
  router.beforeEach((to) => (runs.push(`g1${to.isNotFound === true ? '*' : ''}`), true))
  router.beforeEach((to) => (runs.push(`g2${to.isNotFound === true ? '*' : ''}`), true))
  const result = await renderPage(() => h(RouterView, null), router, '/x')
  expect(result.kind).toBe('html')
  expect(runs).toEqual(['g0', 'g1*', 'g2*'])
})

// The layout of the not-found page refuses first: its answer is the request's
// (#5372). The page inside it is not asked, so nothing renders its not-found
// page, never a blank 200. One that THROWS is the request's error, as on any
// route: a 500, never a silent 404.
describe('the layout of the not-found page refuses: its answer, and no step of the page in it', () => {
  const sleep = (): Promise<void> => new Promise((r) => setTimeout(r, 1))
  const denies = vi.fn(() => {
    throw notFound()
  })
  afterEach(() => denies.mockClear())
  const refusals: Record<string, () => boolean | Promise<boolean>> = {
    'returns false': () => false,
    'resolves false': async () => (await sleep(), false),
    'throws an Error': () => {
      throw new Error('guard failed')
    },
    'rejects with an Error': async () => {
      await sleep()
      throw new Error('guard failed')
    },
  }
  const App: ComponentFn = () => h(RouterView, null)
  /** `/app` (its not-found page, guarded by `refuse`) > `p/:id`, whose middleware denies. */
  const appRoutes = (refuse: () => boolean | Promise<boolean>) => [
    {
      path: '/app',
      component: () => h('section', { id: 'app-layout' }, h(RouterView, null)),
      notFoundComponent: () => h('p', null, 'APP-NF'),
      beforeEnter: refuse,
      children: [
        {
          path: 'p/:id',
          component: () => h('p', null, 'project'),
          middleware: denies,
        },
      ],
    },
  ]

  for (const [what, refuse] of Object.entries(refusals)) {
    for (const mode of ['string', 'stream'] as const) {
      const threw = what.includes('Error')
      test(`its layout's beforeEnter ${what} (${mode}): ${threw ? '500, the error' : '403, private'}`, async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        const res = await createHandler({ App, routes: appRoutes(refuse), mode })(new Request('http://localhost/app/p/1'))
        expect(res.status).toBe(threw ? 500 : 403)
        expect(denies).not.toHaveBeenCalled()
        if (!threw) expect(res.headers.get('Cache-Control')).toBe('private, no-store')
        const body = await res.text()
        expect(body).not.toContain('APP-NF')
        expect(body).not.toContain('app-layout')
        warn.mockRestore()
        error.mockRestore()
      })
    }
  }
})
