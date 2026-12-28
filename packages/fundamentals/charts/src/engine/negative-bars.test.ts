// Bars and areas on an axis that ends at zero or below it: they hang from zero, as the bars of a mixed chart do.

import { describe, expect, it } from 'vitest'
import { area, bars, groupedBars, resolveCategories, resolveMarks } from './marks'
import { plotHitBars } from './plot-hit'
import { zeroLine } from './scale'
import { defaultTheme, layoutChart, renderChart } from './render'
import type { ChartSpec } from './render'
import type { DrawCmd, Rect } from './types'

interface Row { name: string; v: number }

const LOSSES: Row[] = [{ name: 'p', v: -100 }, { name: 'q', v: -50 }, { name: 'r', v: Number.NaN }]
const measure = (): number => 10

const specOf = (kind: 'plain' | 'grouped', rows: Row[], horizontal: boolean, more: Partial<ChartSpec> = {}): ChartSpec => ({
  width: 400,
  height: 300,
  series: resolveMarks(rows, [(kind === 'plain' ? bars : groupedBars)<Row>((d) => d.v)]),
  categories: resolveCategories(rows, (d: Row) => d.name),
  theme: defaultTheme,
  showXAxis: false,
  showYAxis: false,
  showGrid: false,
  horizontal,
  ...more,
})

const plotOf = (spec: ChartSpec): Rect => layoutChart(spec, measure).plot
const drawn = (spec: ChartSpec): Extract<DrawCmd, { kind: 'rect' }>[] => renderChart(spec, measure).flatMap((c) => (c.kind === 'rect' ? [c] : []))

/** Where a bar begins and how long it is, as shares of the plot along the value axis, from the axis' low end. */
function share(r: Rect, plot: Rect, horizontal: boolean): [number, number] {
  return horizontal ? [(r.x - plot.x) / plot.w, r.w / plot.w] : [(plot.y + plot.h - r.y - r.h) / plot.h, r.h / plot.h]
}

const CASES = (['plain', 'grouped'] as const).flatMap((kind) => [false, true].map((horizontal) => ({ kind, horizontal, title: `${kind}, ${horizontal ? 'horizontal' : 'vertical'}` })))

describe.each(CASES)('only negative values: $title', ({ kind, horizontal }) => {
  it('each bar hangs from zero and is as long as its value; a gap has no length', () => {
    const spec = specOf(kind, LOSSES, horizontal)
    const plot = plotOf(spec)
    const [full, half, gap] = drawn(spec).map((c) => share(c.rect, plot, horizontal))
    expect(full).toEqual([0, 1])
    expect(half![0]).toBeCloseTo(0.5, 9)
    expect(half![1]).toBeCloseTo(0.5, 9)
    expect(gap![1]).toBe(0)
  })

  it('a reversed axis has zero at the other end, and the bars with it', () => {
    const spec = specOf(kind, LOSSES, horizontal, { yInverse: true })
    const plot = plotOf(spec)
    const [full, half] = drawn(spec).map((c) => share(c.rect, plot, horizontal))
    expect(full).toEqual([0, 1])
    expect(half![0]).toBeCloseTo(0, 9)
    expect(half![1]).toBeCloseTo(0.5, 9)
  })

  it('on an axis from -200 to -50 they hang from -50, the end nearer to zero', () => {
    const spec = specOf(kind, LOSSES, horizontal, { yDomain: { min: -200, max: -50 } })
    const plot = plotOf(spec)
    const [hundred, fifty] = drawn(spec).map((c) => share(c.rect, plot, horizontal))
    expect(hundred![0]).toBeCloseTo(2 / 3, 9)
    expect(hundred![1]).toBeCloseTo(1 / 3, 9)
    expect(fifty![1]).toBeCloseTo(0, 9)
  })

  it('the pointer finds a bar where it is drawn, and nothing beside its end', () => {
    const spec = specOf(kind, LOSSES, horizontal)
    const plot = plotOf(spec)
    const half = drawn(spec)[1]!.rect
    const at = (part: number): number => (horizontal
      ? plotHitBars(spec, measure, plot.x + plot.w * part, half.y + half.h / 2)
      : plotHitBars(spec, measure, half.x + half.w / 2, plot.y + plot.h * (1 - part)))
    expect(at(0.75)).toBe(1)
    expect(at(0.25)).toBe(-1)
  })

  it('its value stands past the free end', () => {
    const rows = LOSSES.slice(0, 2)
    const spec = specOf(kind, rows, horizontal)
    const series = spec.series.map((s) => ({ ...s, showValues: true }))
    const label = renderChart({ ...spec, series }, measure).find((c) => c.kind === 'text' && c.text === '-50')
    const r = drawn(spec)[1]!.rect
    if (label?.kind !== 'text') throw new Error('no label')
    if (horizontal && kind === 'plain') expect(label.at.x).toBe(r.x - 4)
    if (!horizontal) expect(label.at.y).toBe(r.y + r.h + 4)
  })
})

it('the zero line is zero inside the domain, and its nearer end outside', () => {
  const of = (min: number, max: number) => zeroLine({ min, max })
  expect([of(-10, 5), of(0, 5), of(-10, 0), of(50, 200), of(-200, -50)]).toEqual([0, 0, 0, 50, -50])
  // The same domains from the high end to the low one.
  expect([of(5, -10), of(5, 0), of(0, -10), of(200, 50), of(-50, -200)]).toEqual([0, 0, 0, 50, -50])
})

it('the rounded corners are at the free end', () => {
  const corners = (horizontal: boolean) => drawn(specOf('plain', LOSSES.slice(0, 1), horizontal))[0]!.corners
  expect(corners(false)).toEqual([0, 0, 3, 3])
  expect(corners(true)).toEqual([3, 0, 0, 3])
})

describe('the foot of an area', () => {
  /** Where the area is closed, as a share of the plot from its bottom. */
  const footOf = (values: number[], more: Partial<ChartSpec> = {}): number => {
    const rows = values.map((v, i) => ({ name: `n${i}`, v }))
    const spec = { ...specOf('plain', rows, false, more), series: resolveMarks(rows, [area<Row>((d) => d.v)]) }
    const plot = plotOf(spec)
    const shape = renderChart(spec, measure).find((c) => c.kind === 'polygon')
    if (shape?.kind !== 'polygon') throw new Error('no area')
    // The last two points close the area.
    const y = shape.points[shape.points.length - 1]!.y
    expect(shape.points[shape.points.length - 2]!.y).toBe(y)

    return (plot.y + plot.h - y) / plot.h
  }

  it('is at the top when all values are negative, so the largest loss has the largest area', () => {
    expect(footOf([-100, -20, -60])).toBe(1)
    expect(footOf([-100, -20], { yDomain: { min: -200, max: -10 } })).toBe(1)
    expect(footOf([-100, -20], { yInverse: true })).toBe(0)
  })

  it('is the zero line when the axis has both signs, as for the bars beside it', () => {
    expect(footOf([-100, 60], { yDomain: { min: -100, max: 300 } })).toBeCloseTo(0.25, 9)
    expect(footOf([100, 60], { yDomain: { min: -100, max: 300 } })).toBeCloseTo(0.25, 9)
    expect(footOf([-100, 60], { yDomain: { min: -100, max: 300 }, yInverse: true })).toBeCloseTo(0.75, 9)
  })

  it('stays at the low end of an axis without negative values', () => {
    expect(footOf([100, 20, 60])).toBe(0)
    expect(footOf([100, 60], { yDomain: { min: 50, max: 200 } })).toBe(0)
    expect(footOf([100, 20], { yInverse: true })).toBe(1)
  })
})
