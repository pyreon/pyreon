/**
 * The SSG prerender keeps duplicate-runtime detection ARMED while pages render.
 *
 * The build process may hold one copy of a package (what `vite.config.ts` or a
 * `content.config.ts` loaded) next to the SSR bundle's copy: zero allows
 * exactly that pair, for the packages registered before the bundle import
 * (`ssg-lazy-dual-load.test.ts`). Anything else is a real duplicate runtime,
 * and a page that renders with one gets broken context and reactivity, so the
 * page must fail with "Multiple instances" rather than be written:
 *
 *   - `/`: two lazy chunks each carry a copy of a package the build process
 *     never loaded (as a pre-bundled dependency carrying its own
 *     `@pyreon/core` would);
 *   - `/third`: a package the build process loaded, then one bundle copy (the
 *     allowed one), then a THIRD copy in another chunk.
 */
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { registerSingleton } from '@pyreon/reactivity'
import { build } from 'vite'
import { afterAll, describe, expect, it } from 'vitest'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

const FIXTURE = resolve(import.meta.dirname, 'fixture-ssg-lazy-duplicate')
const scratch = mkdtempSync(join(tmpdir(), 'pyreon-ssg-lazy-dup-'))
const OUT = join(scratch, 'dist')

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true })
})

describe('SSG — a real duplicate in a lazy chunk still fails the page', () => {
  it('fails a second copy of an unloaded package and a third copy of an allowed one', async () => {
    // The copy the build process holds (a config file loaded it).
    registerSingleton('@pyreon/test-ssg-lazy-third', '0.0.0', 'file:///build-process/node_modules/third/lib/index.js')
    const result = build({
      cacheDir: testCacheDir(),
      root: FIXTURE,
      configFile: false,
      logLevel: 'silent',
      plugins: zeroPlugin({ mode: 'ssg' }),
      resolve: { conditions: ['bun'] },
      build: { outDir: OUT, emptyOutDir: true },
    })
    await expect(result).rejects.toThrow('pages failed to prerender')

    const errorsFile = join(FIXTURE, 'node_modules/.cache/pyreon-zero/ssg-errors.json')
    expect(existsSync(errorsFile)).toBe(true)
    const errors = readFileSync(errorsFile, 'utf8')
    expect(errors).toContain('Multiple instances of @pyreon/test-ssg-lazy-dup ')
    expect(errors).toContain('Multiple instances of @pyreon/test-ssg-lazy-third ')
    expect(existsSync(join(OUT, 'index.html')) && readFileSync(join(OUT, 'index.html'), 'utf8')).not.toContain('dup b loaded')
    expect(existsSync(join(OUT, 'third', 'index.html'))).toBe(false)
    // The page that reaches no duplicate still prerenders.
    expect(readFileSync(join(OUT, 'ok', 'index.html'), 'utf8')).toContain('ok page')
  }, 120_000)
})
