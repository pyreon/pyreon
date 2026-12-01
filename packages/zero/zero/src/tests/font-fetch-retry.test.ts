/**
 * Google Fonts self-hosting retries a failed download, and `onFetchError`
 * decides what a build does when it still fails: warn and use the CDN
 * (`'fallback'`, default) or fail with a `[Pyreon]` error (`'error'`).
 *
 * A CI docs build once fell back to the CDN on one `fetch failed`, built
 * green, and then failed Lighthouse on the font-swap layout shift.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fontPlugin } from '../font'

const CSS = "/* latin */\n@font-face { font-family: 'Inter'; src: url(https://fonts.gstatic.com/s/inter/v1/a.woff2) format('woff2'); }"

let root = ''

afterEach(async () => {
  vi.restoreAllMocks()
  if (root) await rm(root, { recursive: true, force: true })
  root = ''
})

async function runBuildStart(
  onFetchError: 'fallback' | 'error' | undefined,
  failures: number,
): Promise<{ plugin: { transformIndexHtml(html: string): string }; cssCalls: () => number; warn: ReturnType<typeof vi.spyOn> }> {
  root = await mkdtemp(join(tmpdir(), 'pyreon-font-retry-'))
  let cssCalls = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.startsWith('https://fonts.googleapis.com/')) {
      cssCalls++
      if (cssCalls <= failures) throw new TypeError('fetch failed')
      return new Response(CSS, { status: 200 })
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
  plugin.configResolved({ command: 'build', root, base: '/' })
  await plugin.buildStart()

  return { plugin, cssCalls: () => cssCalls, warn }
}

describe('fontPlugin — download retries and onFetchError', () => {
  it('retries a failed download and self-hosts when a later attempt succeeds', async () => {
    const { plugin, cssCalls, warn } = await runBuildStart(undefined, 2)
    expect(cssCalls()).toBe(3)
    expect(warn).not.toHaveBeenCalled()
    const html = plugin.transformIndexHtml('<html><head></head><body></body></html>')
    expect(html).toContain('/assets/fonts/')
    expect(html).not.toContain('fonts.googleapis.com/css2')
  })

  it("falls back to the CDN with a warning after 3 failed attempts (default 'fallback')", async () => {
    const { plugin, cssCalls, warn } = await runBuildStart(undefined, Infinity)
    expect(cssCalls()).toBe(3)
    const message = warn.mock.calls.flat().join('\n')
    expect(message).toContain('FAILED after 3 attempts')
    expect(message).toContain('fetch failed')
    expect(plugin.transformIndexHtml('<html><head></head><body></body></html>')).toContain(
      'https://fonts.googleapis.com/css2',
    )
  })

  it("fails the build with a [Pyreon] error after 3 failed attempts when onFetchError is 'error'", async () => {
    await expect(runBuildStart('error', Infinity)).rejects.toThrow(
      /^\[Pyreon\] fontPlugin: self-hosting Google Fonts failed after 3 attempts \(fetch failed\)/,
    )
    expect(vi.mocked(globalThis.fetch).mock.calls.filter(([u]) => String(u).includes('googleapis'))).toHaveLength(3)
  })

  it("does not fail an 'error' build whose retry succeeded", async () => {
    const { cssCalls, warn } = await runBuildStart('error', 1)
    expect(cssCalls()).toBe(2)
    expect(warn).not.toHaveBeenCalled()
  })
})
