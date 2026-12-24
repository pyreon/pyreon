import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

import { waitForHydration } from './hydration-barrier'

/**
 * Real-Chromium runtime gate for the `dashboard` template of
 * `@pyreon/create-zero`. Boots the pre-scaffolded `examples/fixtures/cpa/dash`
 * fixture (the template's default answers, which need no account anywhere)
 * and exercises:
 *
 *   1. The landing page, with the demo login it names
 *   2. Signing in and out: the /login form, the guard of `/app/*`, and the
 *      Back button after signing out
 *   3. Redirects thrown by a loader: their status, a chain of them, and a POST
 *      to a page without an action
 *   4. "Export to PDF" on an invoice
 */

test.describe('cpa-dash — runtime', () => {
  test('marketing landing renders the hero + demo cred hint', async ({ page }) => {
    await page.goto('/')
    // `.first()` for the framework's known dev-SSR layout double-mount
    await expect(page.getByRole('heading', { level: 1 }).first()).toContainText('SaaS in a box')
    // Demo cred hint lives on landing — easy self-serve
    await expect(page.locator('body')).toContainText('demo@example.com')
  })

  test('/login shows form with email + password fields', async ({ page }) => {
    await page.goto('/login')
    await expect(page.getByRole('heading', { level: 1 }).first()).toContainText('Sign in')
    await expect(page.locator('input[type="email"]').first()).toBeVisible()
    await expect(page.locator('input[type="password"]').first()).toBeVisible()
  })

  test('/app/dashboard redirects to /login when no session cookie', async ({ page }) => {
    // Locked in by the loader-side `redirect()` helper from `@pyreon/router`.
    // The `/app/_layout.tsx` loader reads the `sid` cookie from
    // `ctx.request.headers.get('cookie')` (SSR) and `throw redirect('/login')`
    // when missing — converted to a 307 + `Location:` by the SSR handler
    // BEFORE the layout renders, so the no-session path never sees auth-gated
    // HTML. Replaces the prior `onMount + router.push('/login')` workaround,
    // which was unreliable under nested-layout dev SSR + hydration.
    await page.context().clearCookies()
    await page.goto('/app/dashboard')
    await page.waitForURL(/\/login$/, { timeout: 10_000 })
  })

  test('the sign-in page is filled in, and its button signs in', async ({ page }) => {
    // What a new user does first: nothing typed, one click.
    await page.context().clearCookies()
    await page.goto('/login')
    await expect(page.locator('input[type="email"]').first()).toHaveValue('demo@example.com')
    await waitForHydration(page)
    await page.locator('button[type="submit"]').first().click()
    await page.waitForURL(/\/app\/dashboard$/, { timeout: 10_000 })
  })

  test('login with demo credentials → lands on /app/dashboard', async ({ page }) => {
    // Same nested-layout fix unblocks the post-login destination.
    await page.context().clearCookies()
    await page.goto('/login')
    await page.locator('input[type="email"]').first().fill('demo@example.com')
    await page.locator('input[type="password"]').first().fill('demo1234')
    await page.locator('button[type="submit"]').first().click()
    await page.waitForURL(/\/app\/dashboard$/, { timeout: 10_000 })
  })

  test('invoice page renders for known id (after server-side signin)', async ({ page }) => {
    // Locks in the SSR auth-gate end-to-end: sign in via the server-side
    // `/api/signin` endpoint (sets `Set-Cookie: sid=...`), then navigate
    // directly to a deeply-nested auth-gated page. The browser carries the
    // cookie on the next request, the SSR `_layout.tsx` loader reads it,
    // `getSession(sid)` hits the SAME server-side `sessions` Map that
    // `signIn` populated, and the layout renders the page WITHOUT
    // redirecting. Pre-fix the login.tsx form called `signIn()` directly
    // in browser scope — populating only the CSR module's Map — and
    // `page.goto('/app/invoices/inv_1001')` was a fresh SSR request that
    // saw no session and 307'd to /login.
    await page.context().clearCookies()
    await page.goto('/login')
    await page.locator('input[type="email"]').first().fill('demo@example.com')
    await page.locator('input[type="password"]').first().fill('demo1234')
    await page.locator('button[type="submit"]').first().click()
    await page.waitForURL(/\/app\/dashboard$/, { timeout: 10_000 })

    // Direct navigation to a nested auth-gated route — full SSR request,
    // not CSR. The `Set-Cookie` from `/api/signin` carries the session
    // SSR-side, so the layout renders the page instead of redirecting.
    await page.goto('/app/invoices/inv_1001')
    expect(page.url()).toMatch(/inv_1001/)
  })

  test('"Export to PDF" on an invoice gives a PDF file', async ({ page }) => {
    await page.context().clearCookies()
    await page.goto('/login')
    await page.locator('input[type="email"]').first().fill('demo@example.com')
    await page.locator('input[type="password"]').first().fill('demo1234')
    await page.locator('button[type="submit"]').first().click()
    await page.waitForURL(/\/app\/dashboard$/, { timeout: 10_000 })

    await page.goto('/app/invoices/inv_1001')
    await waitForHydration(page)
    // pdfmake and its fonts load on the click, about 3 MB.
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      page.getByRole('button', { name: 'Export to PDF' }).click(),
    ])
    expect(download.suggestedFilename()).toBe('INV-1001.pdf')
    expect(readFileSync(await download.path()).subarray(0, 5).toString('latin1')).toBe('%PDF-')
  })

  test('CSR-side redirect: cleared cookies mid-session redirects on next nav', async ({ page }) => {
    // The SSR-redirect spec above covers initial navigation. This spec
    // covers the CSR loader-runner half of the contract: client-side
    // navigation through `Link` after the session is invalidated
    // mid-session. The `/app/_layout` loader exports a cookie-derived
    // `loaderKey`, so clearing cookies invalidates the cache; the next
    // navigation re-runs the loader → `getSession(undefined)` → null →
    // `redirect('/login')` → CSR navigate flow → `router.replace()`.
    await page.context().clearCookies()
    await page.goto('/login')
    await page.locator('input[type="email"]').first().fill('demo@example.com')
    await page.locator('input[type="password"]').first().fill('demo1234')
    await page.locator('button[type="submit"]').first().click()
    await page.waitForURL(/\/app\/dashboard$/, { timeout: 10_000 })

    // Mid-session: clear cookies (simulates server-side session
    // invalidation / cookie expiry / explicit logout). The next CSR
    // navigation should redirect to /login because the cookie-derived
    // loaderKey flips, the cache misses, and the loader re-runs.
    await page.context().clearCookies()

    // Click a sidebar link → CSR navigation. The /app/_layout loader's
    // cache key changes (no `sid=` cookie now), the cache misses, the
    // loader re-runs CLIENT-side, sees no session, throws redirect.
    await page.locator('a[href="/app/users"]').first().click()
    await page.waitForURL(/\/login$/, { timeout: 10_000 })
  })

  test('after signing out, the Back button asks to sign in again', async ({ page }) => {
    await page.context().clearCookies()
    await page.goto('/login')
    await page.locator('input[type="email"]').first().fill('demo@example.com')
    await page.locator('input[type="password"]').first().fill('demo1234')
    await page.locator('button[type="submit"]').first().click()
    await page.waitForURL(/\/app\/dashboard$/, { timeout: 10_000 })
    // A full page load, so the browser has a document of its own to go back to.
    await page.goto('/app/users')
    await expect(page.getByRole('heading', { level: 1 }).first()).toContainText('Users')

    await page.getByRole('button', { name: 'Sign out' }).first().click()
    await page.waitForURL((url) => url.pathname === '/', { timeout: 10_000 })
    await page.goBack()
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.locator('input[type="password"]').first()).toBeVisible()
  })

  test('redirect(url, 308) preserves the custom permanent-redirect status', async ({ request }) => {
    // Locks in the SSR handler's `info.status` plumbing — the helper
    // carries the user-supplied status all the way to the wire. Default
    // is 307; this fixture (`/redirect-fixtures/permanent`) uses 308
    // (Permanent Redirect, method-preserving). Browsers cache 308s
    // aggressively, so the framework returning the right status is
    // load-bearing for production correctness. Unit tests assert the
    // helper captures the status; this spec asserts the SSR pipeline
    // doesn't collapse it back to the default.
    //
    // `maxRedirects: 0` so we can inspect the redirect itself, not the
    // followed target. Otherwise playwright would land on /login and we'd
    // never see the 308.
    const response = await request.get('/redirect-fixtures/permanent', {
      maxRedirects: 0,
    })
    expect(response.status()).toBe(308)
    expect(response.headers()['location']).toBe('/login')
    // Empty body — clients only need the Location header. Asserts the SSR
    // handler didn't accidentally render layout HTML before the redirect.
    expect(await response.text()).toBe('')
  })

  test('redirect chain (A → B → /login) follows to the final target', async ({ page }) => {
    // Locks in the navigate flow's redirect-depth counter via SSR. Each
    // hop's loader throws redirect() and the SSR pipeline returns 307 +
    // Location for each. The browser follows the chain (or an HTTP client
    // does, up to its redirect cap) and lands on the final target.
    //
    // Uses `page.goto` (not `request.get`) so the BROWSER follows the
    // chain — same as a real user navigating from a link. The intermediate
    // hops never paint; only /login HTML hits the screen.
    await page.context().clearCookies()
    await page.goto('/redirect-fixtures/chain-a')
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { level: 1 }).first()).toContainText('Sign in')
  })

  test('a 308 loader redirect keeps its status; a POST to the page is 405 like production', async ({ request }) => {
    // GET: the framework must return the redirect's OWN status (308, not
    // the 307 default) — method preservation across the hop is then the
    // browser's HTTP-spec responsibility.
    const getResponse = await request.get('/redirect-fixtures/permanent', {
      maxRedirects: 0,
    })
    expect(getResponse.status()).toBe(308)
    expect(getResponse.headers()['location']).toBe('/login')

    // POST: this route exports no `action`, so a POST is not a page render.
    // Production's handler answers 405 + Allow before any loader runs, and
    // dev runs the same pipeline (`pageMethodResponse`). This spec used to
    // assert the POST ALSO rendered the loader's 308 — a shape only the dev
    // server ever produced, so it encoded dev/production divergence.
    const postResponse = await request.post('/redirect-fixtures/permanent', {
      maxRedirects: 0,
      data: 'x=1',
    })
    expect(postResponse.status()).toBe(405)
    expect(postResponse.headers()['allow']).toBe('GET, HEAD, OPTIONS')
  })
})
