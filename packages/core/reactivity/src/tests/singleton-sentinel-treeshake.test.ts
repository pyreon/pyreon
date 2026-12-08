/**
 * Tree-shake lock for the sentinel's second-copy allowance
 * (`allowSecondCopyOfRegistered`). Every app registers through
 * `registerSingleton` on import, so anything on that path ships in the
 * minimal `signal` import.
 *
 * The CHECK on that path (does this package have an allowed second location?)
 * ships in production on purpose: an SSG prerender runs inside `vite build`,
 * which sets NODE_ENV=production, and the SSR bundle's own copy of
 * `registerSingleton` must honour the allowance the build process armed
 * (#5003). The ARMING function is only called by zero's dev server and SSG
 * prerender, so an app that never imports it must not carry it.
 */
import { build } from 'esbuild'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/sentinel-register-entry.ts')

async function bundle(env: 'production' | 'development'): Promise<string> {
  const r = await build({
    entryPoints: [ENTRY],
    bundle: true,
    minify: true,
    write: false,
    format: 'esm',
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': JSON.stringify(env) },
  })

  return r.outputFiles[0]!.text
}

describe('singleton sentinel — the second-copy allowance in production', () => {
  it('keeps the check in a production bundle of registerSingleton', async () => {
    expect(await bundle('production')).toContain('secondCopy')
  })

  it('drops the arming function (its `rebind` option) when the app never imports it', async () => {
    const prod = await bundle('production')
    expect(prod).not.toContain('rebind')
    expect(prod).not.toContain('.keys()')
  })
})
