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
import { afterAll, describe, expect, it } from 'vitest'
import pyreon from '../index'
import { serverConditionFor } from '../server-condition'

describe('serverConditionFor', () => {
  it('leaves a browser client alone outside tests', () => {
    expect(serverConditionFor('client', {}, { mode: 'production' })).toBeUndefined()
    expect(serverConditionFor('client', {}, { mode: 'development' })).toBeUndefined()
  })

  it('a node SSR environment: pyreon-server plus Vite server defaults', () => {
    expect(serverConditionFor('ssr', {}, { mode: 'production' })).toEqual({
      resolve: { conditions: ['pyreon-server', ...defaultServerConditions] },
    })
  })

  it('a webworker SSR target: pyreon-server plus the browser defaults it would have had', () => {
    expect(serverConditionFor('ssr', {}, { mode: 'production', isSsrTargetWebworker: true })).toEqual({
      resolve: { conditions: ['pyreon-server', ...defaultClientConditions] },
    })
  })

  it('conditions already set: appends only pyreon-server, and never twice', () => {
    expect(serverConditionFor('ssr', { resolve: { conditions: ['bun'] } }, { mode: 'production' })).toEqual({
      resolve: { conditions: ['pyreon-server'] },
    })
    expect(serverConditionFor('ssr', { resolve: { conditions: ['pyreon-server'] } }, { mode: 'production' })).toBeUndefined()
  })

  it('a test run: the client environment (happy-dom, jsdom) gets it too', () => {
    expect(serverConditionFor('client', {}, { mode: 'test' })).toEqual({
      resolve: { conditions: ['pyreon-server', ...defaultClientConditions] },
    })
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

  it('a test-mode client environment (a DOM test suite that also renders on the server): server', async () => {
    expect(await entryOf({ mode: 'test' })).toBe('server')
  })
})
