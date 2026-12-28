/**
 * A real `vite build` of a `?optimize` import. Nothing else in the repo
 * builds one (the ssr-showcase probe deliberately avoids it), so this is the
 * only check that the emitted files and the descriptor the page imports agree.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'
import { testCacheDir } from '../vite-test-cache'
import { afterAll, expect, it, vi } from 'vitest'
import { imagePlugin } from '../../image-plugin'

const root = mkdtempSync(join(tmpdir(), 'zero-img-build-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

it('emits content-hashed variants and a descriptor that points at them', async () => {
  const sharp = await import('sharp').then((m) => m.default ?? m)
  writeFileSync(
    join(root, 'hero.png'),
    await sharp({ create: { width: 800, height: 400, channels: 3, background: { r: 9, g: 9, b: 9 } } } as never)
      .png()
      .toBuffer(),
  )
  // What a build that was killed two days ago has left in the cache.
  const cache = join(root, 'node_modules/.cache/pyreon-zero-images')
  const abandoned = join(cache, 'key.bin.tmp.3f2b8c1e')
  mkdirSync(cache, { recursive: true })
  writeFileSync(abandoned, '')
  utimesSync(abandoned, Date.now() / 1000 - 172_800, Date.now() / 1000 - 172_800)
  writeFileSync(join(root, 'main.js'), "import hero from './hero.png?optimize'\nexport const src = hero.srcset\n")

  await build({
    cacheDir: testCacheDir(),
    root,
    configFile: false,
    logLevel: 'error',
    plugins: [imagePlugin({ widths: [640, 1920], placeholder: 'none' })],
    build: { outDir: 'dist', emptyOutDir: true, rollupOptions: { input: join(root, 'main.js') } },
  })

  const emitted = readdirSync(join(root, 'dist/assets/img')).sort()
  expect(emitted).toHaveLength(2)
  for (const f of emitted) expect(f).toMatch(/^hero-[0-9a-f]{8}-(640|800)\.webp$/)
  const js = readdirSync(join(root, 'dist/assets')).find((f) => f.endsWith('.js'))!
  const bundle = readFileSync(join(root, 'dist/assets', js), 'utf8')
  for (const f of emitted) expect(bundle).toContain(`/assets/img/${f}`)
  expect(readdirSync(cache).filter((f) => !f.endsWith('.bin'))).toEqual([])
}, 120_000)

it('a space in the file name does not split the srcset', async () => {
  const sharp = await import('sharp').then((m) => m.default ?? m)
  const input = { create: { width: 100, height: 50, channels: 3, background: { r: 90, g: 9, b: 9 } } } as never
  writeFileSync(join(root, 'my hero.png'), await sharp(input).png().toBuffer())
  writeFileSync(join(root, 'space.js'), "import hero from './my hero.png?optimize'\nexport const srcset = hero.srcset\n")
  await build({
    cacheDir: testCacheDir(),
    root,
    configFile: false,
    logLevel: 'error',
    plugins: [imagePlugin({ widths: [40, 100], placeholder: 'none' })],
    build: { outDir: 'dist-space', emptyOutDir: true, ssr: true, rollupOptions: { input: join(root, 'space.js') } },
  })
  const js = readdirSync(join(root, 'dist-space')).find((f) => /\.m?js$/.test(f))!
  const { srcset } = (await import(/* @vite-ignore */ pathToFileURL(join(root, 'dist-space', js)).href)) as { srcset: string }

  expect(srcset).toMatch(/^\/assets\/img\/my%20hero-[0-9a-f]{8}-40\.webp 40w, \/assets\/img\/my%20hero-[0-9a-f]{8}-100\.webp 100w$/)
}, 120_000)

it('client and server bundle name the same files when an encode failed only in the client build', async () => {
  const sharp = await import('sharp').then((m) => m.default ?? m)
  writeFileSync(
    join(root, 'late.png'),
    await sharp({ create: { width: 800, height: 400, channels: 3, background: { r: 9, g: 90, b: 9 } } } as never)
      .png()
      .toBuffer(),
  )
  writeFileSync(join(root, 'late.js'), "import late from './late.png?optimize'\nexport const src = late.srcset\n")
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const names = async (outDir: string, ssr: boolean) => {
    await build({
      cacheDir: testCacheDir(),
      root,
      configFile: false,
      logLevel: 'error',
      plugins: [imagePlugin({ widths: [640], placeholder: 'none' })],
      build: { outDir, emptyOutDir: true, ssr, rollupOptions: { input: join(root, 'late.js') } },
    })
    const files = readdirSync(join(root, outDir), { recursive: true }).map(String)
    const js = files.find((f) => /\.m?js$/.test(f))!

    return { emitted: files.filter((f) => f.endsWith('.webp')), named: readFileSync(join(root, outDir, js), 'utf8').match(/late-[0-9a-f]{8}-640\.webp/g) }
  }
  const encode = vi.spyOn((sharp as unknown as { prototype: { toBuffer: () => Promise<Buffer> } }).prototype, 'toBuffer')

  encode.mockRejectedValueOnce(new Error('out of memory'))
  const client = await names('dist-client', false)
  const server = await names('dist-server', true)

  expect(client.emitted).toEqual([join('assets/img', client.named![0]!)])
  expect(server.named).toEqual(client.named)
  expect(warn).toHaveBeenCalledTimes(1)
  vi.restoreAllMocks()
}, 120_000)
