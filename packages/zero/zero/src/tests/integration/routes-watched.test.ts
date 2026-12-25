/**
 * A real dev server hears of an edited, a deleted and a new route file, also
 * where Vite watches without macOS's file events, as on Linux.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createServer } from 'vite'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'
import { DEV_SERVER_BOOT_TIMEOUT_MS } from './dev-server-budget'

const PAGE = `export default function Page() { return 'a page' }\n`
const WAIT = { timeout: 15_000, interval: 250 }

let root: string

beforeEach(() => {
  root = mkdtempSync(join(import.meta.dirname, '.tmp-routes-watched-'))
  mkdirSync(join(root, 'src/routes/admin'), { recursive: true })
  writeFileSync(join(root, 'src/routes/index.ts'), PAGE)
  writeFileSync(join(root, 'src/routes/admin/index.ts'), PAGE)
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

it.each([
  ['fs.watch', { useFsEvents: false }],
  ['polling', { useFsEvents: false, usePolling: true, interval: 50 }],
] as const)('hears of route files with %s', async (_, watch) => {
  const server = await createServer({
    cacheDir: testCacheDir(),
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [pyreon(), zeroPlugin({ mode: 'ssr' })],
    resolve: { conditions: ['bun'] },
    ssr: { resolve: { conditions: ['bun'] } },
    optimizeDeps: { noDiscovery: true },
    server: { port: 0, watch },
  })
  const seen: string[] = []
  server.watcher.on('all', (event, file) => seen.push(`${event} ${file.slice(root.length + 1)}`))
  try {
    // Written again until the watcher, which starts on its own, has seen one edit.
    let edits = 0
    await vi.waitFor(() => {
      writeFileSync(join(root, 'src/routes/admin/index.ts'), `${PAGE}// edit ${(edits += 1)}\n`)
      expect(seen).toContain('change src/routes/admin/index.ts')
    }, WAIT)

    rmSync(join(root, 'src/routes/admin/index.ts'))
    await vi.waitFor(() => expect(seen).toContain('unlink src/routes/admin/index.ts'), WAIT)

    writeFileSync(join(root, 'src/routes/about.ts'), PAGE)
    await vi.waitFor(() => expect(seen).toContain('add src/routes/about.ts'), WAIT)
  } finally {
    await server.close()
  }
}, DEV_SERVER_BOOT_TIMEOUT_MS)
