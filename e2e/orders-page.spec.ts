/**
 * One list page whose filter form, table, query and address bar share one
 * state (`examples/fixtures/orders-page/src/routes/orders/index.tsx`), on a
 * BUILT server in real Chromium. Every spec runs twice: rendered per request
 * (`orders-ssr`) and rendered once per page of the list, then stored
 * (`orders-isr`).
 */
/* oxlint-disable max-lines-per-function -- one list of specs */
import { expect, type Page, test } from '@playwright/test'

/** What the page shows: its rows, its controls and its page line. */
async function shown(page: Page): Promise<{ rows: string[]; q: string; status: string; sorted: string; page: string }> {
  return page.getByTestId('orders').evaluate((section) => ({
    rows: [...section.querySelectorAll('tbody tr')].map((row) => [...row.querySelectorAll('td')].map((td) => td.textContent).join(' ')),
    q: section.querySelector('input')?.value ?? '',
    status: section.querySelector('select')?.value ?? '',
    sorted: [...section.querySelectorAll('th')].map((th) => `${th.textContent}:${th.getAttribute('aria-sort')}`).join(),
    page: section.querySelector('[data-testid="page"]')?.textContent ?? '',
  }))
}

/** The rows of an HTML answer, before any script ran. */
function rowsOf(html: string): string[] {
  return [...html.matchAll(/<tr[^>]*><td[^>]*>.*?<\/tr>/gs)].map(([row]) =>
    row.replace(/<!--.*?-->/gs, '').replace(/<\/td>/g, ' ').replace(/<[^>]*>/g, '').trim(),
  )
}

const historyLength = (page: Page) => page.evaluate(() => history.length)
const search = (page: Page) => new URL(page.url()).search

test.describe('one state for filter form, table, query and address bar', () => {
  let errors: string[]
  test.beforeEach(({ page }) => {
    errors = []
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text())
    })
    page.on('pageerror', (e) => errors.push(String(e)))
    // Remembers the server's nodes, to see whether hydration kept them.
    return page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const root = document.querySelector('[data-testid="orders"]')
        Object.assign(window, { __served: root && [root, ...root.querySelectorAll('tbody tr')] })
      })
    })
  })
  test.afterEach(() => expect(errors, errors.join('\n')).toHaveLength(0))

  const servedNodesKept = (page: Page) =>
    page.evaluate(() => {
      const nodes = (window as unknown as { __served: Element[] | null }).__served
      return nodes !== null && nodes.length > 1 && nodes.every((node) => node.isConnected)
    })

  test('the server renders the page an address names, each request its own', async ({ request }) => {
    const first = rowsOf(await (await request.get('/orders')).text())
    expect(first).toHaveLength(10)
    expect(first[0]).toBe('Ada 1 open 1')

    const filtered = rowsOf(await (await request.get('/orders?status=paid&sort=-total&page=2')).text())
    expect(filtered).toHaveLength(9)
    expect(filtered.every((row) => row.includes(' paid '))).toBe(true)

    // Twelve at once: no request sees the page number of another.
    const answers = await Promise.all(
      Array.from({ length: 12 }, async (_, i) => {
        const html = await (await request.get(`/orders?page=${(i % 6) + 1}&sort=${i < 6 ? 'total' : '-total'}`)).text()
        return html.match(/data-testid="page"[^>]*>(.*?)<\/span>/s)?.[1]?.replace(/<!--.*?-->/gs, '')
      }),
    )
    expect(answers).toEqual(Array.from({ length: 12 }, (_, i) => `${(i % 6) + 1} of 6`))
  })

  test('a shared link opens with its filter, sorting and page, and hydrates in place', async ({ page }) => {
    const html = await (await page.request.get('/orders?q=a&status=open&sort=-total&page=2')).text()
    await page.goto('/orders?q=a&status=open&sort=-total&page=2')
    await page.waitForLoadState('networkidle')
    const now = await shown(page)
    expect(now.rows).toEqual(rowsOf(html))
    expect(now).toMatchObject({ q: 'a', status: 'open', sorted: 'Customer:none,Status:none,Total:descending', page: '2 of 2' })
    expect(await servedNodesKept(page)).toBe(true)
    expect(search(page)).toBe('?q=a&status=open&sort=-total&page=2')
  })

  test('form, table and pager write the address; back, forward and reload restore all of it', async ({ page }) => {
    await page.goto('/orders')
    await page.waitForLoadState('networkidle')
    const start = await historyLength(page)
    const input = page.getByLabel('Customer', { exact: true })
    await input.evaluate((el) => Object.assign(window, { __input: el }))

    await page.getByRole('button', { name: 'Total' }).click()
    await expect.poll(() => search(page)).toBe('?sort=-total')
    await page.getByRole('button', { name: 'Next' }).click()
    await expect.poll(() => search(page)).toBe('?sort=-total&page=2')
    await expect(page.getByTestId('page')).toHaveText('2 of 6')
    // One entry per step.
    expect(await historyLength(page)).toBe(start + 2)

    // A filter takes the page number out in the same step, and typing keeps
    // the focus: the page is never mounted again.
    await input.click()
    await page.keyboard.type('ada', { delay: 30 })
    await expect.poll(() => search(page)).toBe('?sort=-total&q=ada')
    await page.getByLabel('Status').selectOption('open')
    await expect.poll(() => search(page)).toBe('?sort=-total&q=ada&status=open')
    await expect(page.getByTestId('orders').locator('tbody tr')).toHaveCount(3)
    expect(await historyLength(page)).toBe(start + 2)
    expect(await input.evaluate((el) => el === (window as unknown as { __input: Element }).__input)).toBe(true)
    const filtered = await shown(page)
    expect(filtered).toMatchObject({ q: 'ada', status: 'open', page: '1 of 1' })

    await page.goBack()
    await expect.poll(() => shown(page)).toMatchObject({ q: '', status: '', sorted: 'Customer:none,Status:none,Total:descending', page: '1 of 6' })
    await page.goBack()
    await expect.poll(() => shown(page)).toMatchObject({ sorted: 'Customer:ascending,Status:none,Total:none', page: '1 of 6' })
    expect((await shown(page)).rows[0]).toBe('Ada 1 open 1')
    await page.goForward()
    await page.goForward()
    await expect.poll(() => shown(page)).toEqual(filtered)

    await page.reload()
    await page.waitForLoadState('networkidle')
    expect(await shown(page)).toEqual(filtered)
    expect(await servedNodesKept(page)).toBe(true)
  })

  test('values an address made up are the defaults, on the server and in the browser', async ({ page }) => {
    const plain = rowsOf(await (await page.request.get('/orders?q=ada')).text())
    for (const query of [
      '?q=ada&page=abc&status=nope&sort=__proto__',
      '?q=ada&page=-3&page=0',
      '?q=ada&__proto__=x&constructor=y&prototype[page]=9',
      `?q=ada&sort=${'z'.repeat(9000)}`,
    ]) {
      const res = await page.request.get(`/orders${query}`)
      expect(res.status(), query.slice(0, 60)).toBe(200)
      expect(rowsOf(await res.text()), query.slice(0, 60)).toEqual(plain)
      await page.goto(`/orders${query}`)
      await page.waitForLoadState('networkidle')
      expect(await shown(page), query.slice(0, 60)).toMatchObject({ rows: plain, q: 'ada', status: '', page: '1 of 1' })
      expect(await page.evaluate(() => Object.keys(Object.prototype)), query.slice(0, 60)).toEqual([])
    }
  })

  test('a prerendered page goes to the search of the address after hydration', async ({ page }) => {
    const served = rowsOf(await (await page.request.get('/orders/static?page=3')).text())
    expect(served[0]).toBe('Ada 1 open 1')
    await page.goto('/orders/static?page=3')
    await expect(page.getByTestId('page')).toHaveText('3 of 6')
    await expect.poll(async () => (await shown(page)).rows[0]).not.toBe('Ada 1 open 1')
    expect(search(page)).toBe('?page=3')
    expect((await shown(page)).rows).toEqual(rowsOf(await (await page.request.get('/orders?page=3')).text()))
  })

  test('addresses that mean the same share one stored page', async ({ page }, { project }) => {
    test.skip(project.name !== 'orders-isr', 'only the ISR server stores pages')
    const status = async (path: string) => (await page.request.get(path)).headers()['x-isr-cache']
    await page.request.get('/orders?q=brook&page=1')
    expect(await status('/orders?utm_source=mail&q=brook')).toBe('HIT')
    expect(await status('/orders?q=brook&page=2')).not.toBe('HIT')

    await page.goto('/orders?utm_source=mail&q=brook')
    await page.waitForLoadState('networkidle')
    expect(await servedNodesKept(page)).toBe(true)
    // The address stays as the visitor opened it.
    expect(search(page)).toBe('?utm_source=mail&q=brook')
    await page.getByRole('button', { name: 'Total' }).click()
    await expect.poll(() => search(page)).toBe('?utm_source=mail&q=brook&sort=-total')
  })
})
