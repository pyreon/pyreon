/**
 * Every file that a zero plugin emits has to be named under the base the app
 * is built with: a sub-path, a CDN, `./` or none. Real `vite build`s and a dev
 * server of one small app with an optimized image, a favicon set, a local font
 * and an OG image, and each URL in the page and in the client bundle must lead to a file
 * that the build has written.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build, createServer } from 'vite'
import { afterAll, describe, expect, it } from 'vitest'
import type { RenderMode } from '../../types'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'
import { DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from './dev-server-budget'

const SITE = 'https://site.example'
const FIXTURE = resolve(import.meta.dirname, 'fixture-asset-base')
const scratch = mkdtempSync(join(tmpdir(), 'pyreon-asset-base-'))

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true })
  // The image cache.
  rmSync(join(FIXTURE, 'node_modules'), { recursive: true, force: true })
})

const config = (base: string | undefined, mode: RenderMode) => ({
  root: FIXTURE,
  configFile: false as const,
  logLevel: 'error' as const,
  ...(base === undefined ? {} : { base }),
  plugins: [
    pyreon(),
    ...zeroPlugin({
      mode,
      image: { widths: [40, 100], formats: ['avif', 'webp'] },
      favicon: { source: 'src/icon.svg', locales: { de: { source: 'src/icon-de.svg' } } },
      font: { local: [{ family: 'Own', src: '/fonts/own.woff2' }] },
      og: { templates: [{ name: 'card', background: { color: '#112233' }, layers: [] }] },
      seo: {
        sitemap: { origin: SITE, useSsgPaths: true },
        rss: { title: 'Feed', origin: SITE, items: [{ title: 'About', link: '/about' }] },
      },
      ai: { name: 'App', description: 'An app', origin: SITE },
    }),
  ],
  resolve: { conditions: ['bun'] },
})

async function buildApp(base: string | undefined, mode: RenderMode) {
  const dist = mkdtempSync(join(scratch, 'dist-'))
  await build({ cacheDir: testCacheDir(), ...config(base, mode), build: { outDir: dist, emptyOutDir: true, minify: false } })
  const files = readdirSync(dist, { recursive: true }).map(String)
  const chunk = files.find((file) => file.endsWith('.js') && readFileSync(join(dist, file), 'utf8').includes('hero-'))!

  return {
    dist,
    html: readFileSync(join(dist, 'index.html'), 'utf8'),
    chunk,
    client: readFileSync(join(dist, chunk), 'utf8'),
    images: files.filter((file) => /hero-[0-9a-f]{8}-\d+\.(avif|webp)$/.test(file)).map((file) => file.split('/').at(-1)!).sort(),
  }
}

/** Every URL in `text` that names a file `pattern` matches, without its query. */
const urls = (text: string, pattern: string) => [...text.matchAll(new RegExp(`[^\\s"'\`(,=|]*${pattern}`, 'g'))].map((m) => m[0])

const HERO = 'hero-[0-9a-f]{8}-\\d+\\.(?:avif|webp)'

/** What the head of the `/about` page says about the page itself, and the links that it makes with `faviconLinks()`. */
const aboutPage = (html: string) => ({
  addresses: [...html.matchAll(/<(?:link rel="(canonical|alternate)"(?: hreflang="([^"]*)")? href|meta property="(og:url|og:image)" content)="([^"]*)"/g)].map(
    ([, rel, locale, property, url]) => `${locale ?? rel ?? property} ${url}`,
  ),
  icons: [...html.matchAll(/id="helper ([^"]*)"/g)].map((m) => m[1]!),
})

/** Five icon links, and the font in its preload link and its `@font-face` rule. */
const HEAD = '(?:favicon[\\w-]*\\.(?:svg|png)|apple-touch-icon\\.png|site\\.webmanifest|own\\.woff2)'

describe('URLs of emitted files under each base', () => {
  it.each([
    { base: undefined, assets: '/', page: '/' },
    { base: '/app/', assets: '/app/', page: '/app/' },
    { base: 'https://cdn.example.com/x/', assets: 'https://cdn.example.com/x/', page: '/' },
  ])('ssg, base $base: the page and the client bundle name files that exist', async ({ base, assets, page }) => {
    const app = await buildApp(base, 'ssg')
    const inPage = urls(app.html, HERO)
    const inClient = urls(app.client, HERO)
    const inHead = urls(app.html, HEAD)

    // Two widths in two formats, each in a srcset of the page and of the client bundle.
    expect(app.images).toHaveLength(4)
    for (const named of [inPage, inClient]) {
      expect([...new Set(named.map((url) => url.split('/').at(-1)))].sort()).toEqual(app.images)
    }
    expect(app.html).toMatch(/srcset="[^"]*hero-[^"]* 40w, [^"]*hero-[^"]* 100w"/i)
    expect(inHead).toHaveLength(7)
    for (const url of [...inPage, ...inClient, ...inHead]) {
      expect(url.startsWith(assets), url).toBe(true)
      expect(existsSync(join(app.dist, url.slice(assets.length))), url).toBe(true)
    }

    // The OG image is part of the page's own address.
    expect(app.html).toContain(`<meta property="og:image" content="${page}og/card.png"`)
    expect(existsSync(join(app.dist, 'og/card.png'))).toBe(true)

    const about = aboutPage(readFileSync(join(app.dist, 'about/index.html'), 'utf8'))
    expect(about.addresses.sort()).toEqual([
      `canonical https://site.example${page}about`,
      `de https://site.example${page}de/about`,
      `en https://site.example${page}about`,
      `og:image ${page}og/card.png`,
      `og:url https://site.example${page}about`,
      `x-default https://site.example${page}about`,
    ])
    // The sitemap, the feed and the files for AI agents name the page as its canonical URL does.
    const written = (file: string) => readFileSync(join(app.dist, file), 'utf8')

    expect([...written('sitemap.xml').matchAll(/<loc>([^<]*)/g)].map((m) => m[1]).sort()).toEqual([
      `${SITE}${page === '/' ? '' : page}`,
      `${SITE}${page}about`,
    ])
    expect(written('rss.xml')).toContain(`<link>${SITE}${page}about</link>`)
    expect(written('llms.txt')).toContain(`[/about](${SITE}${page}about)`)
    expect(written('llms.txt')).toContain(`(${SITE}${page}llms-full.txt)`)
    expect(JSON.parse(written('.well-known/openapi.json')).servers).toEqual([{ url: `${SITE}${page}`.replace(/\/$/, '') }])
    expect(about.icons).toHaveLength(5)
    for (const url of about.icons) {
      expect(url.startsWith(`${page}de/`), url).toBe(true)
      expect(existsSync(join(app.dist, url.slice(page.length))), url).toBe(true)
    }

    // A browser reads the icons of a manifest from the manifest's own folder.
    for (const folder of ['', 'de/']) {
      const manifest = JSON.parse(readFileSync(join(app.dist, folder, 'site.webmanifest'), 'utf8')) as { icons: Array<{ src: string }> }
      const icon = new URL(manifest.icons[0]!.src, `https://site.example/app/${folder}site.webmanifest`).pathname

      expect(icon).toBe(`/app/${folder}icon-192.png`)
      expect(existsSync(join(app.dist, folder, 'icon-192.png'))).toBe(true)
    }
  }, 120_000)

  it('spa, base ./: the client bundle finds the images from its own address, in any folder', async () => {
    const app = await buildApp('./', 'spa')
    const relative = [...app.client.matchAll(/new URL\(["']([^"']*)["'], import\.meta\.url\)/g)].map((m) => m[1]!).filter((url) => url.includes('hero-'))
    const found = relative.map((url) => new URL(url, `https://site.example/any/folder/${app.chunk}`).pathname)

    expect([...new Set(found)].sort()).toEqual(app.images.map((file) => `/any/folder/assets/img/${file}`))
    expect(urls(app.client, HERO).every((url) => relative.includes(url))).toBe(true)
    expect(urls(app.html, HEAD)).toHaveLength(7)
    for (const url of urls(app.html, HEAD)) expect(existsSync(join(app.dist, url.replace(/^\.\//, ''))), url).toBe(true)
  }, 120_000)

  it('dev, base /app/: the page names files that the dev server answers', async () => {
    // Not `localhost`: another dev server can have the same port on the other address family, and would answer instead.
    const server = await createServer({ cacheDir: testCacheDir(), ...config('/app/', 'ssr'), server: { port: 0, host: '127.0.0.1' } })
    try {
      await server.listen()
      const { port } = server.httpServer!.address() as { port: number }
      const get = (path: string) => devFetch(`http://127.0.0.1:${port}${path}`)
      const html = await (await get('/app/')).text()
      const image = html.match(/<img src="([^"]*hero\.png)"/)![1]!
      const og = html.match(/property="og:image" content="([^"]+)"/)![1]!

      expect(image).toMatch(/^\/app\/@fs\/.*hero\.png$/)
      expect(og).toBe('/app/og/card.png')
      expect(urls(html, HEAD)).toHaveLength(7)
      expect(urls(html, HEAD).every((url) => url.startsWith('/app/'))).toBe(true)
      for (const url of [image, og, ...urls(html, HEAD), '/app/de/icon-192.png']) {
        const response = await get(url)

        expect(`${response.status} ${response.headers.get('content-type')}`, url).toMatch(/^200 (image\/|font\/woff2|application\/manifest\+json)/)
      }
      const about = aboutPage(await (await get('/app/about')).text())

      expect(about.addresses).toContain('canonical https://site.example/app/about')
      expect(about.addresses).toContain('og:image /app/og/card.png')
      expect(about.icons).toContain('/app/de/favicon.svg')
      expect(await (await get('/app/llms.txt')).text()).toContain(`[/about](${SITE}/app/about)`)
      const bytes = async (path: string) => Buffer.from(await (await get(path)).arrayBuffer())

      expect((await bytes('/app/de/icon-192.png')).equals(await bytes('/app/icon-192.png'))).toBe(false)
    } finally {
      await server.close()
    }
  }, DEV_SERVER_TEST_TIMEOUT_MS)
})
