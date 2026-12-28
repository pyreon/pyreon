/**
 * Build-time image processing: content-hashed names, width de-duplication,
 * and the cross-build encode cache.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { removeAbandonedWrites } from '../image-processing'
import { processImage } from '../internal-server'

const disk = vi.hoisted(() => ({ full: false }))

// A disk that fills up while a cache entry is written: half of the bytes land, then the write fails.
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>()
  const writeFile: typeof fs.writeFile = async (path, data, options) => {
    if (!disk.full || !(data instanceof Uint8Array)) return fs.writeFile(path, data, options)
    await fs.writeFile(path, data.subarray(0, data.length / 2), options)
    throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' })
  }

  return { ...fs, writeFile, default: { ...fs, writeFile } }
})

const dirs: string[] = []
afterEach(() => {
  disk.full = false
  vi.restoreAllMocks()
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

async function png(dir: string, file: string, color: { r: number; g: number; b: number }) {
  const sharp = await import('sharp').then((m) => m.default ?? m)
  const buf = await sharp({
    create: { width: 800, height: 400, channels: 3, background: color },
  } as never)
    .png()
    .toBuffer()
  const path = join(dir, file)
  writeFileSync(path, buf)
  return path
}

function opts(cacheDir: string) {
  return {
    widths: [640, 1024, 1920],
    formats: ['webp' as const],
    qualityFor: () => 80,
    placeholderStrategy: 'none' as const,
    placeholderSize: 16,
    outSubDir: 'assets/img',
    cacheDir,
    serverBuild: false,
  }
}

function tmp() {
  const d = mkdtempSync(join(tmpdir(), 'zero-img-'))
  dirs.push(d)
  return d
}

describe('processImage (build)', () => {
  it('names carry a content hash, and widths that clamp together collapse to one', async () => {
    const d = tmp()
    const src = await png(d, 'hero.png', { r: 255, g: 0, b: 0 })
    const { image, files } = await processImage(src, opts(join(d, 'cache')))
    // 800px source: 640 and 800 (1024 and 1920 both clamp to 800).
    expect(image.sources.map((s) => s.width)).toEqual([640, 800])
    for (const s of image.sources) expect(s.src).toMatch(/^hero-[0-9a-f]{8}-\d+\.webp$/)
    expect(files.size).toBe(2)
  })

  it('two different images with the same file name get different names', async () => {
    const a = tmp()
    const b = tmp()
    const ra = await processImage(await png(a, 'hero.png', { r: 255, g: 0, b: 0 }), opts(join(a, 'c')))
    const rb = await processImage(await png(b, 'hero.png', { r: 0, g: 0, b: 255 }), opts(join(b, 'c')))
    const na = ra.image.sources.map((s) => s.src)
    const nb = rb.image.sources.map((s) => s.src)
    expect(na.some((n) => nb.includes(n))).toBe(false)
  })

  it('a second build reads encoded variants from the cache', async () => {
    const d = tmp()
    const cache = join(d, 'cache')
    const src = await png(d, 'hero.png', { r: 0, g: 128, b: 0 })
    await processImage(src, opts(cache))
    const entries = readdirSync(cache)
    expect(entries).toHaveLength(2)
    // Replace a cached entry: if the next build returns these bytes, it read
    // the cache rather than re-encoding.
    const marker = new Uint8Array([1, 2, 3])
    for (const e of entries) writeFileSync(join(cache, e), marker)
    const { files } = await processImage(src, opts(cache))
    for (const bytes of files.values()) expect([...bytes]).toEqual([1, 2, 3])
  })
})

describe('processImage (build): what the cache keeps', () => {
  const isWebp = (bytes: Uint8Array) => Buffer.from(bytes.subarray(8, 12)).toString() === 'WEBP'
  const encoder = async () => {
    const sharp = await import('sharp').then((m) => m.default ?? m)

    return vi.spyOn((sharp as unknown as { prototype: { toBuffer: () => Promise<Buffer> } }).prototype, 'toBuffer')
  }

  it('a failed encode ships the original for that build only: the next build encodes again', async () => {
    const d = tmp()
    const cache = join(d, 'cache')
    const src = await png(d, 'hero.png', { r: 200, g: 30, b: 30 })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const encode = await encoder()
    const build = () => processImage(src, { ...opts(cache), widths: [640] })

    encode.mockRejectedValue(new Error('out of memory'))
    const originals: string[] = []
    for (const times of [1, 2]) {
      const { files } = await build()

      expect([...files.values()]).toEqual([readFileSync(src)])
      originals.push(...files.keys())
      // Every build that ships the original says so, not only the first.
      expect(warn).toHaveBeenCalledTimes(times)
      expect(warn).toHaveBeenLastCalledWith(expect.stringContaining('could not encode hero.png as webp at 640px, shipping the original: Error: out of memory'))
    }

    encode.mockRestore()
    const { files } = await build()

    expect([...files.values()].map(isWebp)).toEqual([true])
    expect(warn).toHaveBeenCalledTimes(2)
    // A browser keeps a file for a year, so the original and the variant that replaces it never share a name.
    expect(originals[0]).toMatch(/^hero-[0-9a-f]{8}-640\.webp$/)
    expect(originals[1]).toBe(originals[0])
    expect([...files.keys()]).not.toContain(originals[0])
  })

  it('the server build names the files the client build emits, also when its own encode works', async () => {
    const d = tmp()
    const src = await png(d, 'hero.png', { r: 30, g: 30, b: 200 })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const encode = await encoder()
    const build = async (serverBuild: boolean) => {
      const { files } = await processImage(src, { ...opts(join(d, 'cache')), serverBuild })

      return [...files.keys()]
    }

    // One of the two widths fails, once.
    encode.mockRejectedValueOnce(new Error('out of memory'))
    const client = await build(false)

    expect(await build(true)).toEqual(client)
    expect(warn).toHaveBeenCalledTimes(1)

    // The next client build encodes both, and the server follows again.
    const repaired = await build(false)

    expect(repaired.filter((name) => !client.includes(name))).toHaveLength(1)
    expect(await build(true)).toEqual(repaired)
  })

  it('the server build never picks a name: its own failed encode changes nothing, also without a cache', async () => {
    const d = tmp()
    const src = await png(d, 'hero.png', { r: 90, g: 90, b: 0 })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    // No folder can be made below a file, so nothing is cached and the server build has to encode again.
    writeFileSync(join(d, 'file'), '')
    const build = async (serverBuild: boolean) => [...(await processImage(src, { ...opts(join(d, 'file', 'cache')), serverBuild })).files.keys()]
    const variants = await build(false)

    const encode = await encoder()
    encode.mockRejectedValue(new Error('out of memory'))
    expect(await build(true)).toEqual(variants)

    // The other way round: only the client build's encode fails.
    const originals = await build(false)
    encode.mockRestore()

    expect(originals).not.toEqual(variants)
    expect(await build(true)).toEqual(originals)
  })

  it('a server build in a process of its own names the files of the client build', async () => {
    const d = tmp()
    const cache = join(d, 'cache')
    const src = await png(d, 'hero.png', { r: 0, g: 90, b: 90 })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const encode = await encoder()
    const build = async (serverBuild: boolean) => {
      vi.resetModules()
      const fresh = await import('../image-processing')

      expect(fresh.processImage).not.toBe(processImage)

      return [...(await fresh.processImage(src, { ...opts(cache), serverBuild })).files.keys()]
    }

    // The encoder works again before the server build, and then it does not.
    encode.mockRejectedValueOnce(new Error('out of memory')).mockRejectedValueOnce(new Error('out of memory'))
    const originals = await build(false)

    expect(await build(true)).toEqual(originals)
    encode.mockRejectedValue(new Error('out of memory'))
    expect(await build(true)).toEqual(originals)

    // A client build that has the variants again takes the note away.
    encode.mockRestore()
    const variants = await build(false)

    expect(variants.some((name) => originals.includes(name))).toBe(false)
    expect(await build(true)).toEqual(variants)
    expect(readdirSync(cache).filter((name) => !name.endsWith('.bin'))).toEqual([])
  })

  it('the client build of the same process counts more than the notes in the folder', async () => {
    const d = tmp()
    const cache = join(d, 'cache')
    const src = await png(d, 'hero.png', { r: 90, g: 0, b: 90 })
    const build = async (serverBuild: boolean) => [...(await processImage(src, { ...opts(cache), serverBuild })).files.keys()]
    const variants = await build(false)
    // A folder in the place of the note: it exists, and deleting a file fails on it.
    for (const entry of readdirSync(cache)) mkdirSync(join(cache, `hero-${entry.replace('.bin', '.original')}`))

    expect(await build(false)).toEqual(variants)
    expect(await build(true)).toEqual(variants)

    // Another build that shares the folder has deleted the note.
    rmSync(cache, { recursive: true })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const encode = await encoder()
    encode.mockRejectedValue(new Error('out of memory'))
    const originals = await build(false)
    encode.mockRestore()
    rmSync(cache, { recursive: true })

    expect(originals).not.toEqual(variants)
    expect(await build(true)).toEqual(originals)
  })

  it.each([
    { files: ['a.png', 'b.png'], fails: 'first' },
    { files: ['a.png', 'b.png'], fails: 'second' },
    { files: ['x/hero.png', 'y/hero.png'], fails: 'first' },
    { files: ['x/hero.png', 'y/hero.png'], fails: 'second' },
  ])('the same picture as $files, the $fails one fails: the server names only files that the client build emits', async ({ files, fails }) => {
    const d = tmp()
    const cache = join(d, 'cache')
    for (const file of files) mkdirSync(dirname(join(d, file)), { recursive: true })
    const sources = [await png(d, files[0]!, { r: 7, g: 70, b: 70 }), join(d, files[1]!)]
    writeFileSync(sources[1]!, readFileSync(sources[0]!))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const encode = await encoder()
    const names = async (process: typeof processImage, src: string, serverBuild: boolean) => [
      ...(await process(src, { ...opts(cache), widths: [640], serverBuild })).files.keys(),
    ]

    const client: string[] = []
    for (const [i, src] of sources.entries()) {
      if (fails === (i === 0 ? 'first' : 'second')) encode.mockRejectedValueOnce(new Error('out of memory'))
      client.push(...(await names(processImage, src, false)))
      // A build encodes both at the same time, so neither finds the other one in the cache.
      for (const entry of readdirSync(cache)) if (entry.endsWith('.bin')) rmSync(join(cache, entry))
    }

    // One original and one variant.
    expect(new Set(client).size).toBe(2)
    vi.resetModules()
    const { processImage: otherProcess } = await import('../image-processing')
    for (const process of [processImage, otherProcess]) {
      for (const src of sources) expect(client).toContain((await names(process, src, true))[0])
    }
  })

  it('a build start removes what killed builds left behind, and nothing else', async () => {
    const cache = tmp()
    const uuid = '3f2b8c1e-0d5a-4c7b-9e64-1a2b3c4d5e6f'
    const files = { [`old.bin.tmp.${uuid}`]: 25, [`running.bin.tmp.${uuid}`]: 23, 'old.bin': 25, 'hero-old.original': 25 }
    for (const [file, hours] of Object.entries(files)) {
      writeFileSync(join(cache, file), 'x')
      const then = Date.now() / 1000 - hours * 3600
      utimesSync(join(cache, file), then, then)
    }

    await removeAbandonedWrites(cache)
    expect(readdirSync(cache).sort()).toEqual(['hero-old.original', 'old.bin', `running.bin.tmp.${uuid}`])
    // The first build has no folder yet.
    await expect(removeAbandonedWrites(join(cache, 'missing'))).resolves.toBeUndefined()
  })

  it('a write that stops half way leaves no entry', async () => {
    const d = tmp()
    const cache = join(d, 'cache')
    const src = await png(d, 'hero.png', { r: 0, g: 128, b: 0 })

    disk.full = true
    const first = await processImage(src, opts(cache))
    disk.full = false

    expect(readdirSync(cache)).toEqual([])
    const second = await processImage(src, opts(cache))
    expect(second.files).toEqual(first.files)
    expect([...second.files.values()].every(isWebp)).toBe(true)
  })

  it('an entry of an earlier version is not used, and the file gets a new name', async () => {
    const d = tmp()
    const cache = join(d, 'cache')
    const src = await png(d, 'hero.png', { r: 0, g: 0, b: 200 })
    const sharp = await import('sharp').then((m) => m.default ?? m)
    // The key before it had a version. Its entries can be wrong, and the key is in the URL, which browsers keep for a year.
    const old = createHash('sha256')
      .update(`${createHash('sha256').update(readFileSync(src)).digest('hex')}|640|webp|80|vips-${sharp.versions.vips}`)
      .digest('hex')

    mkdirSync(cache)
    writeFileSync(join(cache, `${old}.bin`), readFileSync(src))
    const { files } = await processImage(src, { ...opts(cache), widths: [640] })

    expect([...files.values()].map(isWebp)).toEqual([true])
    expect([...files.keys()][0]).not.toContain(old.slice(0, 8))
  })
})
