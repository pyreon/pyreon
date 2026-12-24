/**
 * A directory has one `_layout` file, whatever its extension: a real `vite
 * build` in every mode and a real dev server stop on a second one and name both.
 * The dev server serves the page again once one of them is gone.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { build, createServer, type InlineConfig } from 'vite'
import { zeroPlugin, type ZeroUserConfig } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'
import { DEV_SERVER_BOOT_TIMEOUT_MS, DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from './dev-server-budget'

const BOTH = '"admin/_layout.ts" and "admin/_layout.tsx": a directory has one _layout file'
const LAYOUT = `import { RouterView } from '@pyreon/router'\nexport function layout() { return RouterView({}) }\n`

const FILES = {
  'index.html': '<!doctype html><html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--><script type="module" src="/src/entry-client.ts"></script></body></html>',
  'src/entry-client.ts': `import { routes } from 'virtual:zero/routes'\nimport { startClient } from '@pyreon/zero/client'\nstartClient({ routes })\n`,
  'src/routes/admin/_layout.ts': LAYOUT,
  'src/routes/admin/_layout.tsx': LAYOUT,
  'src/routes/admin/index.ts': `export default function Admin() { return 'the admin page' }\n`,
}

let root: string

const config = (mode: ZeroUserConfig['mode'] = 'ssr'): InlineConfig => ({
  root,
  configFile: false,
  logLevel: 'silent',
  plugins: [pyreon(), zeroPlugin({ mode })],
  resolve: { conditions: ['bun'] },
  ssr: { resolve: { conditions: ['bun'] } },
})

beforeAll(() => {
  root = mkdtempSync(join(import.meta.dirname, '.tmp-one-special-file-'))
  for (const [file, source] of Object.entries(FILES)) {
    mkdirSync(join(root, file, '..'), { recursive: true })
    writeFileSync(join(root, file), source)
  }
})

afterAll(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

it.each(['spa', 'ssg', 'ssr', 'isr', 'auto'] as const)("mode '%s': the build stops and names both files", async (mode) => {
  await expect(build({ cacheDir: testCacheDir(), ...config(mode) })).rejects.toThrow(BOTH)
}, DEV_SERVER_TEST_TIMEOUT_MS)

// Without a watcher (`null`) the server is not told that a file is gone, as in some containers and on network drives.
it.each([
  ['with a file watcher', {}],
  ['without a file watcher', { watch: null }],
] as const)('the dev server names both files, and serves the page once one is gone, %s', async (_, watched) => {
  const second = 'src/routes/admin/_layout.ts'
  writeFileSync(join(root, second), FILES[second])
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const server = await createServer({ cacheDir: testCacheDir(), ...config(), optimizeDeps: { noDiscovery: true }, server: { port: 0, ...watched } })
  try {
    await server.listen()
    const { port } = server.httpServer!.address() as { port: number }
    const page = async () => {
      const response = await devFetch(`http://localhost:${port}/admin`, { headers: { accept: 'text/html' } }, () => `port=${port}`)

      return { status: response.status, body: await response.text() }
    }
    const refused = await page()
    expect(refused.status).toBe(500)
    expect(refused.body.replaceAll('&quot;', '"')).toContain(BOTH)

    rmSync(join(root, second))
    await vi.waitFor(async () => expect(await page()).toMatchObject({ status: 200, body: expect.stringContaining('the admin page') }), { timeout: 10_000, interval: 200 })
  } finally {
    await server.close()
  }
}, DEV_SERVER_BOOT_TIMEOUT_MS)
