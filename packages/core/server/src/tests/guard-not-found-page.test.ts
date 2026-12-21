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
