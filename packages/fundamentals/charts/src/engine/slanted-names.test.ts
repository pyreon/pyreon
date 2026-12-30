// Slanted names hang down to the left of their places: the first ones must still begin in the chart.

import { describe, expect, it } from 'vitest'
import { HEAT_RAMP } from './heat'
import { heatGridFrom, heatPlotFor, renderHeatChart } from './heat-chart'
import { bars, line, resolveCategories, resolveMarks } from './marks'
import { defaultTheme, layoutChart, renderChart } from './render'
import type { ChartSpec } from './render'
import { measureApprox } from './svg'
import type { DrawCmd } from './types'

const measure = measureApprox()
const size = defaultTheme.fontSize
const words = ['Customer retention', 'Warehouse', 'Payment service', 'Support']
const long = (count: number): string[] => Array.from({ length: count }, (_, i) => `${words[i % 4]!} ${i}`)

const specOf = (names: string[], width: number, more: Partial<ChartSpec> = {}): ChartSpec => ({
  width,
  height: 240,
  series: resolveMarks(names, [bars<string>((_, i) => i + 1)]),
  categories: resolveCategories(names, (d: string) => d),
  theme: defaultTheme,
  showXAxis: true,
  showYAxis: true,
  showGrid: true,
  ...more,
})

const slanted = (cmds: DrawCmd[]) => cmds.flatMap((c) => (c.kind === 'text' && c.rotate === -45 ? [c] : []))
/** The left edge of a slanted name: the upper corner of its first letter. */
const beginOf = (c: { text: string; at: { x: number } }): number => c.at.x - (measure(c.text, size) + size / 2) * Math.SQRT1_2
const drawHeat = (names: string[], width: number) => renderHeatChart(heatGridFrom(names, names.map(() => 'Mon'), names.map((_, i) => i)), width, 220, defaultTheme, HEAT_RAMP, 1, measure)

describe.each([[320, 5], [320, 12], [320, 24], [320, 52], [480, 12], [640, 24], [1100, 52]])('%i px with %i names', (width, count) => {
  it('each slanted name of a chart begins in the chart', () => {
    const names = slanted(renderChart(specOf(long(count), width), measure))
    expect(names.length).toBeGreaterThanOrEqual(count / 5)
    for (const c of names) expect(beginOf(c), c.text).toBeGreaterThanOrEqual(-0.01)
  })

  it('each slanted column name of a heatmap begins in the chart', () => {
    const names = slanted(drawHeat(long(count), width))
    expect(names.length).toBeGreaterThanOrEqual(count / 5)
    for (const c of names) expect(beginOf(c), c.text).toBeGreaterThanOrEqual(-0.01)
  })

  it('names that are left out leave a line of text between the others', () => {
    const names = slanted(renderChart(specOf(long(count), width), measure))
    for (let i = 1; i < names.length; i++) expect(names[i]!.at.x - names[i - 1]!.at.x).toBeGreaterThanOrEqual(size * 1.3 - 0.01)
  })
})

describe('the plot', () => {
  /** Long names behind short ones, which have the room they need. */
  const shortFirst = [...Array.from({ length: 6 }, (_, i) => `Q${i}`), ...long(8)]
  const upright = layoutChart(specOf(shortFirst.map((_, i) => `${i}`), 480), measure).plot

  it('stays as wide as with upright names when no name would be cut', () => {
    const spec = specOf(shortFirst, 480)
    expect(slanted(renderChart(spec, measure))).toHaveLength(14)
    const plot = layoutChart(spec, measure).plot
    expect([plot.x, plot.w]).toEqual([upright.x, upright.w])
    expect(heatPlotFor(heatGridFrom(shortFirst, shortFirst.map(() => 'Mon'), shortFirst.map(() => 1)), 480, 220, size, measure).x).toBe(measure('Mon', size) + 8)
  })

  it('moves by exactly the part of the name that has no room', () => {
    const names = slanted(renderChart(specOf(long(12), 480), measure))
    expect(Math.min(...names.map((c) => beginOf(c)))).toBeCloseTo(0, 2)
  })

  it('keeps half of its width beside names that are longer than the chart', () => {
    const endless = Array.from({ length: 6 }, (_, i) => `${'A very long name '.repeat(6)}${i}`)
    const plot = layoutChart(specOf(endless, 320), measure).plot
    const before = layoutChart(specOf(['a'], 320), measure).plot
    expect(plot.w).toBeGreaterThan(before.w * 0.45)
    expect(plot.x + plot.w).toBe(before.x + before.w)
  })
})

it('slanted numbers begin in the chart as well, where the y axis is hidden', () => {
  const values = [1_000_000, 2_000_000, 3_000_000]
  const spec: ChartSpec = { ...specOf([], 320), series: resolveMarks(values, [line<number>((v) => v)]), xValues: values, xLabels: 'rotate', showYAxis: false }
  const numbers = slanted(renderChart(spec, measure))
  expect(numbers.length).toBeGreaterThan(1)
  for (const c of numbers) expect(beginOf(c), c.text).toBeGreaterThanOrEqual(-0.01)
})
