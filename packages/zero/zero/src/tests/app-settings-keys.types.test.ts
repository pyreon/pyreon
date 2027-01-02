/**
 * Every key of Vite's config, sorted into what counts for a server too and what
 * does not. A Vite with a new key fails the type check here, and the message
 * has the name of the key. It crosses already; say here that it should, or name
 * it in `NOT_FOR_THE_SERVER` with the reason.
 */
import type { InlineConfig } from 'vite'
import { describe, expect, it } from 'vitest'
import { appSettings, NOT_FOR_THE_SERVER } from '../app-settings'

const CROSSES = [
  'appType',
  'assetsInclude',
  'css',
  'define',
  'envDir',
  'envFile',
  'envPrefix',
  'environments',
  'esbuild',
  'experimental',
  'future',
  'html',
  'json',
  'legacy',
  'oxc',
  'publicDir',
  'resolve',
  'ssr',
  'tsconfig',
  'worker',
] as const satisfies (keyof InlineConfig)[]

type Sorted = (typeof CROSSES)[number] | keyof typeof NOT_FOR_THE_SERVER
type NotSorted = Exclude<keyof InlineConfig, Sorted>

describe('appSettings', () => {
  it('sorts every key of the Vite config once', () => {
    const missing: Record<NotSorted, never> = {}
    const twice: Record<Extract<(typeof CROSSES)[number], keyof typeof NOT_FOR_THE_SERVER>, never> = {}
    expect([missing, twice]).toEqual([{}, {}])
  })

  const all = Object.fromEntries([...CROSSES, ...Object.keys(NOT_FOR_THE_SERVER)].map((key) => [key, {}]))

  it('takes every key but the named ones, of the config and of `environments.ssr`', () => {
    expect(Object.keys(appSettings(all)).sort()).toEqual([...CROSSES].sort())
    const { environments } = appSettings({ environments: { ssr: { build: {}, dev: {}, input: 'a.js', keepProcessEnv: true, resolve: { dedupe: ['a'] } } } })
    expect(environments).toEqual({ ssr: { keepProcessEnv: true, resolve: { dedupe: ['a'] } } })
  })

  it('takes a key that Vite does not have yet', () => {
    expect(appSettings({ later: 1 } as InlineConfig)).toMatchObject({ later: 1 })
  })

  it('takes nothing of another environment', () => {
    expect(JSON.stringify(appSettings({ environments: { client: { define: { ONE: '1' } }, worker: { define: { TWO: '2' } } } }))).not.toMatch(/ONE|TWO/)
  })

  it('leaves the environment of the process to the server, and takes one name of it', () => {
    const env = { 'process.env': {}, 'globalThis.process.env': {}, 'global.process': {}, process: {}, 'process.env.ONE': '1' }
    expect(appSettings({ define: env, environments: { ssr: { define: { 'process.env': {}, processed: '2' } } } }).define).toEqual({ 'process.env.ONE': '1', processed: '2' })
  })

  it('takes the code of `renderBuiltUrl` only when it is for the server', () => {
    const ask = (renderBuiltUrl: NonNullable<NonNullable<InlineConfig['experimental']>['renderBuiltUrl']>) =>
      appSettings(appSettings({ experimental: { renderBuiltUrl } })).experimental?.renderBuiltUrl?.('a.png', { type: 'asset', hostId: 'a.js', hostType: 'js', ssr: true })
    expect(ask(() => ({ runtime: 'window.cdn' }))).toBeUndefined()
    expect(ask((_, { ssr }) => ({ runtime: ssr ? 'globalThis.cdn' : 'window.cdn' }))).toEqual({ runtime: 'globalThis.cdn' })
    expect(ask((_, { ssr }) => (ssr ? { runtime: 'globalThis.cdn' } : { relative: true }))).toEqual({ runtime: 'globalThis.cdn' })
    expect(ask(() => ({ relative: true }))).toEqual({ relative: true })
    expect(ask((file) => `https://cdn.example/${file}`)).toBe('https://cdn.example/a.png')
  })

  it('makes an object of its own for each run, which Vite may write into', () => {
    const first = appSettings({ define: { ONE: '1' }, ssr: { external: ['a'] }, environments: { ssr: { resolve: { dedupe: ['b'] } } } })
    const second = appSettings(first)
    expect(second).toEqual(first)
    const { ssr } = first.environments as { ssr: object }
    Object.assign(ssr, { resolve: { conditions: ['node'] }, build: { emitAssets: true } })
    expect(second).not.toEqual(first)
  })

  it('adds up what stays outside, from the three places that Vite reads', () => {
    const { ssr } = appSettings({
      resolve: { external: ['a'], noExternal: 'x' },
      ssr: { external: ['b'], noExternal: ['y'] },
      environments: { ssr: { resolve: { external: ['c'], noExternal: /z/ } } },
    })
    expect(ssr.external).toEqual(['a', 'b', 'c'])
    expect(ssr.noExternal).toEqual(['x', 'y', /z/])
    expect(appSettings({ ssr: { external: ['b'] }, environments: { ssr: { resolve: { external: true } } } }).ssr.external).toBe(true)
  })
})
