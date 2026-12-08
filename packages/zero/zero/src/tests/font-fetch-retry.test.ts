/**
 * Google Fonts self-hosting retries a failed download, and `onFetchError`
 * decides what a build does when it still fails: fail with a `[Pyreon]`
 * error (`'error'`, the default since #4993) or, only when the app opts in,
 * warn and use the CDN (`'fallback'`). The network is stubbed throughout.
 *
 * A CI docs build once fell back to the CDN on one `fetch failed`, built
 * green, and then failed Lighthouse on the font-swap layout shift; and a
 * silent fallback ships HTML that sends every visitor's IP to Google. A 200
 * that is not a usable stylesheet (empty body, a proxy's HTML block page)
 * is a failure too, and is never cached.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fontCacheKey, fontPlugin, googleFontsUrl, resolveGoogleFont } from '../font'
import { _setFontFetchBackoffForTests } from '../internal-server'

const CSS = "/* latin */\n@font-face { font-family: 'Inter'; src: url(https://fonts.gstatic.com/s/inter/v1/a.woff2) format('woff2'); }"
const CSS_TYPE = { 'Content-Type': 'text/css; charset=utf-8' }
const HTML = '<html><head></head><body></body></html>'

let root = ''
const envKeys = ['PYREON_FONT_CACHE_DIR', 'PYREON_FONT_FETCH_ERROR'] as const
const savedEnv: Record<string, string | undefined> = {}

beforeEach(() => {
  _setFontFetchBackoffForTests([0, 0, 0])
  for (const k of envKeys) savedEnv[k] = process.env[k]
  for (const k of envKeys) delete process.env[k]
})

afterEach(async () => {
  _setFontFetchBackoffForTests()
  vi.restoreAllMocks()
  for (const k of envKeys) {
    if (savedEnv[k] === undefined) delete process.env[k]
    else process.env[k] = savedEnv[k]
  }
  if (root) await rm(root, { recursive: true, force: true })
  root = ''
})

type CssReply = () => Response

const ok: CssReply = () => new Response(CSS, { status: 200, headers: CSS_TYPE })

async function runBuildStart(
  onFetchError: 'fallback' | 'error' | undefined,
  failures: number,
  command: 'build' | 'serve' = 'build',
  reply: CssReply = ok,
): Promise<{
  plugin: { transformIndexHtml(html: string): string }
  cssCalls: () => number
  warn: ReturnType<typeof vi.spyOn>
}> {
  root ||= await mkdtemp(join(tmpdir(), 'pyreon-font-retry-'))
  let cssCalls = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.startsWith('https://fonts.googleapis.com/')) {
      cssCalls++
      if (cssCalls <= failures) throw new TypeError('fetch failed')

      return reply()
    }

    return new Response(new Uint8Array([0x77, 0x4f, 0x46, 0x32, 1, 2, 3]), { status: 200 })
  })
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const plugin = fontPlugin({
    google: ['Inter:wght@400'],
    fallbackAdjust: false,
    ...(onFetchError ? { onFetchError } : {}),
  }) as unknown as {
    configResolved(c: { command: string; root: string; base: string }): void
    buildStart(): Promise<void>
    transformIndexHtml(html: string): string
  }
  plugin.configResolved({ command, root, base: '/' })
  await plugin.buildStart()

  return { plugin, cssCalls: () => cssCalls, warn }
}

const PYREON_FAILURE = /^\[Pyreon\] fontPlugin: self-hosting Google Fonts failed after 4 attempts/

describe('fontPlugin — download retries and onFetchError', () => {
  it('retries a failed download and self-hosts when a later attempt succeeds, with no Google host left in the HTML', async () => {
    const { plugin, cssCalls, warn } = await runBuildStart(undefined, 3)
    expect(cssCalls()).toBe(4)
    expect(warn).not.toHaveBeenCalled()
    const html = plugin.transformIndexHtml(HTML)
    expect(html).toContain('/assets/fonts/')
    // No stylesheet, preconnect or dns-prefetch to Google once self-hosted.
    expect(html).not.toContain('fonts.googleapis.com')
    expect(html).not.toContain('fonts.gstatic.com')
  })

  it('fails the build by default after 4 failed attempts, with a [Pyreon] error that says how to fix it (#4993)', async () => {
    const run = runBuildStart(undefined, Infinity)
    await expect(run).rejects.toThrow(PYREON_FAILURE)
    const message = await run.catch((e: Error) => e.message)
    expect(message).toContain("every visitor's IP address to Google")
    // Both call forms, where vendored files go, and the cache caveat.
    expect(message).toContain('zero({ font: { ... } })')
    expect(message).toContain('fontPlugin({ ... })')
    expect(message).toContain('public/fonts/')
    expect(message).toContain("local: [{ family: 'Inter', src: '/fonts/inter-400.woff2', weight: 400 }]")
    expect(message).toContain('node_modules/.cache/zero-fonts')
    expect(message).toContain('PYREON_FONT_CACHE_DIR')
    expect(message).toContain("onFetchError: 'fallback'")
    expect(vi.mocked(globalThis.fetch).mock.calls.filter(([u]) => String(u).includes('googleapis'))).toHaveLength(4)
  })

  it('waits 1 s, 3 s, 9 s between attempts and clears the 60 s deadline', async () => {
    _setFontFetchBackoffForTests()
    const realSetTimeout = globalThis.setTimeout
    const delays: number[] = []
    let deadline: ReturnType<typeof setTimeout> | undefined
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      delays.push(ms ?? 0)
      const id = realSetTimeout(fn, ms === 60_000 ? ms : 0)
      if (ms === 60_000) deadline = id

      return id
    }) as typeof setTimeout)
    const cleared = vi.spyOn(globalThis, 'clearTimeout')
    await expect(runBuildStart(undefined, Infinity)).rejects.toThrow(PYREON_FAILURE)
    expect(delays.filter((d) => d !== 60_000 && d !== 0)).toEqual([1000, 3000, 9000])
    expect(cleared.mock.calls.some(([id]) => id === deadline)).toBe(true)
  })

  it("fails the build with an explicit onFetchError: 'error' too", async () => {
    await expect(runBuildStart('error', Infinity)).rejects.toThrow(PYREON_FAILURE)
  })

  it("falls back to the CDN with a warning only when the app opts in with onFetchError: 'fallback'", async () => {
    const { plugin, cssCalls, warn } = await runBuildStart('fallback', Infinity)
    expect(cssCalls()).toBe(4)
    const message = warn.mock.calls.flat().join('\n')
    expect(message).toContain('FAILED after 4 attempts')
    expect(message).toContain("onFetchError: 'fallback'")
    expect(message).toContain('fetch failed')
    expect(plugin.transformIndexHtml(HTML)).toContain('https://fonts.googleapis.com/css2')
  })

  it('does not fail a build whose retry succeeded', async () => {
    const { cssCalls, warn } = await runBuildStart(undefined, 1)
    expect(cssCalls()).toBe(2)
    expect(warn).not.toHaveBeenCalled()
  })

  it('dev stays lenient: no download, no error, the CDN link', async () => {
    const { plugin, cssCalls, warn } = await runBuildStart(undefined, Infinity, 'serve')
    expect(cssCalls()).toBe(0)
    expect(warn).not.toHaveBeenCalled()
    expect(plugin.transformIndexHtml(HTML)).toContain('https://fonts.googleapis.com/css2')
  })
})

describe('a 200 that is not a usable stylesheet is a failure, never a CDN link', () => {
  it.each([
    ['an empty body', () => new Response('', { status: 200, headers: CSS_TYPE })],
    [
      'an HTML block page (corporate proxy)',
      () => new Response('<html><body>Blocked by policy</body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
    ],
    ['CSS without @font-face', () => new Response('body { color: red }', { status: 200, headers: CSS_TYPE })],
  ])('%s fails the default build and caches nothing', async (_name, reply) => {
    await expect(runBuildStart(undefined, 0, 'build', reply)).rejects.toThrow(PYREON_FAILURE)
    expect(existsSync(join(root, 'node_modules', '.cache', 'zero-fonts'))).toBe(false)
  })

  it('a stylesheet that still points at a Google host after rewriting fails the default build', async () => {
    const leftover = () =>
      new Response(`${CSS}\n@import url("https://fonts.googleapis.com/css2?family=Roboto");`, { status: 200, headers: CSS_TYPE })
    await expect(runBuildStart(undefined, 0, 'build', leftover)).rejects.toThrow(PYREON_FAILURE)
  })

  // The host is compared exactly, from the parsed URL: a name that merely
  // CONTAINS a Google host is another host, or a path, and must not fail a build.
  it('a lookalike host or a path that contains the name is not a Google host', async () => {
    const lookalike = () =>
      new Response(
        `${CSS}\n/* mirror https://fonts.gstatic.com.example.org/a.woff2 and https://cdn.example.org/fonts.gstatic.com/b.woff2 */`,
        { status: 200, headers: CSS_TYPE },
      )
    const { plugin } = await runBuildStart(undefined, 0, 'build', lookalike)
    expect(plugin.transformIndexHtml(HTML)).toContain('/assets/fonts/')
  })

  it("an empty body with the explicit 'fallback' links the CDN (by choice) and warns", async () => {
    const { plugin, warn } = await runBuildStart('fallback', 0, 'build', () => new Response('', { status: 200, headers: CSS_TYPE }))
    expect(warn.mock.calls.flat().join('\n')).toContain('FAILED')
    expect(plugin.transformIndexHtml(HTML)).toContain('https://fonts.googleapis.com/css2')
  })

  it('a poisoned cache entry (no font files) is dropped and the fonts downloaded again', async () => {
    root = await mkdtemp(join(tmpdir(), 'pyreon-font-retry-'))
    const cacheDir = join(root, 'node_modules', '.cache', 'zero-fonts')
    await mkdir(cacheDir, { recursive: true })
    const key = fontCacheKey(googleFontsUrl([resolveGoogleFont('Inter:wght@400')], 'swap'))
    await writeFile(join(cacheDir, `${key}.json`), JSON.stringify({ css: '<html>Blocked</html>', fontFiles: [] }))
    const { plugin, cssCalls } = await runBuildStart(undefined, 0)
    expect(cssCalls()).toBe(1)
    const html = plugin.transformIndexHtml(HTML)
    expect(html).toContain('/assets/fonts/')
    expect(html).not.toContain('Blocked')
    expect(html).not.toContain('fonts.googleapis.com')
  })
})

describe('environment', () => {
  it('PYREON_FONT_CACHE_DIR moves the download cache (shared by app roots, kept by CI)', async () => {
    const shared = await mkdtemp(join(tmpdir(), 'pyreon-font-shared-'))
    try {
      process.env.PYREON_FONT_CACHE_DIR = shared
      await runBuildStart(undefined, 0)
      expect((await readdir(shared)).some((f) => f.endsWith('.json'))).toBe(true)
      expect(existsSync(join(root, 'node_modules', '.cache', 'zero-fonts'))).toBe(false)
      // A second app root, no network: served from the shared cache.
      await rm(root, { recursive: true, force: true })
      root = ''
      const { plugin, cssCalls } = await runBuildStart(undefined, Infinity)
      expect(cssCalls()).toBe(0)
      expect(plugin.transformIndexHtml(HTML)).toContain('/assets/fonts/')
    } finally {
      await rm(shared, { recursive: true, force: true })
    }
  })

  it("PYREON_FONT_FETCH_ERROR=fallback opts in to the CDN; an explicit onFetchError wins over it", async () => {
    process.env.PYREON_FONT_FETCH_ERROR = 'fallback'
    const { plugin } = await runBuildStart(undefined, Infinity)
    expect(plugin.transformIndexHtml(HTML)).toContain('https://fonts.googleapis.com/css2')
    vi.restoreAllMocks()
    await expect(runBuildStart('error', Infinity)).rejects.toThrow(PYREON_FAILURE)
  })

  it('an unknown PYREON_FONT_FETCH_ERROR value is a [Pyreon] error', async () => {
    process.env.PYREON_FONT_FETCH_ERROR = 'ignore'
    await expect(runBuildStart(undefined, 0)).rejects.toThrow(/PYREON_FONT_FETCH_ERROR must be 'fallback' or 'error'/)
  })
})
