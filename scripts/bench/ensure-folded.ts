/**
 * Makes a hand-rolled bench run from its production bundle (`folded.ts`) however it is started.
 *
 * Call `ensureFolded(import.meta.path)` at the top of a bench, before any timed work. Run from source, the bench
 * re-enters itself through `scripts/bench/folded.ts`: bundled with `process.env.NODE_ENV` folded to `"production"`,
 * as every app bundler does. Without it Pyreon's dev gates read the environment on every call (about 20 ns under
 * bun) while rivals arrive as published builds, a cost only the Pyreon arm pays. Inside the bundle (the entry ends
 * in `.folded.mjs`) the call returns at once, so per-cell children that re-enter the bundle are not rebuilt.
 *
 * Under node the call does nothing: `folded.ts` builds with bun, and a node run starts from a bundle already.
 * `PYREON_BENCH_UNFOLDED=1` runs from source for debugging; that run says so and is not a result.
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export function ensureFolded(entry: string): void {
  if (entry.endsWith('.folded.mjs')) return
  if (typeof (globalThis as { Bun?: unknown }).Bun === 'undefined') return
  if (process.env.PYREON_BENCH_UNFOLDED === '1') {
    console.warn('[bench] PYREON_BENCH_UNFOLDED=1: running from SOURCE, dev gates read NODE_ENV per call. Not a result.')
    return
  }
  const folded = fileURLToPath(new URL('./folded.ts', import.meta.url))
  const r = spawnSync(process.execPath, [folded, entry, ...process.argv.slice(2)], { stdio: 'inherit', env: process.env })
  process.exit(r.status ?? 1)
}
