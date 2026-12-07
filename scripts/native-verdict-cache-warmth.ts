/**
 * Is the restored native compile-verdict cache WARM for this checkout?
 *
 * The required `Validate emitted Swift + Kotlin` job (`native-validate.yml`)
 * measures `@pyreon/native-compiler`'s coverage floor on pull requests, which
 * only fits its budget when most `swiftc` / `kotlinc` verdicts replay from the
 * cache (warm test step 10-15 min; the uncached nightly's 38-66 min). A cache
 * can be restored and still be cold: a verdict key folds in the compiler
 * version, the exact stub text and the exact emitted bytes
 * (`validate-cache.ts`), so a stub edit, a toolchain bump, a key-version bump
 * or an emit change that touches every file all miss on every lookup while the
 * restore step reports a hit. Neither `cache-hit` nor an entry count can see
 * that; asking the cache can.
 *
 * So this replays a few fixture validations EXACTLY as the suite runs them
 * (`validate-swift-typecheck.test.ts` and `validate-kotlin.test.ts`: the same
 * first-party transform and stub options) and counts how many wrote a NEW
 * record, i.e. missed. Cold when at least half missed. A miss costs one real
 * compile whose verdict the suite needs anyway; a warm probe costs seconds.
 *
 * Prints `cold=true|false` (to `$GITHUB_OUTPUT` when set). Fails safe: an
 * error, a rejection, a skipped or a transient validation counts as a miss,
 * and the worst a wrong "cold" costs is one PR measured by main's
 * `Coverage (Native)` instead of by itself.
 */
import { appendFileSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const RECORD = /^[a-f0-9]{64}\.json$/

/** The verdict records (not tool probes, not temp files) in a cache directory. */
export function verdictRecords(dir: string): Set<string> {
  try {
    return new Set(readdirSync(dir).filter((name) => RECORD.test(name)))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Set()
    throw error
  }
}

/** Cold when at least half of the probes missed. */
export function isCold(misses: number, probes: number): boolean {
  if (probes <= 0) throw new Error('[Pyreon] The verdict-cache warmth probe needs at least one probe.')
  return misses * 2 >= probes
}

/** Fixtures both fixture loops validate; small, and cheap to compile when cold. */
export const PROBE_FIXTURES = ['01-stateless.tsx', '02-signal.tsx', '04-event.tsx', '06-for.tsx']

if (import.meta.main) {
  const dir = process.env.PYREON_VALIDATE_CACHE_DIR
  if (!dir) {
    throw new Error(
      '[Pyreon] native-verdict-cache-warmth needs PYREON_VALIDATE_CACHE_DIR: the directory the suite reads verdicts from.',
    )
  }
  // Loaded here, not at the top: the helpers above stay importable by their
  // unit test without pulling in the compiler and every first-party plugin.
  const { transform, validateKotlin, validateSwiftWithStubs } = await import(
    '../packages/native/compiler/src/tests/first-party-plugins'
  )
  const fixtures = resolve(import.meta.dirname, '../packages/native/compiler/src/fixtures')
  let misses = 0
  let probes = 0
  for (const fixture of PROBE_FIXTURES) {
    const source = readFileSync(join(fixtures, fixture), 'utf8')
    for (const target of ['swift', 'kotlin'] as const) {
      probes++
      const before = verdictRecords(dir)
      let missed: boolean
      try {
        const code = transform(source, { target }).code
        const result = target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)
        const wrote = [...verdictRecords(dir)].some((name) => !before.has(name))
        // A probe fixture compiles on both targets, so a rejection here is a
        // missing toolchain (the uncached path) or a broken one: not a replay.
        missed = wrote || !result.ok || result.skipped === true || result.transient === true
      } catch (error) {
        console.log(`[native-cache] ${target} ${fixture}: probe failed (${String(error)})`)
        missed = true
      }
      if (missed) misses++
      console.log(`[native-cache] ${target} ${fixture}: ${missed ? 'MISS' : 'hit'}`)
    }
  }
  const cold = isCold(misses, probes)
  console.log(
    `[native-cache] ${misses} of ${probes} probe verdicts missed: the verdict cache is ${cold ? 'COLD' : 'warm'}`,
  )
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `cold=${cold}\n`)
  else console.log(`cold=${cold}`)
  // The Kotlin probe may have started a compiler JVM for this process.
  process.exit(0)
}
