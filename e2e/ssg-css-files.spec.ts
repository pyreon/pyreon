import { expect, type Page, test } from '@playwright/test'
import { waitForHydration } from './hydration-barrier'

/**
 * A static site with its CSS in files (`ssg: { cssMode: 'asset' }`) and
 * `init({ cssVariables: true })`: the rules are in one file, and the variables of
 * the theme in one of their own in front of it, so that the browser can replace
 * them when the theme changes (#5523).
 *
 * `examples/fixtures/ssr-showcase/css-files`, built by `vite.config.css-files.ts`
 * and served by `scripts/serve-ssg.ts` (`e2e-configs/ssg-subpath.config.ts`):
 * on 5246 with the files next to the page, and on 5247 with the files on another
 * origin (`http://127.0.0.1:5247`, the page is on `http://localhost:5247`).
 *
 * `/` has the theme `day` and `/night` the theme `night`. A global style sets
 * `--px-color-brand` on both, and wins over the theme. `/night` links a
 * stylesheet of its own as well.
 */

const BRAND = 'rgb(0, 0, 255)'
const DAY = { text: 'rgb(200, 0, 0)', brand: BRAND, dayOnly: 'rgb(1, 1, 1)' }
const NIGHT = { text: 'rgb(0, 200, 0)', brand: BRAND, dayOnly: '' }

const VARIABLES = 'link[data-pyreon-vars]'

/** What a visitor sees, and whether a variable of the other theme is left. */
const look = (page: Page) =>
  page.evaluate(() => {
    const { color, backgroundColor } = getComputedStyle(document.querySelector('[data-testid="box"]')!)
    const root = getComputedStyle(document.documentElement)

    return { text: color, brand: backgroundColor, dayOnly: root.getPropertyValue('--px-color-day-only').trim() }
  })

interface Options {
  /** The `Content-Security-Policy` of the page. */
  policy?: string
  /** The nonce of the request, on the mark for the rules of the browser. A file has none, so it is written here, as a server does. */
  nonce?: string
  /** What happens to the file with the variables. */
  variables?: 'missing' | 'unreachable'
  /** Takes the links of the CSS files out of the page. */
  withoutFiles?: boolean
}

/** Opens a page, and returns the messages about a style that the browser refuses. */
const open = async (page: Page, path: string, { policy, nonce, variables, withoutFiles }: Options = {}): Promise<string[]> => {
  const refused: string[] = []
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) refused.push(message.text())
  })
  let file: string | undefined
  await page.route('**/*', async (route) => {
    const request = route.request()
    if (variables && file && request.url().endsWith(file)) {
      return variables === 'missing' ? route.fulfill({ status: 404 }) : route.abort()
    }
    const response = await route.fetch()
    // A module from another origin needs it. A stylesheet stays unreadable: its link asks without CORS.
    const headers = { ...response.headers(), 'access-control-allow-origin': '*' }
    if (request.isNavigationRequest()) {
      file = /<link rel="stylesheet" data-pyreon-vars href="[^"]*(\/assets\/[^"]+)"/.exec(await response.text())?.[1]
      if (policy) Object.assign(headers, { 'content-security-policy': policy })
      if (withoutFiles) {
        return route.fulfill({ response, headers, body: (await response.text()).replace(/<link rel="stylesheet"[^>]*>/g, '') })
      }
      if (nonce) {
        const body = (await response.text()).replace('</head>', `<meta name="pyreon-styler" content="rules" nonce="${nonce}"></head>`)

        return route.fulfill({ response, headers, body })
      }
    }

    return route.fulfill({ response, headers })
  })
  await page.goto(path)

  return refused
}

/** Which origin the files come from. */
const isElsewhere = () => test.info().project.name === 'ssg-css-files-cdn'
const strict = () => `style-src ${isElsewhere() ? 'http://127.0.0.1:5247' : "'self'"}`

test.describe('before a script runs, under style-src without inline styles', () => {
  test.use({ javaScriptEnabled: false })

  test('each page has its theme, and the global style wins', async ({ page }) => {
    const files: Record<string, (string | null)[]> = {}
    for (const [path, expected] of [['/', DAY], ['/night', NIGHT]] as const) {
      const refused = await open(page, path, { policy: strict() })
      expect(await look(page), path).toEqual(expected)
      expect(refused).toEqual([])
      expect(await page.locator('style, [style]').count()).toBe(0)
      files[path] = await page
        .locator('link[rel="stylesheet"]')
        .evaluateAll((links) => links.map((link) => link.getAttribute('href')))
      expect(await page.locator(`${VARIABLES} + link[rel="stylesheet"]`).count()).toBe(1)
      await page.unrouteAll()
    }
    const [day = [], night = []] = [files['/'], files['/night']]
    expect(day).toHaveLength(2)
    // The rules are the same file, and each theme has its own.
    expect(day[1]).toBe(night[1])
    expect(day[0]).not.toBe(night[0])
  })
})

// `/plain` links its own stylesheet and the file with the global style, and has nothing to hydrate.
test('a page with all its rules in files has no inline style, so the policy refuses nothing', async ({ page }) => {
  const refused = await open(page, '/plain', { policy: strict() })
  await expect(page.getByTestId('note')).toHaveCSS('color', 'rgb(0, 0, 200)')
  // The rules of the browser go between the two.
  await expect(page.locator('link[rel="stylesheet"] + meta[name="pyreon-styler"] ~ link[rel="stylesheet"]')).toHaveCount(1)
  await page.waitForLoadState('networkidle')
  expect(await page.locator('style, [style]').count()).toBe(0)
  expect(refused).toEqual([])
})

/** The theme that the page starts with, then the other one, then the first again. */
const changeTheme = async (page: Page) => {
  await waitForHydration(page)
  expect(await look(page), 'after hydration').toEqual(DAY)
  for (const [name, expected] of [['night', NIGHT], ['day', DAY]] as const) {
    await page.getByTestId('switch').click()
    await expect(page.getByTestId('theme')).toHaveText(name)
    expect(await look(page), name).toEqual(expected)
  }
}

test('a change of the theme replaces the variables of the file', async ({ page }) => {
  await open(page, '/')
  await changeTheme(page)
  // A file from another origin cannot be changed: a `<style>` is in its place.
  await expect(page.locator(VARIABLES)).toHaveCount(isElsewhere() ? 0 : 1)
  await expect(page.locator('[data-pyreon-vars]')).toHaveCount(1)
})

for (const variables of ['missing', 'unreachable'] as const) {
  test(`the client writes the variables when their file is ${variables}`, async ({ page }) => {
    await open(page, '/', { variables })
    await changeTheme(page)
  })
}

/** Allows a `<style>` without content, which a script then fills with `insertRule`. */
const EMPTY_STYLE = "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='"

for (const [name, added, nonce] of [
  ['no source for them', '', undefined],
  ['the hash of an empty text', EMPTY_STYLE, undefined],
  ['a nonce', "'nonce-n0nce'", 'n0nce'],
] as const) {
  // What `docs/src/content/docs/ssg.md` says about such a policy.
  test(`under style-src without inline styles, with ${name}`, async ({ page }) => {
    const refused = await open(page, '/', { policy: `${strict()} ${added}`, nonce })
    await changeTheme(page)
    await expect(page.locator(VARIABLES)).toHaveCount(isElsewhere() ? 0 : 1)
    // A component whose rule is in no file, so the browser has to add it (#5538).
    await page.getByTestId('more').click()
    const late = page.getByTestId('late')
    await expect(late).toBeVisible()
    const color = () => late.evaluate((element) => getComputedStyle(element).color)
    expect(await color()).toBe(DAY.text)
    await page.getByTestId('switch').click()
    await expect(page.getByTestId('theme')).toHaveText('night')
    expect(await color()).toBe(NIGHT.text)
    // The one element that the styler tries to add. Without it the rules go into the file, if a script may change that.
    expect(refused).toHaveLength(added ? 0 : 1)
    expect(await page.evaluate(() => document.adoptedStyleSheets.length > 0)).toBe(!added && isElsewhere())
  })
}

test('under style-src without inline styles, a page without the files has all of its styles from the browser', async ({ page }) => {
  await open(page, '/', { policy: strict(), withoutFiles: true })
  await changeTheme(page)
  await expect(page.locator('link[rel="stylesheet"]')).toHaveCount(0)
})
