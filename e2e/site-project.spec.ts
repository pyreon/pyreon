import { expect, type Browser, type Page, test } from '@playwright/test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { SITE_LINKS } from '../docs/src/site-links'
import { auditContrast, SITE_WIDTHS } from './site-audit'
import { waitForIsland, waitForNav } from './site-islands'

/**
 * pyreon.dev blog, showcase, open stats and stable-link pages, against the
 * production SSG build (e2e-configs/docs.config.ts, built with
 * PYREON_CONTENT_NOW far in the future so every scheduled post, its tag pages
 * and the second index page exist): every page is prerendered with its own
 * head; the islands (nav, copy buttons, the post tools, the download chart)
 * hydrate with no errors and work by keyboard and pointer; no horizontal page
 * scroll at the seven site widths; post bodies keep a readable measure and
 * the dark syntax theme; every text node passes WCAG AA in both themes.
 */
const WIDTHS = SITE_WIDTHS
const DIST = resolve(__dirname, '../docs/dist')

/** Published posts of this build, newest first, read from its RSS feed. */
function postsOfBuild(): string[] {
  const rss = readFileSync(resolve(DIST, 'blog/rss.xml'), 'utf8')
  return [...rss.matchAll(/<link>https:\/\/pyreon\.dev\/blog\/([a-z0-9-]+)<\/link>/g)].map((m) => m[1] as string)
}

/** Every index page of this build, in order: `/blog`, then `/blog/page/2` … `/blog/page/N`. */
function indexPagesOfBuild(): string[] {
  const dir = resolve(DIST, 'blog/page')
  const numbers = existsSync(dir)
    ? readdirSync(dir)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n > 1)
        .sort((a, b) => a - b)
    : []

  return ['/blog', ...numbers.map((n) => `/blog/page/${n}`)]
}

const posts = postsOfBuild()
const INDEX_PAGES = indexPagesOfBuild()
const POST = '/blog/components-run-once'
const TAG = '/blog/tags/javascript'
const ROUTES = ['/blog', '/blog/page/2', POST, TAG, '/showcase', '/open']

function collectErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || (m.type() === 'warning' && /hydrat|mismatch|\[Pyreon\]/i.test(m.text()))) errors.push(m.text())
  })
  return errors
}

async function scrollThrough(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 500) {
      window.scrollTo(0, y)
      await new Promise((r) => setTimeout(r, 40))
    }
    window.scrollTo(0, 0)
  })
}

async function themed(browser: Browser, theme: 'dark' | 'light', width = 1440) {
  const ctx = await browser.newContext({ colorScheme: theme, viewport: { width, height: 900 } })
  await ctx.addInitScript((t) => {
    try {
      localStorage.setItem('pyreon-theme', t)
    } catch {}
  }, theme)
  return ctx
}

test.describe('build output', () => {
  test('the build has the scheduled posts (PYREON_CONTENT_NOW) and a second index page', () => {
    expect(posts.length, 'build the e2e site with PYREON_CONTENT_NOW set past the last post').toBeGreaterThan(10)
    expect(posts).toContain('components-run-once')
    for (const slug of posts) expect(existsSync(resolve(DIST, `blog/${slug}/index.html`)), slug).toBe(true)
    expect(existsSync(resolve(DIST, 'blog/page/2/index.html'))).toBe(true)
  })

  test('each page sets its own title, canonical and share image, and has one h1', () => {
    for (const route of ROUTES) {
      const html = readFileSync(resolve(DIST, `${route.slice(1)}/index.html`), 'utf8')
      const key = route.slice(1) as keyof typeof SITE_LINKS
      if (key in SITE_LINKS && SITE_LINKS[key] !== null) {
        expect(html).toContain(`http-equiv="refresh" content="0; url=${SITE_LINKS[key]}"`)
        continue
      }
      expect(html, route).toContain(`<link rel="canonical" href="https://pyreon.dev${route}"`)
      expect(html, route).toMatch(/<meta property="og:image" content="https:\/\/pyreon\.dev\/[^"]+\.png"/)
      expect(html, route).toMatch(/<title>[^<]+<\/title>/)
      expect((html.match(/<h1[\s>]/g) ?? []).length, `${route} has one h1`).toBe(1)
    }
  })

  test('the old marketing styles are gone: no page links the blog module stylesheet or the old classes', () => {
    for (const route of ROUTES) {
      const html = readFileSync(resolve(DIST, `${route.slice(1)}/index.html`), 'utf8')
      expect(html, route).not.toMatch(/class="[^"]*\b(site-page|site-button|pyreon-blog|open-tile|showcase-card)\b/)
    }
  })

  test('the sitemap lists every page, and never a stable link (a redirect, or nothing while closed)', () => {
    const sitemap = readFileSync(resolve(DIST, 'sitemap.xml'), 'utf8')
    for (const route of ['/blog', POST, TAG, '/showcase', '/open']) expect(sitemap, route).toContain(`<loc>https://pyreon.dev${route}</loc>`)
    for (const key of Object.keys(SITE_LINKS)) expect(sitemap, key).not.toContain(`<loc>https://pyreon.dev/${key}</loc>`)
  })
})

test.describe('pages render with no errors', () => {
  for (const route of ROUTES) {
    test(route, async ({ page }) => {
      const errors = collectErrors(page)
      await page.goto(route)
      await waitForNav(page)
      await expect(page.locator('h1')).toBeVisible()
      await scrollThrough(page)
      await page.waitForTimeout(300)
      expect(errors).toEqual([])
    })
  }
})

test.describe('no horizontal page scroll', () => {
  for (const width of WIDTHS) {
    test(`at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      for (const route of ROUTES) {
        await page.goto(route)
        await scrollThrough(page)
        const r = await page.evaluate(() => {
          const cw = document.documentElement.clientWidth
          const main = document.querySelector('#site-main') as HTMLElement
          // Content wider than the page outside its own scroll container (code blocks scroll on their own).
          const offenders = [...main.querySelectorAll<HTMLElement>('*')].filter((e) => {
            const box = e.getBoundingClientRect()
            if (box.width === 0 || box.right <= cw + 1) return false
            for (let n: HTMLElement | null = e; n && n !== main; n = n.parentElement) {
              const cs = getComputedStyle(n)
              if (cs.position === 'absolute' || cs.position === 'fixed') return false
              if (n !== e && /auto|scroll|hidden|clip/.test(cs.overflowX) && n.getBoundingClientRect().right <= cw + 1) return false
            }
            return true
          })
          return { scroll: document.documentElement.scrollWidth - cw, offenders: offenders.slice(0, 3).map((e) => `${e.tagName}.${e.className}`) }
        })
        expect(r.scroll, `${route} at ${width}px`).toBeLessThanOrEqual(0)
        expect(r.offenders, `${route} at ${width}px: content wider than the page`).toEqual([])
      }
    })
  }
})

test.describe('/blog', () => {
  test('the newest post is featured and every post is linked once across the pages', async ({ page }) => {
    await page.goto('/blog')
    const featured = page.locator('#site-main a[href^="/blog/"]').filter({ has: page.locator('h2') }).first()
    await expect(featured).toHaveAttribute('href', `/blog/${posts[0]}`)
    const hrefs = new Set<string>()
    for (const route of INDEX_PAGES) {
      await page.goto(route)
      for (const h of await page.locator('#site-main ol a[href^="/blog/"], #site-main a:has(h2)[href^="/blog/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''))) {
        if (!/\/(tags|page)\//.test(h)) hrefs.add(h)
      }
    }
    expect([...hrefs].sort()).toEqual(posts.map((s) => `/blog/${s}`).sort())
  })

  test('a tag chip opens its page by keyboard; the pager by pointer', async ({ page }) => {
    await page.goto('/blog')
    const tags = page.getByRole('navigation', { name: 'Browse posts by tag' })
    await expect(tags.getByRole('link', { name: 'all posts' })).toHaveAttribute('aria-current', 'page')
    const chip = tags.locator('a[href="/blog/tags/javascript"]')
    await chip.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/blog\/tags\/javascript$/)
    await expect(page.locator('h1')).toHaveText('Posts tagged #javascript')
    await expect(page.getByRole('navigation', { name: 'Browse posts by tag' }).locator('a[href="/blog/tags/javascript"]')).toHaveAttribute('aria-current', 'page')

    await page.goto('/blog')
    await page.getByRole('link', { name: 'Older posts →' }).click()
    await expect(page).toHaveURL(/\/blog\/page\/2$/)
    await expect(page.getByText(`Page 2 of ${INDEX_PAGES.length}`)).toBeVisible()
    await page.getByRole('link', { name: '← Newer posts' }).click()
    await expect(page).toHaveURL(/\/blog$/)
  })
})

test.describe('a blog post', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

  test('the body keeps a readable measure and type size', async ({ page }) => {
    await page.goto(POST)
    const m = await page.evaluate(() => {
      const p = document.querySelector('[data-blog-body] p') as HTMLElement
      const cs = getComputedStyle(p)
      const probe = document.createElement('span')
      probe.textContent = 'abcdefghijklmnopqrstuvwxyz'.repeat(4)
      probe.style.font = cs.font
      probe.style.position = 'absolute'
      document.body.append(probe)
      const charWidth = probe.getBoundingClientRect().width / 104
      probe.remove()
      return { size: Number.parseFloat(cs.fontSize), lineHeight: Number.parseFloat(cs.lineHeight) / Number.parseFloat(cs.fontSize), chars: p.getBoundingClientRect().width / charWidth }
    })
    expect(m.size).toBeGreaterThanOrEqual(17)
    expect(m.lineHeight).toBeGreaterThanOrEqual(1.6)
    expect(m.chars).toBeGreaterThan(55)
    expect(m.chars).toBeLessThanOrEqual(80)
  })

  test('code uses the dark syntax colours on the dark theme', async ({ browser }) => {
    const ctx = await themed(browser, 'dark')
    const page = await ctx.newPage()
    await page.goto(POST)
    const token = page.locator('.code-block pre .line span[style*="--shiki-dark"]').first()
    const { inline, dark, shown } = await token.evaluate((el) => ({
      inline: (el as HTMLElement).style.color,
      dark: (el as HTMLElement).style.getPropertyValue('--shiki-dark').trim(),
      shown: getComputedStyle(el).color,
    }))
    const hex = (rgb: string) => `#${(rgb.match(/\d+/g) ?? []).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`.toUpperCase()
    expect(hex(shown)).toBe(dark.toUpperCase())
    expect(hex(shown)).not.toBe(hex(inline))
    await ctx.close()
  })

  test('the table of contents jumps by pointer and marks the section being read', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(POST)
    await waitForIsland(page, '[data-blog-tools]')
    const toc = page.getByRole('navigation', { name: 'In this post' })
    const third = toc.locator('a').nth(2)
    const hash = (await third.getAttribute('href')) ?? ''
    await third.click()
    await expect(page).toHaveURL(new RegExp(`${hash}$`))
    await expect(third).toHaveAttribute('aria-current', 'location')
    await expect(toc.locator('a[aria-current]')).toHaveCount(1)
  })

  test('a code block copies by keyboard, the post link by pointer', async ({ page }) => {
    await page.goto(POST)
    await waitForIsland(page, '[data-blog-tools]')
    const block = page.locator('.code-block').first()
    const copy = block.locator('.code-block__copy')
    await copy.focus()
    await page.keyboard.press('Enter')
    await expect(copy).toHaveText('Copied')
    const code = (await block.locator('pre').textContent()) ?? ''
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code)

    const link = page.locator('[data-blog-tools]')
    await link.click()
    await expect(link).toHaveText('Copied')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`https://pyreon.dev${POST}`)
  })

  test('share links are plain intent URLs and the posts to read next exist', async ({ page }) => {
    await page.goto(POST)
    for (const host of ['x.com', 'bsky.app', 'linkedin.com', 'mastodon.social']) {
      await expect(page.locator(`a[href*="${host}"]`).first()).toHaveAttribute('href', new RegExp(encodeURIComponent(`https://pyreon.dev${POST}`).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    }
    const next = page.getByRole('heading', { name: 'Keep reading' })
    await expect(next).toBeVisible()
    for (const href of await page.locator('#site-main a:has(h3)[href^="/blog/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')))) {
      expect(posts).toContain(String(href).slice('/blog/'.length))
    }
  })
})

test.describe('/showcase', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

  test('the captures load and a command copies by keyboard', async ({ page }) => {
    await page.goto('/showcase')
    await scrollThrough(page)
    const shots = page.locator('#site-main figure img')
    expect(await shots.count()).toBeGreaterThanOrEqual(5)
    for (const img of await shots.all()) {
      await img.scrollIntoViewIfNeeded()
      await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
      expect((await img.getAttribute('alt'))?.length ?? 0).toBeGreaterThan(20)
    }
    const button = page.locator('#site-main .s-copy').first()
    await button.scrollIntoViewIfNeeded()
    await page.locator('#site-main .s-copy[data-hydrated]').first().waitFor({ state: 'attached' })
    await button.focus()
    await page.keyboard.press('Enter')
    await expect(button).toHaveText('copied')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('git clone https://github.com/pyreon/pyreon.git')
  })

  test('every example links its source on GitHub', async ({ page }) => {
    await page.goto('/showcase')
    const sources = await page.locator('a[href^="https://github.com/pyreon/pyreon/tree/main/examples/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')))
    for (const dir of ['app-showcase', 'hn-clone', 'collab-board', 'native-tasks', 'compat/react']) expect(sources).toContain(`https://github.com/pyreon/pyreon/tree/main/examples/${dir}`)
  })
})

test.describe('/open', () => {
  test('every tile shows a number or says it is unavailable, never a blank', async ({ page }) => {
    await page.goto('/open')
    const values = await page.locator('[data-open-value]').allTextContents()
    expect(values.length).toBeGreaterThanOrEqual(16)
    for (const v of values) expect(v.trim()).toMatch(/^([\d.,]+|unavailable right now)$/)
    await expect(page.locator('#site-main time').first()).toHaveText(/\d{4}, \d\d:\d\d UTC$/)
  })

  test('the download chart island draws, or the page says the history is missing', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/open')
    const figure = page.locator('#site-main figure')
    if ((await figure.count()) === 0) {
      await expect(page.getByText('The download history is unavailable in this build.')).toBeVisible()
      return
    }
    await figure.scrollIntoViewIfNeeded()
    await expect(figure.locator('canvas, svg').first()).toBeVisible()
    expect(errors).toEqual([])
  })
})

test.describe('/discord and /newsletter', () => {
  // Built only while the channel has an address (docs/src/site-links.ts):
  // a redirect then, nothing at all before.
  for (const key of Object.keys(SITE_LINKS) as (keyof typeof SITE_LINKS)[]) {
    const target = SITE_LINKS[key]
    if (target === null) {
      test(`/${key} does not exist while the channel is closed`, async ({ page }) => {
        expect(existsSync(resolve(DIST, key, 'index.html')), `dist/${key}/index.html`).toBe(false)
        expect(existsSync(resolve(DIST, `${key}.html`)), `dist/${key}.html`).toBe(false)
        expect(readFileSync(resolve(DIST, 'sitemap.xml'), 'utf8')).not.toContain(`https://pyreon.dev/${key}<`)
        const res = await page.goto(`/${key}`)
        expect(res?.status()).toBe(404)
        await expect(page.locator('h1')).toContainText('signal not found')
      })
    } else {
      test(`/${key} forwards to the channel`, () => {
        const html = readFileSync(resolve(DIST, key, 'index.html'), 'utf8')
        expect(html).toContain('http-equiv="refresh"')
        expect(html).toContain(target)
      })
    }
  }
})

test.describe('contrast', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`every text node passes WCAG AA (${theme})`, async ({ browser }) => {
      test.setTimeout(120_000)
      const ctx = await themed(browser, theme)
      const page = await ctx.newPage()
      const failures: string[] = []
      for (const route of ROUTES) {
        await page.goto(route)
        await scrollThrough(page)
        await page.waitForTimeout(800)
        for (const f of await page.evaluate(auditContrast)) failures.push(`${route}: ${f}`)
      }
      expect(failures).toEqual([])
      await ctx.close()
    })
  }
})
