import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * The small functions every tracked read runs carry no `NODE_ENV` branch, not
 * even a dev-only one.
 *
 * A minifier removes a dead `if (process.env.NODE_ENV !== 'production')`
 * branch, but not every production path minifies: `@pyreon/vite-plugin` folds
 * the expression to a same-length literal in Node SSR builds, and the core
 * micro-benchmark's folded arm does the same. V8 then keeps the dead branch:
 * one dev-only call in `link` measured +18% on a 1 signal → 1 effect re-run
 * (node 26, M3 Max, 2026-12-08, process medians: 1,162 → 1,391 ns per 100
 * writes; lost inlining is the likely cause, not verified). Dev reporting of
 * reads belongs in a function the dev gate SELECTS at creation (the
 * development signal read closure, `readComputedDev`).
 */
const HOT: Array<[file: string, fn: string]> = [
  ['graph.ts', 'export function link('],
  ['graph.ts', 'export function trackSubscriber('],
  ['graph.ts', 'function unlinkSub('],
  ['computed.ts', 'function readComputed('],
]

/** The body of the top-level function starting at `start`: up to its closing `}` in column 0. */
function bodyOf(src: string, start: string): string {
  const at = src.indexOf(start)
  if (at === -1) throw new Error(`[test] ${start} not found`)
  const end = src.indexOf('\n}\n', at)

  return src.slice(at, end)
}

describe('no NODE_ENV branch in the hot read functions', () => {
  for (const [file, fn] of HOT) {
    it(`${file}: ${fn}`, () => {
      const src = readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), 'utf8')
      expect(bodyOf(src, fn)).not.toContain('process.env')
    })
  }
})
