/**
 * The hydration of a stored page (one rendered page answered for more
 * addresses) is in the client of an app that stores pages, and only there. An
 * app without them keeps the one line that reads what a page states, so a page
 * cache the build cannot see still shows the right address.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

const FIXTURE = resolve(import.meta.dirname, 'fixture-stored-page')
const DIST = join(FIXTURE, 'dist')

/** All the JavaScript a browser can load, as built for `mode`. */
async function clientOf(mode: 'ssr' | 'isr' | 'spa'): Promise<string> {
  await rm(DIST, { recursive: true, force: true })
  await build({
    cacheDir: testCacheDir(),
    root: FIXTURE,
    configFile: false,
    logLevel: 'error',
    plugins: [pyreon(), ...zeroPlugin({ mode, ...(mode === 'isr' ? { isr: { revalidate: 60 } } : {}) })],
    resolve: { conditions: ['bun'] },
    build: { outDir: 'dist', emptyOutDir: true, minify: false },
  })
  const assets = join(DIST, mode === 'spa' ? '' : 'client', 'assets')

  return readdirSync(assets)
    .filter((file) => file.endsWith('.js'))
    .map((file) => readFileSync(join(assets, file), 'utf-8'))
    .join('\n')
}

afterAll(async () => {
  await rm(DIST, { recursive: true, force: true })
})

describe('the hydration of a stored page in the client build', () => {
  const clients: Record<string, string> = {}
  beforeAll(async () => {
    for (const mode of ['ssr', 'isr', 'spa'] as const) clients[mode] = await clientOf(mode)
  }, 180_000)

  it.each([
    ['isr', true, true],
    ['ssr', false, true],
    ['spa', false, false],
  ])('%s: the hydration %s, what the page states %s', (mode, hydrates, reads) => {
    const client = clients[mode]!
    expect(client).toContain('STORED_PAGE_HOME')
    expect(client.includes('function _hydrateStored')).toBe(hydrates)
    expect(client.includes('pyreon-query')).toBe(reads)
  })
})
