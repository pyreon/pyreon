/**
 * Vitest `globalSetup` for zero: one directory per test run that holds every
 * Vite cache dir the run's tests create (`vite-test-cache.ts`), removed when
 * the run ends. Workers start after global setup, so they inherit the env var.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { VITE_TEST_CACHE_ENV, VITE_TEST_CACHE_PARENT } from './vite-test-cache'

export default function setup(): () => void {
  mkdirSync(VITE_TEST_CACHE_PARENT, { recursive: true })
  const dir = mkdtempSync(join(VITE_TEST_CACHE_PARENT, 'run-'))
  process.env[VITE_TEST_CACHE_ENV] = dir

  return () => {
    rmSync(dir, { recursive: true, force: true })
  }
}
