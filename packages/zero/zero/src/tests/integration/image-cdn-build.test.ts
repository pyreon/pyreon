/**
 * `imagePlugin({ cdn })` in a real `vite build` and on a dev server: a provider is given an address that the CDN can fetch, the
 * original is there.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build, createServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { cdnProviders, type ImageCdnProvider, imagePlugin, type ProcessedImage } from '../../image-plugin'
import { testCacheDir } from '../vite-test-cache'
import { DEV_SERVER_TEST_TIMEOUT_MS } from './dev-server-budget'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'zero-img-cdn-')))
type Images = { hero: ProcessedImage; pub: ProcessedImage }

beforeAll(async () => {
  const sharp = await import('sharp').then((m) => m.default ?? m)
  const png = (r: number) => sharp({ create: { width: 100, height: 50, channels: 3, background: { r, g: 9, b: 9 } } }).png().toBuffer()
  mkdirSync(join(root, 'public'))
  writeFileSync(join(root, 'public/pub.png'), await png(200))
  writeFileSync(join(root, 'my hero.png'), await png(9))
  writeFileSync(join(root, 'main.js'), "import hero from './my hero.png?optimize'\nimport pub from '/pub.png?optimize'\nexport { hero, pub }\nglobalThis.images = [hero, pub]\n")
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

const config = (cdn: ImageCdnProvider, base = '/app/') => ({
  root,
  base,
  configFile: false as const,
  logLevel: 'error' as const,
  plugins: [imagePlugin({ widths: [40, 100], formats: ['avif', 'webp'], placeholder: 'none', cdn })],
})

let builds = 0

async function buildImages(cdn: ImageCdnProvider, base?: string) {
  const outDir = `dist-${builds++}`
  const input = join(root, 'main.js')
  await build({ cacheDir: testCacheDir(), ...config(cdn, base), build: { outDir, rollupOptions: { input } } })
  await build({ cacheDir: testCacheDir(), ...config(cdn, base), build: { outDir: `${outDir}-server`, ssr: true, copyPublicDir: false, rollupOptions: { input } } })
  const read = (dir: string) => readdirSync(join(root, dir), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name))
  const files = read(outDir)
  const code = (paths: string[]) => paths.filter((f) => /\.m?js$/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n')
  const server = read(`${outDir}-server`)

  return {
    files: files.filter((f) => !f.endsWith('.js')).map((f) => f.slice(join(root, outDir).length)).sort(),
    client: code(files),
    server: code(server),
    images: (await import(/* @vite-ignore */ pathToFileURL(server.find((f) => /\.m?js$/.test(f))!).href)) as Images,
  }
}

describe('imagePlugin({ cdn })', () => {
  it('gives the provider the address of the original in the deployed app, and ships the original', async () => {
    const cdn = vi.fn<ImageCdnProvider>((src, { width, format }) => `https://img.example.com${src}?w=${width}&f=${format}`)
    const app = await buildImages(cdn)
    const [shipped, pub] = app.files as [string, string]

    expect(app.files).toHaveLength(2)
    expect(shipped).toMatch(/^\/assets\/img\/my hero-[0-9a-f]{8}\.png$/)
    expect(pub).toBe('/pub.png')
    expect(readFileSync(join(root, `dist-${builds - 1}`, shipped)).equals(readFileSync(join(root, 'my hero.png')))).toBe(true)

    // A client and a server build: the same two addresses, without the base and safe in a srcset.
    const hero = encodeURI(shipped)
    expect([...new Set(cdn.mock.calls.map(([src]) => src))].sort()).toEqual([hero, pub])
    expect(new Set(cdn.mock.calls.map(([, { base }]) => base))).toEqual(new Set(['/app/']))
    expect(app.images.hero).toMatchObject({
      src: `https://img.example.com${hero}?w=100&f=webp`,
      srcset: `https://img.example.com${hero}?w=40&f=webp 40w, https://img.example.com${hero}?w=100&f=webp 100w`,
      width: 100,
      height: 50,
      formats: [
        { type: 'image/avif', srcset: `https://img.example.com${hero}?w=40&f=avif 40w, https://img.example.com${hero}?w=100&f=avif 100w` },
        { type: 'image/webp', srcset: `https://img.example.com${hero}?w=40&f=webp 40w, https://img.example.com${hero}?w=100&f=webp 100w` },
      ],
    })
    expect(app.images.pub.src).toBe('https://img.example.com/pub.png?w=100&f=webp')
    expect(app.client).toContain(app.images.hero.src)
    expect(app.client).not.toContain(root)
    expect(JSON.stringify(app.images)).not.toContain(root)
  }, 120_000)

  it('under the base ./ a service that reads from the site is given a path from its root', async () => {
    const { images, client } = await buildImages(cdnProviders.vercel(), './')
    const address = '/_vercel/image?url=%2Fpub.png&w=100&q=80'

    expect(images.pub.src).toBe(address)
    // Vite gives a server build the base `/`, so only the client build has the relative one.
    expect(client).toContain(address)
  }, 120_000)

  it.each([
    ['everything', () => null],
    ['one format', ((src, { format }) => (format === 'avif' ? null : `https://img.example.com${src}`)) as ImageCdnProvider],
  ])('a provider that returns null for %s leaves the image to the local build', async (_, cdn) => {
    const app = await buildImages(cdn)
    const variants = [...app.images.hero.sources, ...app.images.pub.sources].map(({ src }) => src)

    expect(variants).toHaveLength(8)
    expect(variants.map((src) => decodeURI(src).replace('/app/', '/')).sort()).toEqual(app.files.filter((f) => f !== '/pub.png'))
    expect(app.client + JSON.stringify(app.images)).not.toContain(root)
  }, 120_000)

  it('dev gives the page the image itself, because no CDN has it yet', async () => {
    const cdn = vi.fn<ImageCdnProvider>(() => 'https://img.example.com/x')
    const server = await createServer({ cacheDir: testCacheDir(), ...config(cdn), server: { middlewareMode: true, ws: false }, appType: 'custom' })
    try {
      const { hero, pub } = (await server.ssrLoadModule('/main.js')) as Images

      expect(hero.src).toMatch(/^\/app\/@fs\/.*my hero\.png$/)
      expect(pub.src).toBe('/app/pub.png')
      expect(cdn).not.toHaveBeenCalled()
    } finally {
      await server.close()
    }
  }, DEV_SERVER_TEST_TIMEOUT_MS)
})

describe('cdnProviders', () => {
  const opts = { width: 640, quality: 80, format: 'webp', base: '/app/' } as const
  const src = '/assets/img/my%20hero-1a2b3c4d.png'

  it('a CDN of its own host reads the path right behind its prefix', () => {
    expect(cdnProviders.imgix('shop')(src, opts)).toBe(`https://shop.imgix.net${src}?w=640&q=80&fm=webp&auto=format`)
    expect(cdnProviders.bunny('zone')(src, opts)).toBe(`https://zone.b-cdn.net${src}?width=640&quality=80`)
    expect(cdnProviders.cloudinary('me')(src, opts)).toBe(`https://res.cloudinary.com/me/image/upload/w_640,q_80,f_webp${src}`)
  })

  it.each([
    ['/', src],
    ['/app/', `/app${src}`],
    ['https://cdn.example.com/x/', `https://cdn.example.com/x${src}`],
  ])('Vercel reads the image from the site, under the base %s', (base, url) => {
    expect(cdnProviders.vercel()(src, { ...opts, base })).toBe(`/_vercel/image?url=${encodeURIComponent(url)}&w=640&q=80`)
  })
})
