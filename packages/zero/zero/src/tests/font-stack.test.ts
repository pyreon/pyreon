/**
 * `createFallbackFont` against `createFontStack` from @capsizecss/core, which
 * it replaced (a devDependency used only here), for every font in
 * @capsizecss/metrics over every system fallback `fallbackAdjust` accepts.
 *
 * Two deliberate differences:
 * - Upstream leaves out a vertical override when the web font's RAW number is 0
 *   or equals the fallback's raw number, whatever the two em sizes and the size
 *   adjustment are. The fallback then keeps its own metric and the swap shifts.
 *   Ours leaves an override out only when it would change nothing.
 * - Upstream does not quote `3270` or `Serif`, or escape a quote in a name.
 */
import { createFontStack } from '@capsizecss/core'
import { entireMetricsCollection } from '@capsizecss/metrics/entireMetricsCollection'
import { describe, expect, it } from 'vitest'
import { type FontMetrics, systemFallbackMetrics } from '../font-fallback'
import { createFallbackFont } from '../font-stack'

const SYSTEM = [
  'Arial',
  'Times New Roman',
  'Courier New',
  'Georgia',
  'Helvetica',
  'Verdana',
  'Tahoma',
  'Trebuchet MS',
]

async function system(name: string): Promise<FontMetrics> {
  const metrics = await systemFallbackMetrics(name)
  if (!metrics) {
    throw new Error(`no metrics for ${name}`)
  }

  return metrics
}

/** Whether upstream leaves this descriptor out: raw value 0, or the fallback's raw value. */
function leftOutByRawValue(line: string, font: FontMetrics, fallback: FontMetrics): boolean {
  const metric = (['ascent', 'descent', 'line-gap'] as const).find((name) => line.startsWith(`  ${name}-override:`))
  if (!metric) {
    return false
  }
  const key = metric === 'line-gap' ? 'lineGap' : metric

  return font[key] === 0 || Math.abs(font[key]) === Math.abs(fallback[key])
}

const UBUNTU: FontMetrics = {
  familyName: 'Ubuntu',
  ascent: 932,
  descent: -189,
  lineGap: 28,
  unitsPerEm: 1000,
  xWidthAvg: 459,
}

describe('createFallbackFont: same output as capsize createFontStack', () => {
  it.each(SYSTEM)('every font in the metrics collection over %s', async (name) => {
    const fallback = await system(name)
    const fonts: FontMetrics[] = Object.values(entireMetricsCollection)
    expect(fonts.length).toBeGreaterThan(1500)

    const wrong: string[] = []
    let added = 0
    for (const font of fonts) {
      const ours = createFallbackFont(font, fallback)
      const theirs = createFontStack([font, fallback])
      const lines = new Set(theirs.fontFaces.split('\n'))
      const extra = ours.fontFaces.split('\n').filter((line) => !lines.has(line))
      // Without the overrides upstream left out, the two are the same string.
      const rest = ours.fontFaces.split('\n').filter((line) => lines.has(line)).join('\n')
      const explained = extra.every((line) => leftOutByRawValue(line, font, fallback))
      if (ours.fontFamily !== theirs.fontFamily || rest !== theirs.fontFaces || !explained) {
        wrong.push(font.familyName)
      }
      added += extra.length > 0 ? 1 : 0
    }
    expect(wrong).toEqual([])
    expect(added).toBeLessThan(40)
  })

  it('metrics unpacked from a font file (no subsets, zero line gap, no width data)', async () => {
    const arial = await system('Arial')
    for (const font of [UBUNTU, { ...UBUNTU, lineGap: 0 }, { ...UBUNTU, lineGap: -28 }, { ...UBUNTU, xWidthAvg: 0 }]) {
      expect(createFallbackFont(font, arial)).toEqual(createFontStack([font, arial]))
    }
  })
})

describe('createFallbackFont: overrides upstream leaves out', () => {
  it('a descent whose raw number matches the fallback, on a different em size', async () => {
    const arial = await system('Arial')
    // 434 of 1000 is not 434 of 2048: the fallback needs the override.
    const { fontFaces } = createFallbackFont({ ...UBUNTU, descent: -434 }, arial)
    expect(fontFaces).toContain('descent-override: 42.152%;')
  })

  it('leaves out every override for a font over itself', async () => {
    const arial = await system('Arial')
    expect(createFallbackFont(arial, arial).fontFaces).toBe(
      `@font-face {\n  font-family: "Arial Fallback";\n  src: local('Arial'), local('ArialMT');\n}`,
    )
  })
})

describe('createFallbackFont: family names as CSS', () => {
  it('quotes a name CSS would not read as one identifier, or would read as a keyword', async () => {
    const arial = await system('Arial')
    const family = (familyName: string): string =>
      createFallbackFont({ ...UBUNTU, familyName }, arial).fontFamily
    expect(family('Ubuntu')).toBe('Ubuntu, "Ubuntu Fallback", Arial')
    expect(family('3270')).toBe('"3270", "3270 Fallback", Arial')
    expect(family('Exo 2')).toBe('"Exo 2", "Exo 2 Fallback", Arial')
    expect(family('Serif')).toBe('"Serif", "Serif Fallback", Arial')
  })

  it('escapes a name that would end the string', async () => {
    const arial = await system('Arial')
    const { fontFamily, fontFaces } = createFallbackFont(
      { ...UBUNTU, familyName: 'a"; } body { display: none } \\\n' },
      { ...arial, fullName: "x'), url('evil", postscriptName: 'x' },
    )
    expect(fontFamily.startsWith('"a\\"; } body { display: none } \\\\\\a "')).toBe(true)
    expect(fontFaces).toContain('font-family: "a\\"; } body { display: none } \\\\\\a  Fallback";')
    expect(fontFaces).toContain("src: local('x\\'), url(\\'evil'), local('x');")
  })
})
