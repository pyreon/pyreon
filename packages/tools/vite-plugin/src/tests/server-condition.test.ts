// The `pyreon-server` export condition (#5019). A package whose `browser` build
// leaves out server-only code (`@pyreon/query`'s request scoping) lists
// `pyreon-server` first among its server keys; the plugin sets it for every
// non-client environment (node AND webworker SSR targets) and, under a test
// runner, for the client environment too. Consumer-shaped: a real Vite build
// resolving a fixture package by name.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, defaultClientConditions, defaultServerConditions } from 'vite'
import type { Rollup } from 'vite'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import pyreon from '../index'
import { isTestRunner, serverConditionFor } from '../server-condition'

describe('serverConditionFor', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('leaves a browser client alone outside tests', () => {
    vi.stubEnv('VITEST', undefined)
    expect(serverConditionFor('client', {}, { command: 'build', mode: 'production' })).toBeUndefined()
    expect(serverConditionFor('client', {}, { command: 'serve', mode: 'development' })).toBeUndefined()
  })

  it('a node SSR environment: pyreon-server plus Vite server defaults', () => {
    expect(serverConditionFor('ssr', {}, { command: 'build', mode: 'production' })).toEqual({
      resolve: { conditions: ['pyreon-server', ...defaultServerConditions] },
    })
  })

  it('a webworker SSR target: pyreon-server plus the browser defaults it would have had', () => {
    expect(serverConditionFor('ssr', {}, { command: 'build', mode: 'production', isSsrTargetWebworker: true })).toEqual({
      resolve: { conditions: ['pyreon-server', ...defaultClientConditions] },
    })
  })

  it('conditions already set: appends only pyreon-server, and never twice', () => {
    expect(serverConditionFor('ssr', { resolve: { conditions: ['bun'] } }, { command: 'build', mode: 'production' })).toEqual({
      resolve: { conditions: ['pyreon-server'] },
    })
    expect(serverConditionFor('ssr', { resolve: { conditions: ['pyreon-server'] } }, { command: 'build', mode: 'production' })).toBeUndefined()
  })

  it('a test run: the client environment (happy-dom, jsdom) gets it too', () => {
    expect(serverConditionFor('client', {}, { command: 'serve', mode: 'test' })).toEqual({
      resolve: { conditions: ['pyreon-server', ...defaultClientConditions] },
    })
  })
})

// Keyed on the RUNNER, not the mode (review r5021b): Vitest sets VITEST and
// runs Vite as a dev server whatever `--mode` it gets; a build is never a test run.
describe('isTestRunner', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('vitest, default mode', () => {
    vi.stubEnv('VITEST', 'true')
    expect(isTestRunner({ command: 'serve', mode: 'test' })).toBe(true)
  })

  it('vitest --mode staging', () => {
    vi.stubEnv('VITEST', 'true')
    expect(isTestRunner({ command: 'serve', mode: 'staging' })).toBe(true)
    expect(serverConditionFor('client', {}, { command: 'serve', mode: 'staging' })?.resolve?.conditions?.[0]).toBe(
      'pyreon-server',
    )
  })

  it('vite build --mode test (a client bundle): never', () => {
    vi.stubEnv('VITEST', undefined)
    expect(isTestRunner({ command: 'build', mode: 'test' })).toBe(false)
    expect(serverConditionFor('client', {}, { command: 'build', mode: 'test' })).toBeUndefined()
  })

  it('a build with NODE_ENV=test, even with VITEST set: never', () => {
    vi.stubEnv('NODE_ENV', 'test')
    vi.stubEnv('VITEST', 'true')
    expect(isTestRunner({ command: 'build', mode: 'production' })).toBe(false)
    expect(serverConditionFor('client', {}, { command: 'build', mode: 'production' })).toBeUndefined()
  })

  it('a plain dev server is not a test run', () => {
    vi.stubEnv('VITEST', undefined)
    expect(isTestRunner({ command: 'serve', mode: 'development' })).toBe(false)
  })
})

describe('resolution through a real Vite build', () => {
  const root = mkdtempSync(join(tmpdir(), 'pyreon-server-condition-'))
  const pkg = join(root, 'node_modules', 'split-pkg')
  mkdirSync(pkg, { recursive: true })
  writeFileSync(
    join(pkg, 'package.json'),
    JSON.stringify({
      name: 'split-pkg',
      type: 'module',
      exports: { '.': { 'pyreon-server': './server.js', browser: './browser.js', import: './server.js' } },
    }),
  )
  writeFileSync(join(pkg, 'server.js'), "export const entry = 'SERVER_ENTRY'\n")
  writeFileSync(join(pkg, 'browser.js'), "export const entry = 'BROWSER_ENTRY'\n")
  writeFileSync(join(root, 'entry.js'), "export { entry } from 'split-pkg'\n")
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  async function entryOf(opts: { ssr?: 'node' | 'webworker'; mode?: string }): Promise<string> {
    const out = await build({
      root,
      configFile: false,
      logLevel: 'silent',
      mode: opts.mode ?? 'production',
      cacheDir: join(root, '.vite'),
      plugins: [pyreon()],
      ...(opts.ssr ? { ssr: { noExternal: true, ...(opts.ssr === 'webworker' ? { target: 'webworker' as const } : {}) } } : {}),
      build: {
        write: false,
        minify: false,
        ...(opts.ssr ? { ssr: join(root, 'entry.js') } : {}),
        rollupOptions: { input: join(root, 'entry.js'), preserveEntrySignatures: 'exports-only' },
      },
    })
    const code = ((Array.isArray(out) ? out[0] : out) as Rollup.RollupOutput).output
      .map((c) => ('code' in c ? c.code : ''))
      .join('')

    return code.includes('SERVER_ENTRY') ? 'server' : code.includes('BROWSER_ENTRY') ? 'browser' : 'none'
  }

  it('client build: browser', async () => {
    expect(await entryOf({})).toBe('browser')
  })

  it('SSR node target: server', async () => {
    expect(await entryOf({ ssr: 'node' })).toBe('server')
  })

  it('SSR webworker target (edge, no zero): server, not browser', async () => {
    expect(await entryOf({ ssr: 'webworker' })).toBe('server')
  })

  it('a client BUILD with --mode test stays browser (only a test runner gets the server build)', async () => {
    expect(await entryOf({ mode: 'test' })).toBe('browser')
  })
})
