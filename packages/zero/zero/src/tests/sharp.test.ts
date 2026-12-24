/**
 * What a build says when sharp cannot do its work: not installed, installed and
 * not loading, or a file it cannot draw. The last one runs the real sharp over
 * damaged files.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type FaviconPluginConfig, faviconPlugin } from '../favicon'
import { generatePlaceholder } from '../image-processing'
import { renderOgImage } from '../og-image-render'

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="red"/></svg>'

let dir = ''
let warnings: string[] = []

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pyreon-sharp-'))
  await writeFile(join(dir, 'icon.svg'), SVG)
  await writeFile(join(dir, 'dark.svg'), SVG.replace('red', 'blue'))
  await writeFile(join(dir, 'damaged.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><rect')
  await writeFile(join(dir, 'damaged.png'), 'no picture')
})

afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
})

beforeEach(() => {
  warnings = []
  vi.spyOn(console, 'warn').mockImplementation((text: string) => void warnings.push(text))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.doUnmock('sharp')
  vi.resetModules()
})

/** A fresh `sharp.ts` over a `sharp` whose import fails with `message`. */
async function withoutSharp(message: string): Promise<typeof import('../sharp')> {
  vi.resetModules()
  vi.doMock('sharp', () => {
    throw new Error(message)
  })

  return await import('../sharp')
}

const MISSING = "Cannot find package 'sharp' imported from /app/a.js"
const OTHER_PLATFORM = 'Could not load the "sharp" module using the linux-x64 runtime'

/** The files a build with this plugin emits, and the errors it stops with. */
async function build(config: Record<string, unknown>, plugin = faviconPlugin): Promise<{ files: string[]; errors: string[] }> {
  const files: string[] = []
  const errors: string[] = []
  const favicon = plugin({ source: 'icon.svg', ...config } as never) as any
  favicon.configResolved({ root: dir, base: '/', command: 'build' })
  const context = {
    emitFile: (file: { fileName: string }) => files.push(file.fileName),
    error: (text: string) => {
      errors.push(text)
      throw new Error(text)
    },
  }
  await favicon.generateBundle.call(context).catch(() => {})

  return { files, errors }
}

describe('sharp that is not there', () => {
  it('not installed: says so once for each thing that does not happen', async () => {
    const { loadSharp } = await withoutSharp(MISSING)
    expect(await loadSharp('images will not be optimized')).toBeNull()
    expect(await loadSharp('images will not be optimized')).toBeNull()
    expect(await loadSharp('favicons will not be generated')).toBeNull()
    expect(warnings.map((text) => text.trim())).toEqual([
      '[Pyreon] images will not be optimized: `sharp` is not installed. Install it: bun add -D sharp (or npm/pnpm/yarn)',
      '[Pyreon] favicons will not be generated: `sharp` is not installed. Install it: bun add -D sharp (or npm/pnpm/yarn)',
    ])
  })

  it('installed and not loading: gives its error, and no command that would not help', async () => {
    const { drawWithSharp } = await withoutSharp(OTHER_PLATFORM)
    expect(await drawWithSharp('images will not be optimized', 'a.png', async () => 1)).toBeNull()
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('`sharp` is installed and does not load')
    expect(warnings[0]).not.toContain('Install it')
  })

  it.each([
    [MISSING, '`sharp` is not installed. Install it: bun add -D sharp'],
    [OTHER_PLATFORM, '`sharp` is installed and does not load'],
  ])('a configured favicon stops the build with the reason: %s', async (message, reason) => {
    await withoutSharp(message)
    const { faviconPlugin: fresh } = await import('../favicon')
    const { files, errors } = await build({}, fresh)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain(reason)
    expect(errors[0]).toContain('Source: icon.svg')
    expect(files).toEqual([])
  })

  it('an icon that zero found by itself does not stop the build', async () => {
    await withoutSharp(MISSING)
    const { faviconPlugin: fresh } = await import('../favicon')
    const { files, errors } = await build({ autoDetected: true }, fresh)
    expect(errors).toEqual([])
    expect(files).toEqual([])
    expect(warnings.join()).toContain('was auto-detected, and no favicons are generated from it')
    expect(warnings.join()).toContain('bun add -D sharp')
  })
})

describe('a file that sharp cannot draw', () => {
  const saysWhy = (what: string): void => {
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain(`sharp could not draw ${what}`)
    expect(warnings[0]).not.toContain('not installed')
    expect(warnings[0]!.split(': ').at(-1)).not.toBe('')
  }

  it('a favicon: told once for the whole set', async () => {
    const { files } = await build({ source: 'damaged.svg' })
    expect(files).toEqual(['favicon.svg', 'site.webmanifest'])
    saysWhy(`the favicons of ${join(dir, 'damaged.svg')}`)
  })

  it('the dark favicon: the light ones are there', async () => {
    const { files } = await build({ darkSource: 'damaged.png' })
    expect(files).toContain('favicon.ico')
    expect(files.some((name) => name.includes('light'))).toBe(true)
    expect(files.filter((name) => name.includes('dark') && name.endsWith('.png'))).toEqual([])
    saysWhy(`the favicons of ${join(dir, 'damaged.png')}`)
  })

  it('the background of an OG image', async () => {
    expect(await renderOgImage({ name: 'default', background: 'gone.png' } as never, 'en', dir)).toBeNull()
    saysWhy('the OG image "default"')
  })

  it.each(['blur', 'color'] as const)('a placeholder of the kind %s', async (strategy) => {
    expect(await generatePlaceholder(join(dir, 'damaged.png'), strategy, 8)).toContain('data:image/svg+xml')
    saysWhy(`the placeholder of ${join(dir, 'damaged.png')}`)
  })
})

describe('the dev server', () => {
  /** What a request for `url` gets: the bytes, or `null` when the plugin leaves it to the next one. */
  async function get(url: string, config: Partial<FaviconPluginConfig> = {}): Promise<Uint8Array | null> {
    const favicon = faviconPlugin({ source: 'icon.svg', ...config }) as any
    const vite = { root: dir, base: '/', command: 'serve' }
    favicon.configResolved(vite)
    let handler: ((req: unknown, res: unknown, next: () => void) => Promise<void>) | undefined
    const use = (fn: typeof handler): void => void (handler = fn)
    favicon.configureServer({ config: vite, middlewares: { use }, watcher: { add() {}, on() {} } })

    return await new Promise((resolve, reject) => {
      const res = { setHeader() {}, end: (body: Uint8Array) => resolve(body) }
      handler!({ url }, res, () => resolve(null)).catch(reject)
    })
  }

  const PNG = [0x89, 0x50, 0x4e, 0x47]

  it('draws an icon, with and without the badge for development', async () => {
    const plain = await get('/favicon-32x32.png')
    const badge = await get('/favicon-32x32.png', { devSource: true })
    expect([...plain!.subarray(0, 4)]).toEqual(PNG)
    expect([...badge!.subarray(0, 4)]).toEqual(PNG)
    expect([...badge!]).not.toEqual([...plain!])
    expect([...(await get('/favicon.ico'))!.subarray(0, 4)]).toEqual([0, 0, 1, 0])
    expect(warnings).toEqual([])
  })

  it.each(['/favicon-32x32.png', '/favicon.ico'])('goes on when the source of %s is damaged, and says why', async (url) => {
    expect(await get(url, { source: 'damaged.svg' })).toBeNull()
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain(`sharp could not draw the favicons of ${join(dir, 'damaged.svg')}`)
  })
})

describe('files that sharp can draw', () => {
  const SIZES = ['favicon-16x16.png', 'favicon-32x32.png', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png']

  it('one source: every size, the icon file and the manifest', async () => {
    const { files } = await build({})
    expect(files.toSorted()).toEqual([...SIZES, 'favicon.ico', 'favicon.svg', 'site.webmanifest'].toSorted())
    expect(warnings).toEqual([])
  })

  it('a light and a dark source: each size three times', async () => {
    const { files } = await build({ darkSource: 'dark.svg' })
    const themed = (theme: string): string[] => [
      `favicon-${theme}-16x16.png`,
      `favicon-${theme}-32x32.png`,
      `apple-touch-icon-${theme}.png`,
      `icon-${theme}-192.png`,
      `icon-${theme}-512.png`,
    ]
    expect(files.toSorted()).toEqual(
      [...SIZES, ...themed('light'), ...themed('dark'), 'favicon-light.svg', 'favicon-dark.svg', 'favicon.ico', 'favicon.svg', 'site.webmanifest'].toSorted(),
    )
  })

  it('an OG image of each format', async () => {
    const template = { name: 'default', background: { color: '#123456' }, layers: [{ text: 'Hi' }], width: 40, height: 20 }
    const png = await renderOgImage(template as never, 'en', dir)
    const jpeg = await renderOgImage({ ...template, format: 'jpeg' } as never, 'en', dir)
    expect([...png!.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
    expect([...jpeg!.subarray(0, 2)]).toEqual([0xff, 0xd8])
    expect(warnings).toEqual([])
  })
})
