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
