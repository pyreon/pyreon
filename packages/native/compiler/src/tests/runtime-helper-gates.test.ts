// Every free function of the two native runtimes that the emitter can name must be known to all three type gates:
// `validateSwiftTypecheck` links it through `SWIFT_RUNTIME_HELPERS` (validate.ts), `validateSwiftWithStubs` declares
// it in `swift-stubs.ts`, and `validateKotlin` in `kotlin-stubs.ts`. A helper added to a runtime and the emit but not
// to a gate makes that gate reject correct code ("cannot find 'pyreonTruthy' in scope"), and the differential tests
// cannot see it because they link the real runtime. So the list is derived, not hand-kept: the helpers the runtime
// sources declare, intersected with the names the emitter sources spell before a `(`.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const SRC = join(import.meta.dirname, '..')
const NATIVE = join(SRC, '..', '..')
const SWIFT_RUNTIME = join(NATIVE, 'runtime-swift', 'Sources', 'PyreonRuntime')
const KOTLIN_RUNTIME = join(NATIVE, 'runtime-kotlin', 'src', 'main', 'kotlin', 'com', 'pyreon', 'runtime')

// The chart canvas's helpers are emitted only into the chart engine, whose plugin ships their stubs
// (`fundamentals/charts/src/native-plugin/stubs.ts`); they are that plugin's to keep, not this gate's.
const PLUGIN_OWNED = /^PyreonChartCanvas\./

function declared(dir: string, ext: string, pattern: RegExp): Set<string> {
  const out = new Set<string>()
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(ext) || PLUGIN_OWNED.test(f)) continue
    for (const m of readFileSync(join(dir, f), 'utf8').matchAll(pattern)) out.add(m[1]!)
  }

  return out
}

/** Every `.ts` source under `dir`, tests excluded, and the list of all names that the runtimes declare, which emits none. */
function sources(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && !f.includes('tests/') && !f.endsWith('.test.ts') && f !== 'runtime-names.ts')
    .map((f) => join(dir, f))
}

/**
 * The helper names an emitter can write: every `pyreonXxx` word in the compiler's sources and in every package's
 * native plugin, as a word rather than `pyreonXxx(`, because some are composed from a table (`'+': 'pyreonAdd'`).
 * A runtime helper no emitter names is internal to the runtime and needs no stub.
 */
function emitterNames(): Set<string> {
  const files = sources(SRC).filter((f) => !/-stubs\.ts$|[/]validate\.ts$/.test(f))
  const packages = join(NATIVE, '..')
  for (const group of readdirSync(packages)) {
    const groupDir = join(packages, group)
    if (!statSync(groupDir).isDirectory()) continue
    for (const pkg of readdirSync(groupDir)) files.push(...sources(join(groupDir, pkg, 'src', 'native-plugin')))
  }
  const out = new Set<string>()
  for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/\b(pyreon[A-Z]\w*)\b/g)) out.add(m[1]!)

  return out
}

const emitted = emitterNames()
// Top-level declarations only (column 0): a method of a runtime type is not a free function.
const swiftHelpers = [...declared(SWIFT_RUNTIME, '.swift', /^public func (pyreon[A-Z]\w*)/gm)].filter((n) => emitted.has(n))
const kotlinHelpers = [...declared(KOTLIN_RUNTIME, '.kt', /^(?:public )?(?:inline )?fun (?:<[^>]+> )?(pyreon[A-Z]\w*)/gm)].filter((n) => emitted.has(n))

const helperTable = new Set(
  [...readFileSync(join(SRC, 'validate.ts'), 'utf8').matchAll(/\{ name: '(\w+)', file: '\w+\.swift' \}/g)].map((m) => m[1]!),
)

// The stubs gate links the real `PyreonCollections.swift` beside the stubs (`swiftCollectionsRuntime`).
const swiftStubs = readFileSync(join(SRC, 'swift-stubs.ts'), 'utf8') + readFileSync(join(SWIFT_RUNTIME, 'PyreonCollections.swift'), 'utf8')
const declares = (text: string, kw: string, n: string): boolean => new RegExp(`\\b${kw} (?:<[^>]+> )?${n}[(<]`).test(text)
const kotlinStubs = readFileSync(join(SRC, 'kotlin-stubs.ts'), 'utf8')

describe('every runtime helper the emitter names is known to every type gate', () => {
  it('the derivation finds the helpers (a regex that matched nothing would pass vacuously)', () => {
    expect(swiftHelpers).toContain('pyreonTruthy')
    expect(swiftHelpers).toContain('pyreonAdd')
    expect(kotlinHelpers).toContain('pyreonTruthy')
    expect(kotlinHelpers).toContain('pyreonNumberString')
    // A helper only a native plugin emits (the validation plugin's safe-parse).
    expect(kotlinHelpers).toContain('pyreonSchemaObjectOf')
    // A helper declared `public fun` (PyreonSlice.kt).
    expect(kotlinHelpers).toContain('pyreonSlice')
  })
  it('Swift: SWIFT_RUNTIME_HELPERS links each one for the real-SDK typecheck', () => {
    expect(swiftHelpers.filter((n) => !helperTable.has(n))).toEqual([])
  })
  it('Swift: swift-stubs.ts declares each one', () => {
    expect(swiftHelpers.filter((n) => !declares(swiftStubs, 'func', n))).toEqual([])
  })
  it('Kotlin: kotlin-stubs.ts declares each one', () => {
    expect(kotlinHelpers.filter((n) => !declares(kotlinStubs, 'fun', n))).toEqual([])
  })
})

// `!ratio()` on a fractional signal emits `pyreonTruthy`; each gate must accept it (web: "filled").
const RATIO = `
import { signal } from '@pyreon/reactivity'
import { Text } from '@pyreon/primitives'
export function Ratio() {
  const ratio = signal(0.5)
  return <Text>{!ratio() ? 'empty' : 'filled'}</Text>
}
`

describe('a pyreonTruthy emit passes each type gate', () => {
  const swift = transform(RATIO, { target: 'swift' }).code ?? ''
  const kotlin = transform(RATIO, { target: 'kotlin' }).code ?? ''
  it('the emit names the helper on both targets', () => {
    expect(swift).toContain('pyreonTruthy(')
    expect(kotlin).toContain('pyreonTruthy(')
  })
  it('validateSwiftWithStubs', () => {
    const r = validateSwiftWithStubs(swift)
    expect(r.ok, r.error).toBe(true)
  })
  it.runIf(isSwiftUIAvailable())('validateSwiftTypecheck (real SDK, what `pyreon-native check --typecheck` runs)', () => {
    const r = validateSwiftTypecheck(swift)
    expect(r.ok, r.error).toBe(true)
  })
  it.runIf(isKotlincAvailable())('validateKotlin', () => {
    const r = validateKotlin(kotlin)
    expect(r.ok, r.error).toBe(true)
  })
})
