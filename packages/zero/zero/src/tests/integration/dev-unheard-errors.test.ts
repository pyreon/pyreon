/**
 * `zero dev`: an error in a request that nothing waits for is written to the
 * terminal once, and the dev server goes on. vitest listens for such errors
 * itself, so its listeners are taken off for the time of a test.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { createLogger, createServer, type UserConfig } from 'vite'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'
import { DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from './dev-server-budget'

const ROOT = resolve(import.meta.dirname, '.tmp-fixture-dev-unheard-errors')
const LINE = '[Pyreon] An error in a promise that nothing waited for:'

beforeAll(() => {
  mkdirSync(join(ROOT, 'src/routes'), { recursive: true })
  writeFileSync(join(ROOT, 'index.html'), '<!doctype html><html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>')
  writeFileSync(join(ROOT, 'src/routes/index.ts'), `import { h } from '@pyreon/core'

const save = async () => {
  throw new Error('not saved')
}

export const loader = () => {
  void save()

  return {}
}

export default () => h('main', null, 'the page')
`)
  writeFileSync(join(ROOT, 'src/routes/failed.ts'), `import { h } from '@pyreon/core'

const load = async () => {
  throw new Error('not loaded')
}

export const loader = async () => {
  const data = load()
  data.finally(() => {})

  return await data
}

export default () => h('main', null, 'never')
`)
})

afterAll(() => rm(ROOT, { recursive: true, force: true }))

// The errors reach either event of the process, and an app's own listener for one of them comes first.
const EVENTS = ['unhandledRejection', 'uncaughtException'] as const

const node = process as unknown as {
  listeners(event: string): Array<() => void>
  removeAllListeners(event: string): void
  on(event: string, listener: () => void): void
}

const others = new Map<string, Array<() => void>>()

beforeEach(() => {
  for (const event of EVENTS) {
    others.set(event, node.listeners(event))
    node.removeAllListeners(event)
  }
})

afterEach(() => {
  for (const event of EVENTS) {
    node.removeAllListeners(event)
    for (const listener of others.get(event) ?? []) node.on(event, listener)
  }
})

async function dev(server: UserConfig['server'] = {}) {
  const written: string[] = []
  const customLogger = createLogger('silent')
  customLogger.error = (text) => void written.push(text)
  const vite = await createServer({
    cacheDir: testCacheDir(),
    root: ROOT,
    configFile: false,
    customLogger,
    plugins: [pyreon(), ...zeroPlugin({ mode: 'ssr' })],
    resolve: { conditions: ['bun'] },
    ssr: { resolve: { conditions: ['bun'] } },
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { port: 0, host: '127.0.0.1', ...server },
  })

  return { vite, written }
}

it('writes the error once, with its place in the source, and answers on', async () => {
  const { vite, written } = await dev()
  try {
    await vite.listen()
    const { port } = vite.httpServer!.address() as { port: number }
    const get = async () => (await devFetch(`http://127.0.0.1:${port}/`, '/', { headers: { accept: 'text/html' } })).text()
    expect(await get()).toContain('the page')
    const ours = () => written.filter((text) => text.includes(LINE))
    await vi.waitFor(() => expect(ours()).toHaveLength(1), { timeout: 5000 })
    expect(ours()[0]).toContain('Error: not saved')
    expect(ours()[0]).toContain('src/routes/index.ts:4')
    expect(await get()).toContain('the page')
  } finally {
    await vite.close()
  }
  expect(node.listeners('unhandledRejection')).toEqual([])
}, DEV_SERVER_TEST_TIMEOUT_MS)

it('does not write the error of a failed page a second time', async () => {
  const { vite, written } = await dev()
  try {
    await vite.listen()
    const { port } = vite.httpServer!.address() as { port: number }
    const get = (path: string) => devFetch(`http://127.0.0.1:${port}${path}`, path, { headers: { accept: 'text/html' } })
    expect((await get('/failed')).status).toBe(500)
    // Its own error comes after the one of the failed page.
    await get('/')
    await vi.waitFor(() => expect(written.join()).toContain('Error: not saved'), { timeout: 5000 })
    expect(written.filter((text) => text.includes('Error: not loaded'))).toEqual([expect.stringContaining('SSR error while rendering /failed')])
  } finally {
    await vite.close()
  }
}, DEV_SERVER_TEST_TIMEOUT_MS)

it('a restart goes on listening, and closing the last server ends it', async () => {
  const { vite } = await dev()
  try {
    await vite.listen()
    await vite.restart()
    expect(node.listeners('unhandledRejection')).toHaveLength(1)
  } finally {
    await vite.close()
  }
  expect(node.listeners('unhandledRejection')).toEqual([])
}, DEV_SERVER_TEST_TIMEOUT_MS)

it('in middleware mode the process belongs to the program that started Vite', async () => {
  const { vite } = await dev({ middlewareMode: true })
  expect(node.listeners('unhandledRejection')).toEqual([])
  await vite.close()
}, DEV_SERVER_TEST_TIMEOUT_MS)
