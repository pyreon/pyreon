// @vitest-environment node
/**
 * Which entry a bundler picks for `@pyreon/query`, and what it carries
 * (LIB-level, #5019). Bundles `@pyreon/query` BY NAME through the package's
 * real `exports` map with esbuild (CI test cells run post-bootstrap; locally run
 * `bun scripts/bootstrap.ts` or the package build first):
 *
 * - the `browser` condition resolves `lib/browser.js`, which carries none of
 *   the server request scoping;
 * - server conditions (Node, Wrangler's `workerd`/`worker`/`browser`, Vercel
 *   Edge's `edge-light`/`worker`/`browser`) resolve `lib/index.js`, and the
 *   scoping survives tree-shaking even for a `useQuery`-only import (it is
 *   installed by a top-level call, which `sideEffects` in `package.json` keeps);
 * - the positive controls make the marker checks non-vacuous.
 *
 * BISECT: give the `.` export's `browser` condition `./lib/index.js` → the
 * browser tests fail (marker present); drop the `workerd`/`worker`/`edge-light`
 * keys → the Wrangler and Vercel Edge tests fail (`lib/browser.js`); set
 * `"sideEffects": false` → the Vite SSR test fails (marker absent: rolldown
 * dropped the install; esbuild keeps it either way).
 */
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, type BuildOptions } from 'esbuild'
import { build as viteBuild, type Rollup } from 'vite'
import { describe, expect, it } from 'vitest'

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/** Production-surviving text of the server-only scoping (the shared-cache rule's error). */
const SERVER_MARKER = 'shareAcrossRequests` setting'
/** Dev-only text of the server-only scoping. */
const SERVER_DEV_MARKER = 'ran on the server OUTSIDE a request'

async function bundle(
  entry: string,
  opts: BuildOptions,
  production = true,
): Promise<{ code: string; resolved: string }> {
  let resolved = ''
  const result = await build({
    stdin: { contents: entry, resolveDir: PKG, loader: 'ts' },
    bundle: true,
    minify: production,
    treeShaking: true,
    write: false,
    format: 'esm',
    logLevel: 'silent',
    ...(production ? { define: { 'process.env.NODE_ENV': '"production"' } } : {}),
    ...opts,
    plugins: [
      {
        name: 'externals',
        setup(b) {
          // `@pyreon/query` itself resolves through its exports map (a package
          // self-reference); every other bare import is external.
          b.onResolve({ filter: /^@pyreon\/query$/ }, async (args) => {
            if (args.pluginData === true) return undefined
            const r = await b.resolve(args.path, { kind: args.kind, resolveDir: args.resolveDir, pluginData: true })
            resolved = r.path.slice(PKG.length + 1)

            return { path: r.path }
          })
          b.onResolve({ filter: /^[^./]/ }, (args) =>
            args.path === '@pyreon/query' ? undefined : { path: args.path, external: true },
          )
        },
      },
    ],
  })

  return { code: result.outputFiles![0]!.text, resolved }
}

/**
 * Vite (rolldown) production build of `entry`, SSR or client. Rolldown, unlike
 * esbuild, drops a re-exporting module's top-level code under
 * `sideEffects: false`, so this is the bundler that locks the declaration.
 */
async function vite(entry: string, ssr: boolean): Promise<{ code: string; resolved: string }> {
  let resolved = ''
  const out = await viteBuild({
    root: PKG,
    configFile: false,
    logLevel: 'silent',
    mode: 'production',
    plugins: [
      {
        name: 'entry',
        enforce: 'pre',
        async resolveId(id, importer) {
          if (id.endsWith('virtual:entry')) return '\0virtual:entry'
          if (id === '@pyreon/query') {
            const r = await this.resolve(id, importer ?? `${PKG}/index.js`, { skipSelf: true })
            resolved = r!.id.slice(PKG.length + 1)

            return r
          }

          return /^[^./\0]/.test(id) ? { id, external: true } : undefined
        },
        load: (id) => (id === '\0virtual:entry' ? entry : undefined),
      },
    ],
    ...(ssr ? { ssr: { noExternal: ['@pyreon/query'] } } : {}),
    build: {
      write: false,
      minify: true,
      ...(ssr ? { ssr: 'virtual:entry' } : {}),
      rollupOptions: { input: 'virtual:entry', preserveEntrySignatures: 'exports-only' },
    },
  })
  const output = (Array.isArray(out) ? out[0] : out) as Rollup.RollupOutput

  return { code: output.output.map((c) => ('code' in c ? c.code : '')).join(''), resolved }
}

const ALL = `export * from '@pyreon/query'`
const USE_QUERY_ONLY = `export { useQuery } from '@pyreon/query'`

describe('@pyreon/query entries by export condition', () => {
  it('lib/ is present (a skipped suite must never masquerade as coverage)', () => {
    expect(existsSync(resolve(PKG, 'lib/index.js'))).toBe(true)
    expect(existsSync(resolve(PKG, 'lib/browser.js'))).toBe(true)
  })

  it('browser: resolves lib/browser.js, with no request scoping (production and dev)', async () => {
    const prod = await bundle(ALL, { platform: 'browser' })
    expect(prod.resolved).toBe('lib/browser.js')
    expect(prod.code.includes(SERVER_MARKER)).toBe(false)
    const dev = await bundle(ALL, { platform: 'browser' }, false)
    expect(dev.code.includes(SERVER_DEV_MARKER)).toBe(false)
    expect(dev.code.includes(SERVER_MARKER)).toBe(false)
    // The browser build still has the hooks and the backstop.
    expect(dev.code).toContain('function useQuery(')
    expect(dev.code).toContain("browser build is running on a server")
  })

  it('positive control: Node resolves lib/index.js, which carries the scoping', async () => {
    const all = await bundle(ALL, { platform: 'node' })
    expect(all.resolved).toBe('lib/index.js')
    expect(all.code.includes(SERVER_MARKER)).toBe(true)
    const dev = await bundle(ALL, { platform: 'node' }, false)
    expect(dev.code.includes(SERVER_DEV_MARKER)).toBe(true)
  })

  it('a useQuery-only import on a server keeps the scoping (sideEffects)', async () => {
    const { code, resolved } = await bundle(USE_QUERY_ONLY, { platform: 'node' })
    expect(resolved).toBe('lib/index.js')
    expect(code.includes(SERVER_MARKER)).toBe(true)
  })

  it('Vite: an SSR build resolves lib/index.js and keeps the scoping for a useQuery-only import (sideEffects)', async () => {
    const { code, resolved } = await vite(USE_QUERY_ONLY, true)
    expect(resolved).toBe('lib/index.js')
    expect(code.includes(SERVER_MARKER)).toBe(true)
  })

  it('Vite: a client build resolves lib/browser.js, with no request scoping', async () => {
    const { code, resolved } = await vite(USE_QUERY_ONLY, false)
    expect(resolved).toBe('lib/browser.js')
    expect(code.includes(SERVER_MARKER)).toBe(false)
  })

  it.each([
    ['Wrangler / workerd', ['workerd', 'worker', 'browser']],
    ['Vercel Edge', ['edge-light', 'worker', 'browser']],
    ['Deno', ['deno', 'browser']],
    ['the Pyreon server condition next to browser ones', ['pyreon-server', 'browser', 'module']],
  ])('%s conditions (which include `browser`) resolve the server entry', async (_label, conditions) => {
    const { code, resolved } = await bundle(USE_QUERY_ONLY, { platform: 'neutral', conditions })
    expect(resolved).toBe('lib/index.js')
    expect(code.includes(SERVER_MARKER)).toBe(true)
  })
})
