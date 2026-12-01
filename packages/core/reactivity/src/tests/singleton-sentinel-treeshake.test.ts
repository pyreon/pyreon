/**
 * Tree-shake lock for the sentinel's dev-server allowance
 * (`allowSecondCopyOfRegistered`). Every app registers through
 * `registerSingleton` on import, so anything on that path ships in the
 * minimal `signal` import; the allowance serves only zero's dev server and
 * must compile to nothing in a production bundle (it cost 26 B gzip before
 * the bare gate). Dev keeps it (anti-false-pass).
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

describe('singleton sentinel — the dev-server allowance in production', () => {
  it('is gone from a production bundle of registerSingleton', async () => {
    expect(await bundle('production')).not.toContain('secondCopy')
  })

  it('is present in development (anti-false-pass)', async () => {
    expect(await bundle('development')).toContain('secondCopy')
  })
})
