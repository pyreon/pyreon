// Bars while they appear (`progress` below 1): plain, stacked and grouped, in both directions.
//
// The finished chart was always right, so a test that looks at it alone sees
// nothing. What a viewer saw was a jump in the last frame: that is stated here
// first, then where each bar has to be on its way.

import { describe, expect, it } from 'vitest'
import { bars, groupedBars, resolveCategories, resolveMarks, stackedBars } from './marks'
import { defaultTheme, layoutChart, renderChart, resolveYDomain } from './render'
import type { ChartSpec } from './render'
import { xPx, yPx } from './scale'
import type { Rect } from './types'

interface Row { name: string; a: number; b: number }
type Kind = 'plain' | 'stacked' | 'grouped'

const KINDS: Kind[] = ['plain', 'stacked', 'grouped']
const MARK = { plain: bars, stacked: stackedBars, grouped: groupedBars }

const DATA: Record<string, Row[]> = {
  positive: [{ name: 'p', a: 100, b: 100 }, { name: 'q', a: 30, b: 70 }],
  'mixed-sign': [{ name: 'p', a: 100, b: -60 }, { name: 'q', a: -40, b: -30 }],
  negative: [{ name: 'p', a: -100, b: -50 }, { name: 'q', a: -20, b: -80 }],
}

const specOf = (kind: Kind, rows: Row[], horizontal: boolean, more: Partial<ChartSpec> = {}): ChartSpec => ({
  width: 400,
  height: 300,
  series: resolveMarks(rows, kind === 'plain' ? [MARK.plain<Row>((d) => d.a)] : [MARK[kind]<Row>((d) => d.a), MARK[kind]<Row>((d) => d.b)]),
  categories: resolveCategories(rows, (d: Row) => d.name),
  theme: defaultTheme,
  showXAxis: false,
  showYAxis: false,
  showGrid: false,
  horizontal,
  ...more,
})

const measure = (): number => 10
const plotOf = (spec: ChartSpec): Rect => layoutChart(spec, measure).plot

/** The bars at one moment: per category its first series, then its second. */
function barsAt(spec: ChartSpec, progress: number): Rect[] {
  return renderChart({ ...spec, progress }, measure).flatMap((c) => (c.kind === 'rect' ? [c.rect] : []))
}

/** A bar's two ends along the value axis, and its place across it. */
const ends = (r: Rect, horizontal: boolean): [number, number] => (horizontal ? [r.x, r.x + r.w] : [r.y, r.y + r.h])
const across = (r: Rect, horizontal: boolean): [number, number] => (horizontal ? [r.y, r.h] : [r.x, r.w])

const CASES = KINDS.flatMap((kind) => [false, true].flatMap((horizontal) => [false, true].flatMap((yInverse) => Object.keys(DATA).map((sign) => ({
  kind, horizontal, yInverse, sign,
  title: `${kind}, ${horizontal ? 'horizontal' : 'vertical'}${yInverse ? ', reversed axis' : ''}, ${sign}`,
})))))

describe('bars while they appear', () => {
  it.each(CASES)('$title: the last frame before the end is all but the finished chart', ({ kind, horizontal, yInverse, sign }) => {
    const spec = specOf(kind, DATA[sign]!, horizontal, { yInverse })
    const done = barsAt(spec, 1)
    const almost = barsAt(spec, 0.999)
    expect(almost).toHaveLength(done.length)
    expect(done).toHaveLength(kind === 'plain' ? 2 : 4)
    for (let i = 0; i < done.length; i++) {
      for (const key of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(almost[i]![key] - done[i]![key]), `bar ${i}, ${key}`).toBeLessThan(0.5)
    }
  })

  it.each(CASES)('$title: half way, each bar has half its length and its own place across the axis', ({ kind, horizontal, yInverse, sign }) => {
    const spec = specOf(kind, DATA[sign]!, horizontal, { yInverse })
    const done = barsAt(spec, 1)
    const half = barsAt(spec, 0.5)
    for (let i = 0; i < done.length; i++) {
      const [a0, a1] = ends(done[i]!, horizontal)
      const [h0, h1] = ends(half[i]!, horizontal)
      expect(h1 - h0).toBeCloseTo((a1 - a0) / 2, 6)
      expect(across(half[i]!, horizontal)).toEqual(across(done[i]!, horizontal))
    }
  })

  it.each([false, true])('a stacked segment stays on the one below it at every moment (horizontal: %s)', (horizontal) => {
    const spec = specOf('stacked', DATA['positive']!, horizontal)
    for (const progress of [0.1, 0.5, 0.9]) {
      const [first, second] = barsAt(spec, progress)
      // Upward on a vertical chart: the second one ends where the first begins.
      if (horizontal) expect(second!.x).toBeCloseTo(first!.x + first!.w, 6)
      else expect(second!.y + second!.h).toBeCloseTo(first!.y, 6)
    }
  })

  it.each([false, true])('a stack grows from zero, also one that hangs from it (horizontal: %s)', (horizontal) => {
    for (const sign of Object.keys(DATA)) {
      const spec = specOf('stacked', DATA[sign]!, horizontal)
      const dom = resolveYDomain(spec)
      const zero = horizontal ? xPx(dom, plotOf(spec), 0) : yPx(dom, plotOf(spec), 0)
      for (const r of barsAt(spec, 0)) expect(ends(r, horizontal).map((e) => Math.abs(e - zero) < 1e-6), sign).toEqual([true, true])
      const done = barsAt(spec, 1)
      const part = barsAt(spec, 0.25)
      for (let i = 0; i < done.length; i++) {
        const [lo, hi] = ends(done[i]!, horizontal)
        const [l, h] = ends(part[i]!, horizontal)
        expect(l - zero, sign).toBeCloseTo((lo - zero) / 4, 6)
        expect(h - zero, sign).toBeCloseTo((hi - zero) / 4, 6)
      }
    }
  })

  it('a stack on an axis without zero grows from the end that is nearer to it', () => {
    const floor = specOf('stacked', [{ name: 'p', a: 100, b: 100 }], false, { yDomain: { min: 50, max: 200 } })
    const plot = plotOf(floor)
    for (const r of barsAt(floor, 0)) expect([r.y, r.h]).toEqual([plot.y + plot.h, 0])
    const ceiling = specOf('stacked', [{ name: 'p', a: -100, b: -100 }], false, { yDomain: { min: -200, max: -50 } })
    for (const r of barsAt(ceiling, 0)) expect([r.y, r.h]).toEqual([plotOf(ceiling).y, 0])
  })

  it('the outline of a highlighted segment goes with it', () => {
    for (const kind of ['stacked', 'grouped'] as const) {
      for (const horizontal of [false, true]) {
        const spec = { ...specOf(kind, DATA['positive']!, horizontal, { emphasis: { highlight: 0, selected: [] } }), progress: 0.5 }
        const cmds = renderChart(spec, measure)
        const outlines = cmds.flatMap((c) => (c.kind === 'polyline' ? [c.points[0]!] : []))
        const bodies = barsAt({ ...spec, emphasis: undefined }, 0.5)
        expect(outlines).toHaveLength(2)
        expect(outlines).toEqual(bodies.slice(0, 2).map((r) => ({ x: r.x, y: r.y })))
      }
    }
  })

  it('plain bars grow as they always did', () => {
    const at = (horizontal: boolean): number[][] => barsAt(specOf('plain', [{ name: 'p', a: 100, b: 0 }, { name: 'q', a: -40, b: 0 }], horizontal), 0.5)
      .map((r) => ends(r, horizontal).map((e) => Math.round(e * 10) / 10))
    expect(at(false)).toEqual([[112.3, 216.6], [216.6, 258.3]])
    expect(at(true)).toEqual([[129.3, 258.7], [77.6, 129.3]])
  })
})
