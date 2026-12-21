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

// What the denying guard (or anything below the denier) wrote to a store must
// not reach the page: it cannot be told from what the layouts above wrote, so
// a guard's not-found page sends no store state at all (MF3). FAKE registry
// entries, as `stream-transfer.test.ts`.
describe("a guard's not-found page sends no store state", () => {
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
    test(`${mode}: the page renders, no transfer script, no store state`, async () => {
      const html = await (await createHandler({ App, routes, mode })(new Request('http://localhost/p/7'))).text()
      expect(html).toContain('NF')
      expect(html).not.toContain('PROJECT-SECRET')
      expect(html).not.toContain('LAYOUT-STATE')
      expect(html).not.toContain('__PYREON_TRANSFER__')
      // An approved page still sends it (the rule is about the guard's page only).
      const open = await (await createHandler({ App, routes, mode })(new Request('http://localhost/open'))).text()
      expect(open).toContain('LAYOUT-STATE')
    })
  }
})
