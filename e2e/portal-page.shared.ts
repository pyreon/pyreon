import { expect, test } from '@playwright/test'

/**
 * A page with open Portals, from a real zero build (#5434). Run by the SSR node
 * server (`ssr-node.spec.ts`) and by the prerendered SSG output
 * (`ssg-subpath.spec.ts`), so both send the page the way production does.
 */
export function portalPageSpecs(path: string): void {
  test('a page with open Portals renders, and hydration keeps its nodes', async ({ page }) => {
    const html = await (await page.request.get(path)).text()
    expect(html).toContain('own content')
    expect(html).toContain('late-count')
    expect(html).not.toContain('body-dialog')
    expect(html).not.toContain('slot-dialog')

    const problems: string[] = []
    page.on('pageerror', (err) => problems.push(err.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error' || msg.type() === 'warning') problems.push(msg.text())
    })
    // Hold every script until the server's nodes are recorded, and the late chunk until the test lets it land.
    let start = () => {}
    const started = new Promise<void>((r) => (start = r))
    let land = () => {}
    const landed = new Promise<void>((r) => (land = r))
    let heldLate = 0
    await page.route(/\.js(\?|$)/, async (route) => {
      await started
      if (route.request().url().includes('PortalLateProbe')) {
        heldLate++
        await landed
      }
      await route.continue()
    })
    await page.goto(path, { waitUntil: 'commit' })
    await expect(page.getByTestId('late-count')).toBeVisible()
    await page.evaluate(() => {
      const at = (id: string) => document.querySelector(`[data-testid="${id}"]`)
      Object.assign(window, { sent: { 'slot-own': at('slot-own'), 'late-count': at('late-count') } })
    })
    start()

    // Open on first load: in the body, and after the slot's own content.
    await expect(page.getByTestId('body-dialog')).toBeVisible()
    await expect(page.locator('body > [data-testid="body-dialog"]')).toHaveCount(1)
    await expect(page.locator('#portal-slot')).toHaveText('own contentlessIn the slot')
    // The page's own content stays before the Portal's when it changes.
    await page.getByTestId('flip').click()
    await expect(page.locator('#portal-slot')).toHaveText('own contentmoreIn the slot')
    await page.getByTestId('flip').click()
    await expect(page.locator('#portal-slot')).toHaveText('own contentlessIn the slot')

    // Opened by a click while the chunk of the target's own content is pending.
    await page.getByTestId('open').click()
    await expect(page.locator('#portal-late')).toHaveText('late 0Opened by a click')
    expect(heldLate).toBeGreaterThan(0)
    land()
    await expect(async () => {
      await page.getByTestId('late-count').click()
      await expect(page.getByTestId('late-count')).not.toHaveText('late 0', { timeout: 500 })
    }).toPass()
    await expect(page.locator('#portal-late')).toHaveText(/^late \d+Opened by a click$/)

    const kept = await page.evaluate(() => {
      const { sent } = window as unknown as { sent: Record<string, Element> }
      return Object.keys(sent).map((id) => document.querySelector(`[data-testid="${id}"]`) === sent[id])
    })
    expect(kept).toEqual([true, true])

    await page.getByTestId('close').click()
    await expect(page.getByTestId('body-dialog')).toHaveCount(0)
    await expect(page.locator('#portal-slot')).toHaveText('own contentless')
    expect(problems).toEqual([])
  })
}
