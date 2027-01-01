import { expect, test } from '@playwright/test'

/**
 * Edge deploy artifacts, served by their REAL runtimes — see
 * `e2e-configs/edge-runtimes.config.ts`. One Playwright project per runtime;
 * every spec runs against every runtime.
 *
 * Content is asserted on the RAW HTTP response (`request.get`, no JS):
 * hydration re-renders the page client-side, so a DOM assertion passes even
 * when the server sent an empty shell.
 */

/** What `/api/runtime` must report per project — proof the request really ran there. */
const EXPECTED_RUNTIME: Record<string, string> = {
  deno: 'deno',
  netlify: 'deno',
  vercel: 'edge-runtime',
  cloudflare: 'workerd',
}

test.describe('edge runtime deploy artifact', () => {
  test('the API route executes inside the expected runtime', async ({ request }, info) => {
    const res = await request.get('/api/runtime')
    expect(res.status()).toBe(200)
    expect(await res.json()).toEqual({ runtime: EXPECTED_RUNTIME[info.project.name], path: '/api/runtime' })
  })

  test('an API route accepts a POST body', async ({ request }) => {
    const res = await request.post('/api/runtime', { data: { echo: 'edge-post' } })
    expect(res.status()).toBe(201)
    expect(await res.json()).toEqual({ echo: 'edge-post' })
  })

  test('GET / is server-rendered with the BUILT client entry', async ({ request }) => {
    const res = await request.get('/')
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toContain('text/html')
    const html = await res.text()
    expect(html).toContain('EDGE_HOME_SENTINEL')
    // No filesystem on the edge: the built template (hashed entry) must be
    // inlined. Without it the page ships the DEV entry and never hydrates.
    expect(html).toMatch(/<script type="module"[^>]*src="\/assets\/index-[\w-]+\.js"/)
    expect(html).not.toContain('/src/entry-client')
    expect(html).not.toContain('<!--pyreon-app-->')
  })

  test('a loader route renders its data and embeds it for hydration', async ({ request }) => {
    const html = await (await request.get('/posts/1')).text()
    expect(html).toContain('<h1 data-testid="post-title">EDGE_POST_ONE</h1>')
    expect(html).toContain('window.__PYREON_LOADER_DATA__={"/posts/:id":{"id":1,"title":"EDGE_POST_ONE"}}')
  })

  test('a prerendered page comes from its file: its loader ran in the build', async ({ request }) => {
    const idOf = async (path: string) => /data-testid="built-id">([\w-]{36})</.exec(await (await request.get(path)).text())?.[1]
    const id = await idOf('/built')
    expect(id).toBeDefined()
    expect([await idOf('/built'), await idOf('/built/')]).toEqual([id, id])
  })

  test('a loader redirect() is a real 3xx', async ({ request }) => {
    const res = await request.get('/old-home', { maxRedirects: 0 })
    expect(res.status()).toBe(308)
    expect(res.headers().location).toBe('/posts/2')
  })

  test('a server loader runs in-process for SSR and through the data endpoint', async ({ request }) => {
    const headers = { cookie: 'probe=1' }
    const html = await (await request.get('/secret', { headers })).text()
    expect(html).toContain('<p data-testid="secret-value">EDGE_SERVER_ONLY_SENTINEL</p>')
    expect(html).toContain('<p data-testid="cookie-flag">yes</p>')
    const data = await request.get('/_pyreon/data?path=/secret', { headers })
    expect(data.status()).toBe(200)
    expect(JSON.stringify(await data.json())).toContain('EDGE_SERVER_ONLY_SENTINEL')
  })

  test('route middleware guards the page AND its data endpoint', async ({ request }) => {
    const headers = { 'x-edge-auth': 'deny' }
    expect((await request.get('/secret', { headers })).status()).toBe(401)
    expect((await request.get('/_pyreon/data?path=/secret', { headers })).status()).toBe(401)
  })

  test('an unknown path renders _404 with status 404', async ({ request }) => {
    const res = await request.get('/definitely-not-a-route')
    expect(res.status()).toBe(404)
    expect(await res.text()).toContain('EDGE_NOT_FOUND_SENTINEL')
  })

  test('a throwing loader answers 500 and the runtime keeps serving', async ({ request }) => {
    expect((await request.get('/boom')).status()).toBe(500)
    expect((await request.get('/')).status()).toBe(200)
  })

  // The other three run on a platform that decides this itself.
  test('an error that nothing waits for is reported, and the server goes on', async ({ request }, info) => {
    test.skip(info.project.name !== 'deno', 'only the server that zero writes')
    const lost = await request.delete('/api/runtime')
    expect(await lost.json()).toEqual({ answered: true })
    // It is reported a second later.
    await new Promise((done) => setTimeout(done, 1500))
    expect((await request.get('/api/runtime')).status()).toBe(200)
  })

  test('a streamed route flushes the fallback before the resolved boundary', async ({ request }) => {
    const html = await (await request.get('/stream')).text()
    const fallback = html.indexOf('data-testid="stream-fallback"')
    const resolved = html.indexOf('EDGE_STREAMED_SENTINEL')
    expect(fallback).toBeGreaterThan(-1)
    expect(resolved).toBeGreaterThan(fallback)
    expect(html).toContain('__NS("pyreon-s-0","pyreon-t-0")')
  })

  test('a boundary that fails after its content went out swaps in its fallback', async ({ request, page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    const swapped = async (): Promise<void> => {
      // The partial content is gone, each fallback sits where its range was
      // (a row in the table, a `<g>` in the SVG namespace), and the
      // markup after them survived the swap.
      await expect(page.getByTestId('late-partial')).toHaveCount(0)
      await expect(page.getByTestId('late-svg-partial')).toHaveCount(0)
      await expect(page.locator('table > tbody > tr > td[data-testid="late-fallback"]')).toHaveCount(1)
      // A production build hands the fallback a redacted error, so the
      // server's message stays out of the document.
      await expect(page.getByTestId('late-fallback')).toContainText('EDGE_LATE_FALLBACK')
      await expect(page.getByTestId('late-fallback')).not.toContainText('EDGE_LATE_FAILURE')
      const g = page.getByTestId('late-svg-fallback')
      await expect(g).toHaveText('EDGE_LATE_SVG_FALLBACK')
      expect(await g.evaluate((el) => [el.namespaceURI, el.parentElement?.localName, el.firstElementChild?.namespaceURI])).toEqual([
        'http://www.w3.org/2000/svg',
        'svg',
        'http://www.w3.org/2000/svg',
      ])
      await expect(page.getByTestId('late-after')).toHaveText('EDGE_LATE_AFTER')
    }

    // The server's swap alone: the client entry is blocked, so nothing
    // hydrates and re-renders over what the inline scripts did.
    await page.route('**/assets/*.js', (route) => route.abort())
    await page.goto('/late-fail')
    await swapped()
    expect(await page.locator('script').evaluateAll((els) => els.filter((e) => e.textContent?.includes('pyreon-l:')).length)).toBe(0)
    await expect(page.locator('template')).toHaveCount(0)

    // Then with the client: hydration keeps the swapped document.
    await page.unroute('**/assets/*.js')
    await page.goto('/late-fail')
    await page.waitForLoadState('networkidle')
    await swapped()
    expect(errors).toEqual([])

    // The bytes: the released content went out, then the swap's marker and script.
    const html = await (await request.get('/late-fail')).text()
    expect(html).toContain('EDGE_LATE_PARTIAL')
    expect(html).toMatch(/<!--pyreon-l:\d+--><template>[\s\S]*?<\/template><script[^>]*>\(function\(i,k,s\)\{/)
  })

  test('a file with a space in its name is served as the file', async ({ request }) => {
    const res = await request.get('/two words.txt')
    expect(res.status()).toBe(200)
    expect(await res.text()).toBe('EDGE_TWO_WORDS_SENTINEL\n')
  })

  test('hashed client assets are served as JavaScript', async ({ request }) => {
    const home = await (await request.get('/')).text()
    const entry = home.match(/src="(\/assets\/index-[\w-]+\.js)"/)?.[1]
    expect(entry).toBeDefined()
    const res = await request.get(entry as string)
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toMatch(/javascript/)
    expect(await res.text()).not.toContain('<!doctype html>')
  })

  test('public/ files are served as themselves, not shadowed by SSR', async ({ request }) => {
    // `robots.txt` is on every adapter's hardcoded list; `humans.txt` is not —
    // it stands for every other file a user puts in `public/`.
    for (const [path, body] of [
      ['/robots.txt', 'User-agent: *'],
      ['/humans.txt', 'EDGE_PUBLIC_FILE_SENTINEL'],
    ] as const) {
      const res = await request.get(path)
      expect(res.status(), path).toBe(200)
      const text = await res.text()
      expect(text, path).toContain(body)
      expect(text, path).not.toContain('<!doctype html>')
    }
  })

  test('the page hydrates in a real browser', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    await page.goto('/')
    // The client entry is a (deferred) module + a lazy route chunk; once the
    // network settles, hydration has run and the handlers are live.
    await page.waitForLoadState('networkidle')
    await expect(page.getByTestId('counter-value')).toHaveText('0')
    await page.getByTestId('increment').click()
    await expect(page.getByTestId('counter-value')).toHaveText('1')
    // Client-side navigation runs the loader in the browser.
    await page.getByTestId('nav-post').click()
    await expect(page.getByTestId('post-title')).toHaveText('EDGE_POST_ONE')
    // A server loader on client navigation: single-fetched from /_pyreon/data.
    await page.getByTestId('nav-secret').click()
    await expect(page.getByTestId('secret-value')).toHaveText('EDGE_SERVER_ONLY_SENTINEL')
    expect(errors).toEqual([])
  })
})
