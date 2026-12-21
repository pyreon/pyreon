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
      // The data answer is always `private, no-store` (#5173); the page keeps `no-store`.
      expect(res.headers()['cache-control'], path).toBe(path.startsWith('/_pyreon/data') ? 'private, no-store' : 'no-store')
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
}

/** #5114: a guard's `notFound()` page (server render, client navigation, hydration). */
function guardNotFoundPageSpecs(): void {
  // #5114: a page guard that throws notFound() renders the app's not-found
  // page inside the layouts ABOVE the denier (here the root layout and its
  // `_404`), status 404. Nothing of the denied page renders and its loader
  // does not run; the data endpoint answers a document load.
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
    expect(await data.json()).toEqual({ error: 'not found', document: true })
  })

  // #5114: the browser shows what the server rendered. A client navigation to
  // a denied route loads the document (one history entry, the URL as asked),
  // the not-found page hydrates without navigating again, and Back returns.
  test("a guard's notFound() on a client navigation loads the document and shows the server's not-found page", async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    // Document requests, not `framenavigated`: that also fires for the
    // router's same-document `history.replaceState` on start.
    const loads: string[] = []
    page.on('request', (r) => {
      if (r.isNavigationRequest() && r.frame() === page.mainFrame()) loads.push(new URL(r.url()).pathname)
    })
    await page.goto('/gate-nav-probe')
    // A marker on window survives a client navigation, not a document load.
    await page.evaluate(() => {
      ;(window as unknown as { __clientNav?: number }).__clientNav = 1
    })
    const historyBefore = await page.evaluate(() => history.length)
    await page.getByTestId('nav-guard-not-found').click()
    await expect(page).toHaveURL(/\/guard-not-found$/)
    await expect(page.getByTestId('not-found-page')).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { __clientNav?: number }).__clientNav)).toBeUndefined()
    await expect(page.locator('#layout')).toHaveCount(1)
    await expect(page.locator('body')).not.toContainText('GUARD_NF_PAGE_SENTINEL_h3d7')
    await expect(page.locator('body')).not.toContainText('GUARD_NF_DATA_SENTINEL_k5p9')
    // Hydrated, and it stays: no second load of the URL (no loop).
    await page.waitForLoadState('networkidle')
    expect(loads.filter((p) => p === '/guard-not-found')).toHaveLength(1)
    expect(await page.evaluate(() => history.length)).toBe(historyBefore + 1)
    await page.goBack()
    await expect(page).toHaveURL(/\/gate-nav-probe$/)
    await expect(page.getByTestId('nav-guard-not-found')).toBeVisible()
    // The 404 document load logs a resource error by design; only real errors count.
    expect(errors.filter((e) => !/404/.test(e))).toEqual([])
  })

  // #5114: a guard that denies only in the browser. The document load reaches
  // the server, whose guard lets it through: the server's real page stays.
  test("a guard that denies only in the browser: the server's page wins, no loop", async ({ page }) => {
    // Document requests, not `framenavigated`: that also fires for the
    // router's same-document `history.replaceState` on start.
    const loads: string[] = []
    page.on('request', (r) => {
      if (r.isNavigationRequest() && r.frame() === page.mainFrame()) loads.push(new URL(r.url()).pathname)
    })
    await page.goto('/gate-nav-probe')
    await page.getByTestId('nav-guard-not-found-client').click()
    await expect(page).toHaveURL(/\/guard-not-found-client$/)
    await expect(page.getByTestId('guard-nf-client-page')).toBeVisible()
    await page.waitForLoadState('networkidle')
    await expect(page.getByTestId('guard-nf-client-page')).toBeVisible()
    expect(loads.filter((p) => p === '/guard-not-found-client')).toHaveLength(1)
  })
}
