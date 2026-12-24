/**
 * Production-truth specs shared by ssr-node and isr-node (audit A1). They run
 * against the BUILT node server, whose stderr the config redirects to
 * `PYREON_E2E_SERVER_STDERR`.
 */
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

function serverStderr(): string {
  const path = process.env.PYREON_E2E_SERVER_STDERR
  // Fail closed: a missing log would make "nothing was logged" unfalsifiable.
  if (!path) throw new Error('PYREON_E2E_SERVER_STDERR is not set by the playwright config')
  return readFileSync(path, 'utf-8')
}

export function productionTruthSpecs(): void {
  test('a throwing loader answers 500 and is LOGGED with [Pyreon] and the path', async ({ page }) => {
    const res = await page.request.get('/boom')
    expect(res.status()).toBe(500)
    // The client sees a generic body — never the error message.
    expect(await res.text()).not.toContain('BOOM_PROBE_loader_failed')
    await expect
      .poll(() => serverStderr(), { timeout: 5000 })
      .toMatch(/\[Pyreon\][^\n]*\/boom[\s\S]*BOOM_PROBE_loader_failed/)
  })

  // #5102: a guard that THROWS on the server fails closed — the page and the
  // single-fetch data endpoint answer 500, and the HTML source carries neither
  // the guarded markup nor its server loader's data.
  test('a guard that throws on the server answers 500 without the page or its data', async ({ page }) => {
    for (const path of ['/guard-throws', '/guard-throws?x=1', '/_pyreon/data?path=/guard-throws']) {
      const res = await page.request.get(path)
      expect(res.status(), path).toBe(500)
      expect(res.headers()['cache-control'], path).toBe('private, no-store')
      const body = await res.text()
      expect(body, path).not.toContain('GUARD_PAGE_SENTINEL_r8n3')
      expect(body, path).not.toContain('GUARD_DATA_SENTINEL_w2c5')
      expect(body, path).not.toContain('GUARD_PROBE_auth_service_down')
    }
    await expect
      .poll(() => serverStderr(), { timeout: 5000 })
      .toMatch(/\[Pyreon\][^\n]*\/guard-throws[\s\S]*GUARD_PROBE_auth_service_down/)
  })

  guardNotFoundPageSpecs()

  test('app middleware 401s a server-action POST before the handler runs', async ({ page }) => {
    // Loading the page evaluates the action's module on the server (actions
    // register lazily) and gives us the real browser POST.
    await page.goto('/action-probe')
    const denied = page.waitForResponse((r) => r.url().includes('/_zero/actions/'))
    await page.getByTestId('action-probe').click()
    const res = await denied
    expect(res.status()).toBe(401)
    expect(await res.text()).not.toContain('ACTION_HANDLER_SENTINEL_z3k8')

    // With the credential the same action runs — the 401 came from the
    // middleware, not from a broken endpoint.
    await page.setExtraHTTPHeaders({ 'x-demo-auth': 'let-me-in' })
    const allowed = page.waitForResponse((r) => r.url().includes('/_zero/actions/'))
    await page.getByTestId('action-probe').click()
    const ok = await allowed
    expect(ok.status()).toBe(200)
    // The in-page call sends `X-Zero-Action: 1`, so the endpoint answers with
    // the marked envelope every framework caller reads.
    expect(ok.request().headers()['x-zero-action']).toBe('1')
    expect(ok.headers()['x-zero-action-answer']).toBe('1')
    expect(await ok.json()).toEqual({ kind: 'data', status: 200, data: { secret: 'ACTION_HANDLER_SENTINEL_z3k8' } })

    // A client without the header (curl, another service) still gets the
    // handler's value as plain JSON, unmarked. Same origin as the page, so the
    // CSRF origin check admits it; the credential admits it past the middleware.
    const plain = await page.request.post(ok.url(), {
      headers: {
        'x-demo-auth': 'let-me-in',
        origin: new URL(page.url()).origin,
        'content-type': ok.request().headers()['content-type'] ?? 'application/json',
      },
      data: ok.request().postData() ?? '[]',
    })
    expect(plain.status()).toBe(200)
    expect(plain.headers()['x-zero-action-answer']).toBeUndefined()
    expect(await plain.json()).toEqual({ secret: 'ACTION_HANDLER_SENTINEL_z3k8' })
  })

  test('middleware and the router see the same path', async ({ page }) => {
    await page.goto('/action-probe')
    const { origin } = new URL(page.url())

    // One path for each page: another spelling is redirected to it.
    for (const path of ['//action-probe?a=1', '/action%2Dprobe?a=1']) {
      const res = await page.request.get(origin + path, { maxRedirects: 0 })
      expect([res.status(), res.headers()['location']], path).toEqual([308, '/action-probe?a=1'])
    }

    // A rule on a page's path holds for the page and for the action it declares.
    const headers = { 'x-demo-auth': 'let-me-in', 'x-page-rule': 'deny' }
    expect((await page.request.get('/action-probe', { headers })).status()).toBe(403)
    expect((await page.request.get('/about', { headers })).status()).toBe(200)
    await page.setExtraHTTPHeaders(headers)
    const refused = page.waitForResponse((r) => r.url().includes('/_zero/actions/'))
    await page.getByTestId('action-probe').click()
    const res = await refused
    expect(res.status()).toBe(403)
    expect(await res.text()).not.toContain('ACTION_HANDLER_SENTINEL_z3k8')
  })
}

/** #5114: a guard's `notFound()` page (server render, client navigation, hydration). */
function guardNotFoundPageSpecs(): void {
  // #5114: a page guard that throws notFound() renders the app's not-found
  // page inside the layouts ABOVE the denier (here the root layout and its
  // `_404`), status 404. Nothing of the denied page renders and its loader
  // does not run; the data endpoint answers 404 with the page it chose.
  test("a guard that throws notFound() on the server renders the app's not-found page inside the layouts above it", async ({ page }) => {
    const res = await page.request.get('/guard-not-found')
    expect(res.status()).toBe(404)
    // A guard decided the page for this visitor: no shared cache stores it.
    expect(res.headers()['cache-control']).toBe('private, no-store')
    const body = await res.text()
    expect(body).toContain('data-testid="not-found-page"')
    expect(body).toContain('id="layout"')
    expect(body).not.toContain('GUARD_NF_PAGE_SENTINEL_h3d7')
    expect(body).not.toContain('GUARD_NF_DATA_SENTINEL_k5p9')
    // The path the page was looked up for (the browser looks it up the same way).
    expect(body).toContain('"__pyreonNotFound":"/"')
    const data = await page.request.get('/_pyreon/data?path=/guard-not-found')
    expect(data.status()).toBe(404)
    const json = (await data.json()) as Record<string, unknown>
    expect(json).toMatchObject({ error: 'not found', at: '/' })
    expect(JSON.stringify(json)).not.toContain('GUARD_NF_DATA_SENTINEL_k5p9')
  })

  /** Document requests of the main frame, by pathname (`framenavigated` also fires for same-document history writes). */
  function documentLoads(page: import('@playwright/test').Page): string[] {
    const loads: string[] = []
    page.on('request', (r) => {
      if (r.isNavigationRequest() && r.frame() === page.mainFrame()) loads.push(new URL(r.url()).pathname)
    })

    return loads
  }

  // #5114: a client navigation to a denied route renders the not-found page
  // in place: no document load, the URL moves (one history entry), and Back
  // returns.
  test("a guard's notFound() on a client navigation renders the not-found page in place, no document load", async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    const loads = documentLoads(page)
    await page.goto('/gate-nav-probe')
    // A marker on window survives a client navigation, not a document load.
    await page.evaluate(() => {
      ;(window as unknown as { __clientNav?: number }).__clientNav = 1
    })
    const historyBefore = await page.evaluate(() => history.length)
    await page.getByTestId('nav-guard-not-found').click()
    await expect(page).toHaveURL(/\/guard-not-found$/)
    await expect(page.getByTestId('not-found-page')).toBeVisible()
    await expect(page.locator('#layout')).toHaveCount(1)
    await expect(page.locator('body')).not.toContainText('GUARD_NF_PAGE_SENTINEL_h3d7')
    await expect(page.locator('body')).not.toContainText('GUARD_NF_DATA_SENTINEL_k5p9')
    await page.waitForLoadState('networkidle')
    expect(await page.evaluate(() => (window as unknown as { __clientNav?: number }).__clientNav)).toBe(1)
    expect(loads.filter((p) => p === '/guard-not-found')).toEqual([])
    expect(await page.evaluate(() => history.length)).toBe(historyBefore + 1)
    await page.goBack()
    await expect(page).toHaveURL(/\/gate-nav-probe$/)
    await expect(page.getByTestId('nav-guard-not-found')).toBeVisible()
    // The data request's 404 logs a resource error by design; only real errors count.
    expect(errors.filter((e) => !/404/.test(e))).toEqual([])
  })

  // #5114: a guard that denies only in the browser. The browser's guard
  // decides there as on any navigation: its not-found page, in place.
  test('a guard that denies only in the browser: its not-found page in place, no document load', async ({ page }) => {
    const loads = documentLoads(page)
    await page.goto('/gate-nav-probe')
    await page.getByTestId('nav-guard-not-found-client').click()
    await expect(page).toHaveURL(/\/guard-not-found-client$/)
    await expect(page.getByTestId('not-found-page')).toBeVisible()
    await page.waitForLoadState('networkidle')
    await expect(page.getByTestId('guard-nf-client-page')).toHaveCount(0)
    expect(loads.filter((p) => p === '/guard-not-found-client')).toEqual([])
  })
}
