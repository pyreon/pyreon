import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { notFound, RouterView } from '@pyreon/router'
import { createHandler } from '../handler'
import { App, denyOnlyInBrowser, ran, routes, SERVER } from './guard-not-found-page.fixture'

// #5114: a guard's `notFound()` renders the app's not-found page inside the
// layouts above the denier, through the real handler. The HTML and blob
// pinned in the fixture (which the Chromium test hydrates) are exactly these.
async function answer(
  url: string,
  mode: 'string' | 'stream' = 'string',
): Promise<{ status: number; html: string; blob: unknown; cache: string | null }> {
  ran.length = 0
  const res = await createHandler({ App, routes, mode })(new Request(`http://localhost${url}`))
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
    expect(a.cache).toBeNull()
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

// What the denying guard (or the middleware before it) wrote to a store must
// not reach the page. The request's stores start over at the denial
// (`guardNotFoundPages()`'s default `onDenial`), before the page's chain
// (run again), loaders and render, so the page
// sends the state its own approved chain wrote, as any page does. FAKE
// registry entries, as `stream-transfer.test.ts`; real stores, and the
// hydration in Chromium, are `@pyreon/store`'s `guard-page-store` tests.
describe("a guard's not-found page: the request's stores start over at the denial", () => {
  const SSR = Symbol.for('pyreon.ssr')
  const put = (id: string, state: Record<string, unknown>): void => {
    const resolve = (globalThis as { __PYREON_REQUEST_REGISTRY__?: (n: string) => Map<string, unknown> | undefined })
      .__PYREON_REQUEST_REGISTRY__
    resolve!('store')!.set(id, { state, [SSR]: true })
  }
  const Layout: ComponentFn = () => (put('layout', { shown: 'LAYOUT-STATE' }), h('div', null, h(RouterView, null)))
  const routes = [
    {
      path: '/',
      component: Layout,
      notFoundComponent: () => h('p', null, 'NF'),
      children: [
        {
          path: 'p/:id',
          component: () => h('p', null, 'project'),
          beforeEnter: (to: { params: Record<string, string> }) => {
            put('project', { id: to.params.id, secret: 'PROJECT-SECRET' })
            return notFound()
          },
        },
        { path: 'open', component: () => h('p', null, 'open') },
      ],
    },
  ]
  const App: ComponentFn = () => h(RouterView, null)

  for (const mode of ['string', 'stream'] as const) {
    test(`${mode}: the denying guard's writes are gone; the layout's go out with the page`, async () => {
      const html = await (await createHandler({ App, routes, mode })(new Request('http://localhost/p/7'))).text()
      expect(html).toContain('NF')
      expect(html).not.toContain('PROJECT-SECRET')
      expect(html).toContain('__PYREON_TRANSFER__')
      expect(html).toContain('LAYOUT-STATE')
    })
  }
})

// The not-found page's OWN guards refuse it with a cancel (sync or async;
// here a layout's `beforeEnter`, the global guards are in the router's
// tests): the denial stays bare, the same 404 as a router without the option,
// never a blank 200. One that THROWS is the request's error, as on any route:
// a 500, never a silent 404.
describe("the not-found page's own guards refuse it: the denier's bare 404", () => {
  const sleep = (): Promise<void> => new Promise((r) => setTimeout(r, 1))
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
          middleware: () => {
            throw notFound()
          },
        },
      ],
    },
  ]

  for (const [what, refuse] of Object.entries(refusals)) {
    for (const mode of ['string', 'stream'] as const) {
      const threw = what.includes('Error')
      test(`its layout's beforeEnter ${what} (${mode}): ${threw ? '500, the error' : '404, bare, private'}`, async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        const res = await createHandler({ App, routes: appRoutes(refuse), mode })(new Request('http://localhost/app/p/1'))
        expect(res.status).toBe(threw ? 500 : 404)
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
