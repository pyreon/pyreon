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
import { corpusParity, type NativeModule } from './_corpus-parity'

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

  it('every corpus file compiles identically on JS and Rust', { timeout: 120_000 }, () => {
    if (!native) return
    const r = corpusParity(native, null, null)
    // A corpus that shrank to nothing would pass vacuously.
    expect(r.files).toBeGreaterThan(2000)
    expect(r.jsThrows).toBeLessThan(r.compilations / 100)
    expect(r.headVsJs).toEqual([])
  })
})
