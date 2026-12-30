/** SVGs are drawn one after the other, whatever asks for them; other pictures are drawn together. */
import { readdirSync, readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { drawPicture, inTurn, NoTurn } from '../draw-svg'

/** A drawing that lasts until `finish` is called. */
function drawing(): { draw: () => Promise<string>; finish: (error?: Error) => void; started: () => boolean } {
  let started = false
  let finish: (error?: Error) => void = () => {}
  const done = new Promise<string>((resolve, reject) => {
    finish = (error) => (error ? reject(error) : resolve('drawn'))
  })

  return { draw: () => ((started = true), done), finish: (error) => finish(error), started: () => started }
}

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

describe('inTurn', () => {
  it('starts a drawing when the one before it is done, also when that one failed', async () => {
    const [a, b, c] = [drawing(), drawing(), drawing()]
    const all = Promise.allSettled([inTurn(a.draw), inTurn(b.draw), inTurn(c.draw)])
    await settle()
    expect([a, b, c].map((d) => d.started())).toEqual([true, false, false])
    a.finish(new Error('no picture'))
    await settle()
    expect([a, b, c].map((d) => d.started())).toEqual([true, true, false])
    b.finish()
    c.finish()
    expect((await all).map((r) => r.status)).toEqual(['rejected', 'fulfilled', 'fulfilled'])
  })

  it('is one line for every copy of the module in a process', async () => {
    vi.resetModules()
    const other = await import('../draw-svg')
    expect(other.inTurn).not.toBe(inTurn)
    const [a, b] = [drawing(), drawing()]
    const all = Promise.all([inTurn(a.draw), other.inTurn(b.draw)])
    await settle()
    expect(b.started()).toBe(false)
    a.finish()
    b.finish()
    expect(await all).toEqual(['drawn', 'drawn'])
  })

  it('does not wait behind more drawings than it has patience for', async () => {
    const [a, b, c] = [drawing(), drawing(), drawing()]
    const patience = { most: 1, wait: 60_000 }
    const all = Promise.all([inTurn(a.draw), inTurn(b.draw, patience)])
    await expect(inTurn(c.draw, patience)).rejects.toBeInstanceOf(NoTurn)
    a.finish()
    b.finish()
    expect(await all).toEqual(['drawn', 'drawn'])
    expect(c.started()).toBe(false)
  })

  it('leaves the line when its time is over, and the next one moves up', async () => {
    const [a, b, c] = [drawing(), drawing(), drawing()]
    const first = inTurn(a.draw)
    const late = inTurn(b.draw, { most: 9, wait: 5 })
    const next = inTurn(c.draw)
    await expect(late).rejects.toThrow('[Pyreon] Too many pictures')
    a.finish()
    c.finish()
    expect(await Promise.all([first, next])).toEqual(['drawn', 'drawn'])
    expect(b.started()).toBe(false)
  })
})

describe('drawPicture', () => {
  const picture = (format: string) => (() => ({ metadata: async () => ({ format }) })) as never

  it('draws an SVG in its turn and other pictures together, by what sharp says they are', async () => {
    const [svg, second, png, jpeg] = [drawing(), drawing(), drawing(), drawing()]
    const others = [drawPicture(picture('png'), 'a.svg', png.draw), drawPicture(picture('jpeg'), 'b.png', jpeg.draw)]
    await settle()
    const svgs = [drawPicture(picture('svg'), 'c.png', svg.draw), drawPicture(picture('svg'), 'd.svg', second.draw)]
    await settle()
    expect([png, jpeg, svg, second].map((d) => d.started())).toEqual([true, true, true, false])
    for (const d of [png, jpeg, svg, second]) d.finish()
    expect(await Promise.all([...others, ...svgs])).toEqual(['drawn', 'drawn', 'drawn', 'drawn'])
  })
})

describe('every way from zero to sharp', () => {
  let dir = ''
  let now = 0
  let most = 0
  let drawn = 0

  /** Stands in for sharp and counts the SVGs that are drawn at the same time. */
  const counting = Object.assign(
    (input: unknown) => {
      let svg = typeof input === 'string' ? input.endsWith('.svg') : Buffer.isBuffer(input) && input.includes('<svg')
      const draw = async <T>(result: T): Promise<T> => {
        if (!svg) return result
        drawn++
        most = Math.max(most, ++now)
        await new Promise((resolve) => setTimeout(resolve, 2))
        now--

        return result
      }
      const same = () => pipeline
      const pipeline: Record<string, unknown> = {
        ...Object.fromEntries(['resize', 'png', 'webp', 'jpeg', 'avif', 'blur'].map((name) => [name, same])),
        composite: (layers: { input: Buffer }[]) => ((svg ||= layers.some((layer) => layer.input.includes('<svg'))), pipeline),
        metadata: () => draw({ format: svg ? 'svg' : 'png' }),
        stats: () => draw({ dominant: { r: 1, g: 2, b: 3 } }),
        toBuffer: () => draw(Buffer.from('picture')),
      }

      return pipeline
    },
    { versions: { vips: '0' } },
  )

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'pyreon-draw-svg-'))
    for (const name of ['icon', 'dark', 'photo']) await writeFile(join(dir, `${name}.svg`), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  })

  beforeEach(() => {
    now = most = drawn = 0
    vi.resetModules()
    vi.doMock('sharp', () => ({ default: counting }))
  })

  afterEach(() => {
    vi.doUnmock('sharp')
    vi.resetModules()
  })

  afterAll(() => rm(dir, { recursive: true, force: true }))

  it('is a file that draws in turn', () => {
    const src = resolve(import.meta.dirname, '..')
    // `sharp.ts` loads it for the others and draws nothing itself.
    const gets = /^\s*(?![/*\s]).*(?:await import\('sharp'\)|\b(?:loadSharp|drawWithSharp)\()/m
    const files = readdirSync(src).filter((name) => name.endsWith('.ts') && name !== 'sharp.ts' && gets.test(readFileSync(join(src, name), 'utf8')))
    expect(files.toSorted()).toEqual(['favicon.ts', 'image-processing.ts', 'og-image-render.ts', 'og-route-shared.ts'])
    for (const name of files) expect([name, readFileSync(join(src, name), 'utf8').includes("from './draw-svg'")]).toEqual([name, true])
  })

  it('draws one SVG at a time when all of them ask at once', async () => {
    const { faviconPlugin } = await import('../favicon')
    const { generatePlaceholder, processImage } = await import('../image-processing')
    const { renderOgImage } = await import('../og-image-render')
    const { rasterizeOgSvg } = await import('../og-route-shared')
    const favicon = (): Promise<unknown> => {
      const plugin = faviconPlugin({ source: 'icon.svg', darkSource: 'dark.svg' }) as any
      plugin.configResolved({ root: dir, base: '/', command: 'build' })

      return plugin.generateBundle.call({ emitFile() {}, error: (text: string) => expect.unreachable(text) })
    }
    const icon = async (): Promise<unknown> => {
      const plugin = faviconPlugin({ source: 'icon.svg', devSource: true }) as any
      const vite = { root: dir, base: '/', command: 'serve' }
      plugin.configResolved(vite)
      let handler: (...args: unknown[]) => Promise<void> = async () => {}
      plugin.configureServer({ config: vite, middlewares: { use: (fn: typeof handler) => (handler = fn) }, watcher: { add() {}, on() {} } })

      return await Promise.all(
        ['/favicon-32x32.png', '/favicon.ico'].map((url) => new Promise((end) => void handler({ url }, { setHeader() {}, end }, end))),
      )
    }
    const photo = join(dir, 'photo.svg')
    const template = { name: 'a', background: 'photo.svg', layers: [{ text: 'a' }] } as never
    const ways: Record<string, () => Promise<unknown>> = {
      favicon,
      icon,
      blur: () => generatePlaceholder(photo, 'blur', 8),
      color: () => generatePlaceholder(photo, 'color', 8),
      variants: () =>
        processImage(photo, { cacheDir: dir, formats: ['webp', 'avif'], widths: [1, 2], qualityFor: () => 80, placeholderStrategy: 'none', placeholderSize: 8 } as never),
      template: () => renderOgImage(template, 'en', dir),
      card: () => rasterizeOgSvg('<svg/>', 1, 1),
    }
    const counts: Record<string, number> = {}
    for (const [name, way] of Object.entries(ways)) {
      const before = drawn
      await Promise.all([way(), way()])
      counts[name] = drawn - before
    }
    expect(Object.entries(counts).filter(([, count]) => count < 2)).toEqual([])
    await Promise.all(Object.values(ways).map((way) => way()))
    expect(most).toBe(1)
  })
})
