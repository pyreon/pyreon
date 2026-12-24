/**
 * What an app carries for `resetScope()` when it never calls it. An app with
 * no package that holds a user's state carries NOTHING: that is the condition
 * under which the reset lives in `@pyreon/reactivity`. A package with state
 * carries its registration, and only one that writes to disk carries the
 * notes on disk.
 *
 * Bundled from source, and asserted by strings that survive minification; the
 * positive controls keep a renamed string from passing for an absent module.
 */
import { resolve } from 'node:path'
import { build, type Plugin } from 'esbuild'
import { describe, expect, it } from 'vitest'

const packages = resolve(import.meta.dirname, '../../../..')

/** esbuild refuses a named import from JSON that has an import attribute, as the entries do for their name and version. */
const packageJson: Plugin = {
  name: 'package-json',
  setup(b) {
    b.onLoad({ filter: /[\\/]package\.json$/ }, () => ({ contents: 'export const name = "", version = ""', loader: 'js' }))
  },
}

/** An app of these imports: `{ 'core/reactivity': 'signal, effect' }`. */
async function app(imports: Record<string, string>, define: Record<string, string> = {}, drop: 'console'[] = []): Promise<string> {
  const lines = Object.entries(imports).map(([dir, names], i) => {
    const entry = dir === 'fundamentals/query' ? 'browser.ts' : 'index.ts'

    return `import { ${names} } from ${JSON.stringify(`${packages}/${dir}/src/${entry}`)}; globalThis.used${i} = [${names}]`
  })
  const result = await build({
    stdin: { contents: lines.join('\n'), loader: 'ts', resolveDir: `${packages}/core/runtime-dom` },
    bundle: true,
    minify: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    conditions: ['bun'],
    define: { 'process.env.NODE_ENV': '"production"', ...define },
    drop,
    plugins: [packageJson],
    logLevel: 'silent',
  })

  return result.outputFiles[0]!.text
}

const REGISTRY = 'pyreon/reset'
const STAMP = 'pyreon:reset'
const NOTES = 'pyreon:user-data:'
const LISTENER = 'pageshow'
const present = (code: string): string[] => [REGISTRY, STAMP, NOTES, LISTENER].filter((text) => code.includes(text))

const CORE = {
  'core/reactivity': 'signal, computed, effect, batch, watch, createStore, createResource',
  'core/core': 'h, For, Show, Suspense, ErrorBoundary, createContext, lazy, onMount',
  'core/runtime-dom': 'mount, hydrateRoot',
}

/** What the build of an app that signs nobody out says (`users-flag.ts` in @pyreon/vite-plugin). */
const NO_USERS = { 'globalThis.__PYREON_USERS__': 'false' }

describe('an app that never calls resetScope', () => {
  it('without a package that holds state: nothing of it', async () => {
    expect(present(await app(CORE))).toEqual([])
  })

  it('with a router, stores and queries: the registration alone', async () => {
    const code = await app({
      ...CORE,
      'core/router': 'createRouter, RouterProvider, RouterView, Link',
      'fundamentals/store': 'defineStore',
      'fundamentals/query': 'QueryClient, QueryClientProvider, useQuery',
    })
    expect(present(code)).toEqual([REGISTRY])
  })

  it('with storage: the notes too', async () => {
    expect(present(await app({ ...CORE, 'fundamentals/storage': 'useStorage' }))).toEqual([REGISTRY, STAMP, NOTES])
  })

  it('with resetSignal and registerReset: the registration alone', async () => {
    expect(present(await app({ ...CORE, 'core/reactivity': 'signal, resetSignal, registerReset' }))).toEqual([REGISTRY])
  })

  it('with <UserScope>: it follows the other tabs, without the code that clears', async () => {
    const code = await app({ ...CORE, 'core/core': 'h, UserScope' })
    expect(present(code)).toEqual([REGISTRY, STAMP, LISTENER])
  })

  it('positive control: resetScope brings all of it', async () => {
    expect(present(await app({ ...CORE, 'core/reactivity': 'signal, resetScope' }))).toEqual([REGISTRY, STAMP, NOTES, LISTENER])
  })
})

describe('an app without users', () => {
  const STATE = {
    ...CORE,
    'core/router': 'createRouter, RouterProvider, RouterView, Link',
    'fundamentals/store': 'defineStore',
    'fundamentals/query': 'QueryClient, QueryClientProvider, useQuery',
  }

  it('with a router, stores and queries: nothing of it', async () => {
    const [with_, without] = [await app(STATE), await app(STATE, NO_USERS)]
    expect(present(without)).toEqual([])
    expect(without).not.toContain('__PYREON_USERS__')
    // What a container holds (runtime-dom's held.ts).
    expect([with_, without].map((code) => code.includes('._unmount'))).toEqual([true, false])
    expect(without.length).toBeLessThan(with_.length)
  })

  it('with storage: the notes stay, for an app with users on the same origin', async () => {
    expect(present(await app({ ...CORE, 'fundamentals/storage': 'useStorage' }, NO_USERS))).toEqual([REGISTRY, STAMP, NOTES])
  })

  it.each([
    ['resetScope', { 'core/reactivity': 'signal, resetScope' }],
    ['<UserScope>', { 'core/core': 'h, UserScope' }],
  ])('with %s all the same: the name that stops the build, also without console calls', async (_name, imports) => {
    const text = 'pyreon:no-users'
    expect(await app({ ...CORE, ...imports }, NO_USERS)).toContain(text)
    expect(await app({ ...CORE, ...imports }, NO_USERS, ['console'])).toContain(text)
    expect(await app(CORE, NO_USERS)).not.toContain(text)
  })
})
