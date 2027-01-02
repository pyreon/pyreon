// A type of the app can have the name of one that the generated chart engine declares, as an `interface Slice` beside the
// pie's own `Slice`. Native code writes both by their bare names, so the app's one has a `_` at its end there.

import { describe, expect, it } from 'vitest'
import { CHART_ENGINE_STRUCTS } from '../../../../fundamentals/charts/src/native-plugin/engine-structs'
import { KOTLIN_RESERVED_NAMES } from '../kotlin-reserved-names'
import { isSwiftReservedName } from '../swift-reserved-rename'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './charts-plugin'

const PIE = `import { PieChart } from '@pyreon/charts/engine'
interface Slice { value: number; label: string }
const ROWS: Slice[] = [{ value: 1, label: 'a' }, { value: 2, label: 'b' }]
export function Board() {
  return <PieChart data={ROWS} value={(d) => d.value} label={(d) => d.label} height={200} />
}
`

describe('a type of the app with the name of one of the chart engine', () => {
  it('has a name of its own on both targets', () => {
    const swift = transform(PIE, { target: 'swift' })
    const kotlin = transform(PIE, { target: 'kotlin' })

    expect([...swift.warnings, ...kotlin.warnings]).toEqual([])
    expect(swift.code).toContain('struct Slice_: Codable')
    expect(kotlin.code).toMatch(/data class Slice_\(/)
  })

  it('has one for every type of the engine', () => {
    // Kotlin: a name that begins with `Pyreon` is never one of the app.
    const names = CHART_ENGINE_STRUCTS.map(({ name }) => name)

    expect(names.length).toBeGreaterThan(100)
    expect(names.filter((name) => !isSwiftReservedName(name))).toEqual([])
    expect(names.filter((name) => !name.startsWith('Pyreon') && !KOTLIN_RESERVED_NAMES.has(name))).toEqual([])
  })

  it.skipIf(!isSwiftcAvailable())('compiles with swiftc', () => {
    const result = validateSwiftWithStubs(transform(PIE, { target: 'swift' }).code)
    expect(result.ok, result.error ?? '').toBe(true)
  })

  it.skipIf(!isKotlincAvailable())('compiles with kotlinc', () => {
    const result = validateKotlin(transform(PIE, { target: 'kotlin' }).code)
    expect(result.ok, result.error ?? '').toBe(true)
  })
})
