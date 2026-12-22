/**
 * Every tracked `.tsx` / `.jsx` / `.pyreon` file in the repo (docs, examples,
 * packages) compiles byte-identically through the JS backend and the native
 * binary, client and SSR, Plain Mode files through each backend's own pre-pass. The curated
 * and fuzzed suites lock shapes; this locks the code that actually exists.
 * The base-branch comparison (did a change alter any existing file's emit?)
 * is the script's `--base` / `--base-js` mode: `scripts/corpus-parity.ts`.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { corpusFiles, corpusParity, type NativeModule } from './_corpus-parity'

let native: NativeModule | null = null

try {
  const here = dirname(fileURLToPath(import.meta.url))
  native = createRequire(import.meta.url)(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as NativeModule
} catch {
  // JS-only run: nothing to compare.
}

describe('full-corpus backend parity', () => {
  it('the native binary is present wherever the job says it builds one', () => {
    if (process.env.PYREON_REQUIRE_NATIVE_COMPILER) expect(native).not.toBeNull()
  })

  // The corpus is compiled in PARTS, file index modulo PARTS, one test each. As
  // one test it took up to 61 s of its 120 s timeout on `Coverage (Full)`'s four
  // packages at once; a part does a quarter of that work under the same timeout.
  // Together the parts do exactly the work the single test did: every file,
  // client and SSR, on both backends (the partition test below proves every
  // file lands in exactly one part). No sampling: every run compiles all of it.
  const PARTS = 4
  const files = corpusFiles()
  const part = (k: number): string[] => files.filter((_, i) => i % PARTS === k)
  const totals = { files: 0, compilations: 0, jsThrows: 0 }

  it('the parts partition the corpus: every file in exactly one part', () => {
    const parts = Array.from({ length: PARTS }, (_, k) => part(k))
    expect(parts.flat().sort()).toEqual([...files].sort())
    expect(new Set(parts.flat()).size).toBe(files.length)
    for (const p of parts) expect(p.length).toBeGreaterThan(0)
  })

  it.each(Array.from({ length: PARTS }, (_, k) => k))(`corpus part %i of ${PARTS} compiles identically on JS and Rust`, (k) => {
    if (!native) return
    const r = corpusParity(native, null, null, part(k))
    totals.files += r.files
    totals.compilations += r.compilations
    totals.jsThrows += r.jsThrows
    expect(r.headVsJs).toEqual([])
  }, 120_000)

  it('the parts together covered the whole corpus', () => {
    if (!native) return
    // A corpus that shrank to nothing would pass vacuously.
    expect(totals.files).toBe(files.length)
    expect(totals.files).toBeGreaterThan(2000)
    expect(totals.jsThrows).toBeLessThan(totals.compilations / 100)
  })
})
