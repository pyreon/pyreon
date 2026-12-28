import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { waitForHydration } from './hydration-barrier'

/**
 * Route gates in the dev server, in the form the docs show:
 * `export const middleware = requireUser({ redirectTo: '…' })` in a layout
 * (`members/_layout.tsx`) and in a page (`account.tsx`).
 *
 * The dev server sends route files whole, and a layout is in every page's route
 * table. When the browser's copy still held the gate's import, it loaded server
 * code that imports `node:async_hooks`, and no page of the app hydrated.
 *
 * Runs against the packages' source and against their built `lib/`
 * (`e2e-configs/zero-hmr.config.ts`).
 */

// Playwright runs with cwd = the config's directory (the worktree root).
const LAYOUT = resolve(process.cwd(), 'examples/fixtures/ssr-showcase/src/routes/members/_layout.tsx')
const GATE = "requireUser({ redirectTo: '/about' })"

/** Everything a page logs as an error or loads of the server's code. */
function watch(page: Page): { errors: string[]; serverModules: string[] } {
  const errors: string[] = []
  const serverModules: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('request', (r) => {
    if (/runtime-server|browser-external/.test(r.url())) serverModules.push(r.url())
  })

  return { errors, serverModules }
}

/** Tell Vite about an edit: on the CI runner its watcher does not see one. */
const touch = (page: Page, file: string) => page.request.post(`/__pyreon_hmr_touch__?f=${encodeURIComponent(file)}`)

test('a page of an app with a layout gate hydrates and loads no server code', async ({ page }) => {
  const { errors, serverModules } = watch(page)
  await page.goto('/')
  await waitForHydration(page)
  await page.getByTestId('increment').click()
  await expect(page.getByTestId('counter-value')).toHaveText('1')
  expect(serverModules).toEqual([])
  expect(errors).toEqual([])

  const layout = await page.request.get('/src/routes/members/_layout.tsx')
  const code = await layout.text()
  expect(code).toContain('members-layout')
  expect(code.replace(/\/\/# sourceMappingURL=.*/, '')).not.toContain('requireUser')
})

test('the gates hold: a visitor without a session goes to /about', async ({ page }) => {
  for (const path of ['/members?tab=1', '/account']) {
    const answer = await page.request.get(path, { maxRedirects: 0 })
    expect(answer.status()).toBe(302)
    expect(answer.headers().location).toBe(`/about?next=${encodeURIComponent(path)}`)
  }
  await page.goto('/gate-nav-probe')
  await waitForHydration(page)
  await page.getByTestId('nav-members').click()
  await expect(page).toHaveURL(/\/about\?next=%2Fmembers%3Ftab%3D1$/)
  expect(await page.getByTestId('members-secret').count()).toBe(0)
})

test('a page with its own gate and the session hook stays and works', async ({ page }) => {
  const { errors, serverModules } = watch(page)
  expect((await page.request.post('/api/session')).status()).toBe(204)
  await page.goto('/account')
  await waitForHydration(page)
  await expect(page.getByTestId('account-user')).toHaveText('ada')
  await page.getByTestId('account-ask').click()
  await expect(page.getByTestId('account-seen')).toHaveText('server only')
  await expect(page.getByTestId('account-user')).toHaveText('ada')
  expect(serverModules).toEqual([])
  expect(errors).toEqual([])
})

test('an edit of the gate alone takes effect and leaves the page working', async ({ page }) => {
  const original = readFileSync(LAYOUT, 'utf8')
  expect(original).toContain(GATE)
  const { errors } = watch(page)
  await page.goto('/')
  await waitForHydration(page)
  try {
    await page.evaluate(() => document.documentElement.setAttribute('data-before-the-edit', ''))
    writeFileSync(LAYOUT, original.replace(GATE, "requireUser({ redirectTo: '/posts' })"), 'utf8')
    await touch(page, LAYOUT)
    await expect(async () => {
      const answer = await page.request.get('/members', { maxRedirects: 0 })
      expect(answer.headers().location).toBe('/posts?next=%2Fmembers')
    }).toPass({ timeout: 15_000 })
    // The browser loads the page again for this edit, and it can do so more than once: Vite's watcher tells it, and the
    // touch does. The mark goes with the old page. A click that the next load takes away is made again.
    await expect(page.locator('html')).not.toHaveAttribute('data-before-the-edit')
    await expect(async () => {
      await waitForHydration(page)
      const counter = page.getByTestId('counter-value')
      const before = Number(await counter.textContent())
      await page.getByTestId('increment').click()
      await expect(counter).toHaveText(String(before + 1), { timeout: 1_000 })
    }).toPass({ timeout: 15_000 })
    expect(errors).toEqual([])
  } finally {
    writeFileSync(LAYOUT, original, 'utf8')
    await touch(page, LAYOUT).catch(() => undefined)
  }
})
