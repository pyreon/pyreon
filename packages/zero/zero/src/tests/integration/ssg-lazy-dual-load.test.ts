/**
 * #5003 — SSG prerenders in the build process, next to whatever `@pyreon/*`
 * packages that process already loaded (a `content.config.ts` importing
 * `@pyreon/zero-content`, a `vite.config.ts` plugin). The SSR bundle carries
 * its own copy, so the build process and the bundle are a legitimate dual
 * load. The entry import ran inside the sentinel's silent window, but the
 * bundle's LAZY chunks — evaluated while `getStaticPaths` runs and pages
 * render — did not: the first page to reach a chunk with a bundled copy of an
 * already-loaded package failed with "Multiple instances" (with published
 * packages: every markdown page with a callout).
 *
 * zero now allows each package registered before the bundle import exactly
 * one more location (`allowSecondCopyOfRegistered`), with detection armed;
 * `ssg-lazy-duplicate.test.ts` locks that real duplicates still fail.
 *
 * The fixture's lazy chunks each register a package the test process
 * registers first at another location, one per way the build enters the
 * bundle: a page render, a `getStaticPaths` call and the 404 render. The
 * build runs with NODE_ENV=production, as `vite build` sets it, so the
 * allowance must hold outside development. Without it the page render and
 * the 404 render fail (bisect-verified); the `getStaticPaths` chunk did not
 * trip the old code in this fixture, and stays as a guard that a lazy chunk
 * reached from `getStaticPaths` prerenders.
 */
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { registerSingleton } from '@pyreon/reactivity'
import { build } from 'vite'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

const FIXTURE = resolve(import.meta.dirname, 'fixture-ssg-lazy-dual-load')
const scratch = mkdtempSync(join(tmpdir(), 'pyreon-ssg-lazy-dual-'))
const OUT = join(scratch, 'dist')

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('SSG — lazy chunks of the SSR bundle next to packages the build process loaded', () => {
  it('prerenders every page whose render, getStaticPaths or 404 reaches such a chunk', async () => {
    // What the build process holds before the prerender: the copy a config
    // file loaded from node_modules.
    for (const kind of ['render', 'paths', 'notfound']) {
      registerSingleton(`@pyreon/test-ssg-lazy-${kind}`, '0.0.0', `file:///build-process/node_modules/${kind}/lib/index.js`)
    }
    // What `vite build` runs under: the sentinel's production path.
    vi.stubEnv('NODE_ENV', 'production')
    await build({
      cacheDir: testCacheDir(),
      root: FIXTURE,
      configFile: false,
      logLevel: 'error',
      plugins: zeroPlugin({ mode: 'ssg' }),
      resolve: { conditions: ['bun'] },
      build: { outDir: OUT, emptyOutDir: true },
    })

    const errorsFile = join(FIXTURE, 'node_modules/.cache/pyreon-zero/ssg-errors.json')
    const errors = existsSync(errorsFile) ? readFileSync(errorsFile, 'utf8') : ''
    expect(errors).not.toContain('Multiple instances')
    expect(errors).toBe('')
    expect(readFileSync(join(OUT, 'index.html'), 'utf8')).toContain('lazy render chunk loaded')
    expect(readFileSync(join(OUT, 'items', 'a', 'index.html'), 'utf8')).toContain('item a')
    expect(readFileSync(join(OUT, '404.html'), 'utf8')).toContain('lazy notfound chunk loaded')
  }, 120_000)
})
