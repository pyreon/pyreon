import { expect, type Page, test } from '@playwright/test'
import { waitForHydration } from './hydration-barrier'

// The stylesheets of a page in @pyreon/zero (see e2e-configs/zero-page-styles.config.ts).
// Every rule of the fixture sets another `order`, so one computed value says
// which stylesheet reached an element.

const SITES = [
  { name: 'static files', root: 'http://localhost:5240' },
  { name: 'a streaming server below a base path', root: 'http://localhost:5241/app' },
]

/** No page starts the app here, only its islands run. */
const ISLANDS_ONLY = { name: 'every page islands-only', root: 'http://localhost:5242' }

const PAGES: [path: string, element: string, order: string][] = [
  ['/', '.home', '3'],
  ['/about', '.about', '4'],
  ['/live', '.live', '5'],
  ['/team', '.members', '7'],
  ['/article', '.article', '14'],
  ['/nowhere', '.missing', '8'],
]

/** What the islands of a page bring. The root layout shows one that never runs in the browser. */
const ISLANDS: Record<string, [element: string, order: string][]> = {
  '/live': [['.counter', '9']],
  '/article': [
    ['.panel', '11'],
    ['.panel .counter', '9'],
    // Pages use it too: the browser loads it with this island, the server build has it as a file of its own.
    ['.panel .card', '10'],
  ],
}

const FOOTER: [element: string, order: string] = ['.footer', '12']

const orderOf = (page: Page, element: string) => page.locator(element).evaluate((el) => getComputedStyle(el).order)

const linksOf = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((link) => link.href))

/** An island of a layout has loaded its stylesheet before the page changes, as it did on a first load of the page before. */
const withoutFooter = (links: string[]): string[] => links.filter((link) => !link.includes('/Footer-'))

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

  for (const { name, root } of [...SITES, ISLANDS_ONLY]) {
    test(`${name}: each page has the styles of its layouts, its own and those of its islands`, async ({ page }) => {
      for (const [path, element, order] of PAGES) {
        await page.goto(`${root}${path}`)
        expect(await orderOf(page, element), path).toBe(order)
        expect(await orderOf(page, '.shell'), path).toBe('2')
        for (const [island, styled] of [...(ISLANDS[path] ?? []), FOOTER]) expect(await orderOf(page, island), path).toBe(styled)
      }
      await page.goto(`${root}/`)
      expect(await orderOf(page, '.card')).toBe('10')
      expect(await page.locator('.home img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
    })
  }
})

for (const site of [...SITES, ISLANDS_ONLY]) {
  test(`${site.name}: the links stay when the page starts, and each stylesheet is asked for once`, async ({ page }) => {
    const asked = askedStyles(page)
    for (const [path, element, order] of PAGES.slice(0, 5)) {
      const served = await servedLinks(page, `${site.root}${path}`)
      asked.length = 0
      await page.goto(`${site.root}${path}`)
      if (site !== ISLANDS_ONLY && path !== '/article') await waitForHydration(page)
      // An island that counts has loaded its script, which asks for the stylesheets that are not there.
      if (ISLANDS[path]) {
        await expect(async () => {
          await page.locator('.counter').click()
          await expect(page.locator('.counter')).not.toHaveText('0', { timeout: 100 })
        }).toPass()
      }

      const styled = [[element, order], ...(ISLANDS[path] ?? []), FOOTER, ...(path === '/article' ? [['.quote', '13']] : [])]
      for (const [shown, itsOrder] of styled) await expect(page.locator(shown!), path).toHaveCSS('order', itsOrder!)
      expect(await linksOf(page), path).toEqual(served)
      expect([...asked].sort(), path).toEqual([...served].sort())
    }
  })
}

for (const { name, root } of SITES) {
  test.describe(name, () => {
    test('a change of page gives the order of a first load, and asks for nothing that is there', async ({ page }) => {
      await page.goto(`${root}/about`)
      const first = withoutFooter(await linksOf(page))
      await page.goto(`${root}/plain`)
      await waitForHydration(page)
      const asked = askedStyles(page)
      const follow = async (link: string, element: string): Promise<void> => {
        await page.getByRole('link', { name: link, exact: true }).click()
        await page.locator(element).waitFor()
      }

      await follow('About', '.about')
      expect(await orderOf(page, '.about')).toBe('4')
      expect(withoutFooter(await linksOf(page))).toEqual(first)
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
