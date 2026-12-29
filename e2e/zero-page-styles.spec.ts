import { expect, type Page, test } from '@playwright/test'
import { waitForHydration } from './hydration-barrier'

// The stylesheets of a page in @pyreon/zero (see e2e-configs/zero-page-styles.config.ts).
// Every rule of the fixture sets another `order`, so one computed value says
// which stylesheet reached an element.

const SITES = [
  { name: 'static files', root: 'http://localhost:5240' },
  { name: 'a streaming server below a base path', root: 'http://localhost:5241/app' },
]

const PAGES: [path: string, element: string, order: string][] = [
  ['/', '.home', '3'],
  ['/about', '.about', '4'],
  ['/live', '.live', '5'],
  ['/team', '.members', '7'],
  ['/nowhere', '.missing', '8'],
]

const orderOf = (page: Page, element: string) => page.locator(element).evaluate((el) => getComputedStyle(el).order)

const linksOf = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLLinkElement>('head link[rel="stylesheet"]')].map((link) => link.href))

/** The stylesheets that the HTML of `url` links, before any script ran. */
async function servedLinks(page: Page, url: string): Promise<string[]> {
  const html = await (await page.request.get(url)).text()

  return [...html.matchAll(/<link rel="stylesheet"[^>]* href="([^"]+)"/g)].map((match) => new URL(match[1]!, url).href)
}

/** The addresses of the stylesheets that `page` asks for from now on. */
function askedStyles(page: Page): string[] {
  const asked: string[] = []
  page.on('request', (request) => {
    if (request.resourceType() === 'stylesheet') asked.push(request.url())
  })

  return asked
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  for (const { name, root } of [...SITES, { name: 'every page islands-only', root: 'http://localhost:5242' }]) {
    test(`${name}: each page has the styles of its layouts and its own`, async ({ page }) => {
      for (const [path, element, order] of PAGES) {
        await page.goto(`${root}${path}`)
        expect(await orderOf(page, element), path).toBe(order)
        expect(await orderOf(page, '.shell'), path).toBe('2')
      }
      await page.goto(`${root}/`)
      expect(await orderOf(page, '.card')).toBe('10')
      expect(await page.locator('.home img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
    })
  }
})

for (const { name, root } of SITES) {
  test.describe(name, () => {
    test('the links stay when the app starts, and each stylesheet is asked for once', async ({ page }) => {
      const asked = askedStyles(page)
      for (const [path, element, order] of PAGES.slice(0, 4)) {
        const served = await servedLinks(page, `${root}${path}`)
        asked.length = 0
        await page.goto(`${root}${path}`)
        await waitForHydration(page)
        // The island on `/live` brings a stylesheet of its own, with its script.
        if (path === '/live') await expect(page.locator('.counter')).toHaveCSS('order', '9')
        const links = await linksOf(page)

        expect(await orderOf(page, element), path).toBe(order)
        expect(links.slice(0, served.length), path).toEqual(served)
        expect(links.slice(served.length), path).toEqual(path === '/live' ? [expect.stringContaining('/Counter-')] : [])
        expect([...asked].sort(), path).toEqual([...links].sort())
      }
    })

    test('a change of page gives the order of a first load, and asks for nothing that is there', async ({ page }) => {
      await page.goto(`${root}/about`)
      const first = await linksOf(page)
      await page.goto(`${root}/plain`)
      await waitForHydration(page)
      const asked = askedStyles(page)
      const follow = async (link: string, element: string): Promise<void> => {
        await page.getByRole('link', { name: link, exact: true }).click()
        await page.locator(element).waitFor()
      }

      await follow('About', '.about')
      expect(await orderOf(page, '.about')).toBe('4')
      expect(await linksOf(page)).toEqual(first)
      expect(asked).toHaveLength(2)

      // `card.css` is there already: only the page's own stylesheet comes.
      await follow('Home', '.home')
      expect(await orderOf(page, '.home')).toBe('3')
      expect(asked).toHaveLength(3)

      const links = await linksOf(page)
      await page.goBack()
      await page.locator('.about').waitFor()
      await page.goForward()
      await page.locator('.home').waitFor()
      expect(await linksOf(page)).toEqual(links)
      expect(asked).toHaveLength(3)
    })
  })
}
