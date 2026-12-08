/**
 * A Vite `cacheDir` of its own for every dev server or build a zero test
 * starts. Without it they all share the package's `node_modules/.vite`, and
 * two running in parallel race on the optimized-deps directory (one clears
 * `.vite/deps` while the other writes it: `ENOTEMPTY: directory not empty,
 * rmdir …/node_modules/.vite/deps`, seen in CI coverage on #4911).
 *
 * `vite-cache-isolation.test.ts` fails any test that calls Vite's
 * `createServer({…})` or `build({…})` without `cacheDir`. Under vitest the
 * directories live in one per-run directory that `vite-test-cache.setup.ts`
 * (`globalSetup`) removes when the run ends: the calls happen inside hooks
 * and tests, where a file-level `afterAll` cannot be registered, and worker
 * threads end without a process `exit` event.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Under the package's own `node_modules` (where Vite's default cache lives),
 * not the OS temp dir: zero writes its generated SSR/SSG entry into the cache
 * dir, and that entry imports `@pyreon/zero/server`, which only resolves from
 * inside the workspace.
 */
export const VITE_TEST_CACHE_PARENT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'node_modules', '.vite-test-cache')

/** Set by `vite-test-cache.setup.ts` (vitest `globalSetup`): this run's directory, removed when the run ends. */
export const VITE_TEST_CACHE_ENV = 'PYREON_ZERO_VITE_TEST_CACHE'

const dirs: string[] = []

/** A fresh, empty Vite cache directory for one dev server or build. */
export function testCacheDir(): string {
  const runDir = process.env[VITE_TEST_CACHE_ENV]
  if (runDir) {
    mkdirSync(runDir, { recursive: true })

    return mkdtempSync(join(runDir, 'cache-'))
  }
  // Outside vitest (the fixture scripts the e2e suites run): remove on exit.
  if (dirs.length === 0) {
    process.once('exit', () => {
      for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
    })
  }
  mkdirSync(VITE_TEST_CACHE_PARENT, { recursive: true })
  const dir = mkdtempSync(join(VITE_TEST_CACHE_PARENT, 'run-'))
  dirs.push(dir)

  return dir
}
