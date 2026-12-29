/**
 * The `.env` files of an app through real Vite: the server code of `vite dev`
 * reads them from `process.env`, a change is there after the restart that Vite
 * does by itself, and a build reads the files of its own `mode` and `envDir`
 * for the pages as for the browser. No value without a public prefix is in
 * what a build writes.
 */
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build, createServer, type ViteDevServer } from 'vite'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'
import { DEV_SERVER_BOOT_TIMEOUT_MS, DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from './dev-server-budget'

const HERE = resolve(import.meta.dirname, '.tmp-fixture-env-files')
const APP = join(HERE, 'app')
const ENV = join(HERE, 'env')
const KEYS = ['ENVF_SECRET', 'ENVF_SHELL', 'ENVF_GONE', 'APP_TITLE', 'ZERO_PUBLIC_NAME']

let server: ViteDevServer | undefined

beforeAll(() => {
  cpSync(resolve(import.meta.dirname, 'fixture-build'), APP, { recursive: true })
  writeFileSync(
    join(APP, 'index.html'),
    '<!DOCTYPE html><html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--><script type="module" src="/src/entry-client.ts"></script></body></html>',
  )
  writeFileSync(
    join(APP, 'src/entry-client.ts'),
    `import { startClient } from '@pyreon/zero/client'
import { routes } from 'virtual:zero/routes'

startClient({ routes })`,
  )
  mkdirSync(ENV)
  mkdirSync(join(APP, 'src/routes/api'))
  writeFileSync(
    join(APP, 'src/routes/api/values.ts'),
    `export const GET = () => Response.json(${JSON.stringify(KEYS.slice(0, 3))}.map((key) => process.env[key] ?? null))`,
  )
  writeFileSync(
    join(APP, 'src/routes/index.ts'),
    `import { h } from '@pyreon/core'
import { useLoaderData } from '@pyreon/router'
import { publicEnv } from '@pyreon/zero/env'

export const loader = async () => ({ length: (process.env.ENVF_SECRET ?? '').length })

export default function Home() {
  const data = useLoaderData()
  return h('h1', null, () => ['length', data().length, publicEnv().NAME, import.meta.env.APP_TITLE].join(' '))
}`,
  )
  // An app may read the files in its config too. After a restart it has to see the new values.
  writeFileSync(
    join(APP, 'vite.config.mjs'),
    `import { loadEnv } from 'vite'
export default ({ mode }) => ({ define: { __IN_CONFIG__: JSON.stringify(loadEnv(mode, import.meta.dirname, '').ENVF_SECRET) } })`,
  )
})

afterEach(async () => {
  await server?.close()
  server = undefined
  vi.unstubAllEnvs()
  for (const key of KEYS) delete process.env[key]
})

afterAll(() => rmSync(HERE, { recursive: true, force: true }))

describe('dev server', () => {
  it(
    'server code has the values of the files, and the changed ones after the restart',
    async () => {
      // As for a developer: zero fills nothing in a test run.
      vi.stubEnv('VITEST', undefined)
      process.env.ENVF_SHELL = 'shell'
      writeFileSync(join(APP, '.env'), 'ENVF_SECRET=one\nENVF_SHELL=file\nENVF_GONE=here')
      server = await createServer({
        cacheDir: testCacheDir(),
        root: APP,
        configFile: join(APP, 'vite.config.mjs'),
        logLevel: 'silent',
        plugins: [pyreon(), ...zeroPlugin()],
        resolve: { conditions: ['bun'] },
        ssr: { resolve: { conditions: ['bun'] } },
        server: { port: 0, host: '127.0.0.1' },
      })
      await server.listen()
      const values = async () => {
        const { port } = server!.httpServer!.address() as AddressInfo
        const res = await devFetch(`http://127.0.0.1:${port}/api/values`, 'values of an API route')

        return res.json()
      }
      const inConfig = () => server!.config.define?.__IN_CONFIG__
      expect(await values()).toEqual(['one', 'shell', 'here'])
      expect(inConfig()).toBe('"one"')

      writeFileSync(join(APP, '.env'), 'ENVF_SECRET=two\nENVF_SHELL=file2')
      await vi.waitFor(() => expect(inConfig()).toBe('"two"'), { timeout: 20_000, interval: 50 })
      expect(await vi.waitFor(values, { timeout: 20_000, interval: 50 })).toEqual(['two', 'shell', null])

      // A new file, as somebody makes it who has just read which keys are missing.
      writeFileSync(join(APP, '.env.local'), 'ENVF_SECRET=three')
      await vi.waitFor(() => expect(inConfig()).toBe('"three"'), { timeout: 20_000, interval: 50 })
      expect(await vi.waitFor(values, { timeout: 20_000, interval: 50 })).toEqual(['three', 'shell', null])
      rmSync(join(APP, '.env.local'))
    },
    DEV_SERVER_TEST_TIMEOUT_MS,
  )

  it(
    'a test run has only what the test sets',
    async () => {
      writeFileSync(join(APP, '.env'), 'ENVF_SECRET=one')
      server = await createServer({
        cacheDir: testCacheDir(),
        root: APP,
        configFile: false,
        logLevel: 'silent',
        plugins: [pyreon(), ...zeroPlugin()],
        server: { middlewareMode: true },
      })
      expect(process.env.ENVF_SECRET).toBeUndefined()
    },
    DEV_SERVER_BOOT_TIMEOUT_MS,
  )
})

describe('build', () => {
  it('reads the files of its mode and `envDir`, the same for the pages as for the browser', async () => {
    writeFileSync(join(APP, '.env'), 'ENVF_SECRET=not-this-folder\nZERO_PUBLIC_NAME=not-this-folder')
    writeFileSync(join(ENV, '.env'), 'APP_TITLE=title-of-env')
    writeFileSync(join(ENV, '.env.production'), 'ENVF_SECRET=s3cret\nZERO_PUBLIC_NAME=name-of-production')
    writeFileSync(join(ENV, '.env.staging'), 'ENVF_SECRET=s3cret-of-staging\nZERO_PUBLIC_NAME=name-of-staging')
    await build({
      cacheDir: testCacheDir(),
      root: APP,
      configFile: false,
      logLevel: 'error',
      mode: 'staging',
      envDir: '../env',
      envPrefix: 'APP_',
      plugins: [pyreon(), ...zeroPlugin({ mode: 'ssg' })],
      resolve: { conditions: ['bun'] },
      build: { outDir: 'dist', emptyOutDir: true },
    })
    const dist = join(APP, 'dist')
    const written = readdirSync(dist, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => [entry.name, readFileSync(join(entry.parentPath, entry.name), 'utf8')] as const)
    const page = written.find(([name]) => name === 'index.html')![1]
    expect(page).toContain('length 17 name-of-staging title-of-env')
    const scripts = written.filter(([name]) => name.endsWith('.js')).map(([, text]) => text).join('\n')
    expect(scripts).toContain('name-of-staging')
    expect(scripts).toContain('title-of-env')
    const all = written.map(([, text]) => text).join('\n')
    expect(all).not.toContain('s3cret')
    expect(all).not.toMatch(/not-this-folder|name-of-production/)
  }, 180_000)
})
