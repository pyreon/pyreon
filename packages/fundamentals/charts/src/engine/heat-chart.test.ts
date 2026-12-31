import { describe, expect, it } from 'vitest'
import { heatGridFrom, heatPlotFor, hitHeatChart, renderHeatChart } from './heat-chart'
import { HEAT_RAMP } from './heat'
import { defaultTheme } from './render'
import { measureApprox, renderSvg } from './svg'
import { heatmapToSvg } from './family-svg'
import { fitNames } from './layout'
import type { DrawCmd } from './types'

const measure = measureApprox()
const texts = (cs: DrawCmd[]) => cs.filter((c): c is Extract<DrawCmd, { kind: 'text' }> => c.kind === 'text')
const rects = (cs: DrawCmd[]) => cs.filter((c): c is Extract<DrawCmd, { kind: 'rect' }> => c.kind === 'rect')

describe('heatGridFrom', () => {
  it('keeps first-seen category order on both axes and aggregates by cell', () => {
    const g = heatGridFrom(['10', '09', '10', '09'], ['Tue', 'Mon', 'Mon', 'Tue'], [1, 2, 3, 4])
    expect(g.cols).toEqual(['10', '09'])
    expect(g.rows).toEqual(['Tue', 'Mon'])
    expect(g.cells.length).toBe(4)
    expect(g.min).toBe(1)
    expect(g.max).toBe(4)
  })
  it('a NaN value counts as 0, and short y / value arrays fall back to an empty row and 0', () => {
    const g = heatGridFrom(['a', 'b'], ['r'], [Number.NaN])
    expect(g.rows).toEqual(['r', ''])
    const values = g.cells.map((c) => c.value).sort()
    expect(values).toEqual([0, 0])
  })
  it('an empty input is an empty grid', () => {
    const g = heatGridFrom([], [], [])
    expect(g.cols).toEqual([])
    expect(g.rows).toEqual([])
    expect(g.cells).toEqual([])
  })
})

describe('heatPlotFor', () => {
  it('sizes the left gutter from the widest row label and the bottom one from the font', () => {
    const g = heatGridFrom(['a', 'a'], ['short', 'a much longer row label'], [1, 2])
    const p = heatPlotFor(g, 300, 200, 11, measure)
    expect(p.x).toBeCloseTo(measure('a much longer row label', 11) + 8)
    expect(p.y).toBe(4)
    expect(p.w).toBeCloseTo(300 - p.x - 4)
    expect(p.h).toBeCloseTo(200 - 4 - (11 + 8))
  })
  it('never goes negative on a tiny canvas', () => {
    const g = heatGridFrom(['a'], ['a very very long label'], [1])
    const p = heatPlotFor(g, 20, 10, 11, measure)
    expect(p.w).toBe(0)
    expect(p.h).toBe(0)
  })
})

describe('renderHeatChart', () => {
  it('draws one cell per datum, then a label per row and per column', () => {
    const g = heatGridFrom(['09', '10', '09', '10'], ['Mon', 'Mon', 'Tue', 'Tue'], [1, 2, 3, 4])
    const cmds = renderHeatChart(g, 300, 200, defaultTheme, HEAT_RAMP, 1, measure)
    expect(rects(cmds).length).toBe(4)
    const rowLabels = texts(cmds).filter((c) => c.align === 'end').map((c) => c.text)
    const colLabels = texts(cmds).filter((c) => c.align === 'middle').map((c) => c.text)
    expect(rowLabels).toEqual(['Mon', 'Tue'])
    expect(colLabels).toEqual(['09', '10'])
    // Row labels sit left of the plot, column labels below it.
    const p = heatPlotFor(g, 300, 200, defaultTheme.fontSize, measure)
    for (const c of texts(cmds)) {
      if (c.align === 'end') expect(c.at.x).toBeLessThan(p.x)
      else expect(c.at.y).toBeGreaterThan(p.y + p.h)
    }
  })
  it('custom stops reach the cells', () => {
    const g = heatGridFrom(['a', 'b'], ['r', 'r'], [0, 10])
    const cmds = renderHeatChart(g, 300, 200, defaultTheme, ['#000000', '#ffffff'], 1, measure)
    const fills = rects(cmds).map((c) => c.fill)
    expect(fills).toContain('rgb(0, 0, 0)')
    expect(fills).toContain('rgb(255, 255, 255)')
  })
})

describe('column names with too little room', () => {
  const size = defaultTheme.fontSize
  const gridOf = (names: string[]) => heatGridFrom([...names, ...names], [...names.map(() => 'Mon'), ...names.map(() => 'Tue')], [...names, ...names].map((_, i) => i))
  const words = ['Customer retention', 'Warehouse', 'Payment service', 'Support']
  const long = (count: number) => Array.from({ length: count }, (_, i) => `${words[i % 4]!} ${i}`)
  const short = (count: number) => Array.from({ length: count }, (_, i) => String(i + 10))
  const drawnNames = (names: string[], w: number, h = 220) => texts(renderHeatChart(gridOf(names), w, h, defaultTheme, HEAT_RAMP, 1, measure)).filter((c) => names.includes(c.text))

  it.each([[320, 5], [320, 12], [320, 24], [320, 52], [480, 12], [1100, 24]])('%i px with %i columns: no name lies on the one beside it', (w, count) => {
    for (const names of [long(count), short(count)]) {
      const drawn = drawnNames(names, w)
      expect(drawn.length).toBeGreaterThanOrEqual(count / 4)
      for (let i = 1; i < drawn.length; i++) {
        const [a, b] = [drawn[i - 1]!, drawn[i]!]
        const apart = b.at.x - a.at.x
        // Upright names touch at half their widths, slanted ones when their lines are closer than a line of text.
        if ((a.rotate ?? 0) === 0) expect(apart, b.text).toBeGreaterThan((measure(a.text, size) + measure(b.text, size)) / 2)
        else expect(apart * Math.SQRT1_2, b.text).toBeGreaterThan(size * 0.9)
      }
    }
  })
  it('names with enough room are all there, upright, and the plot keeps its height', () => {
    const drawn = drawnNames(short(12), 480)
    expect(drawn.map((c) => c.text)).toEqual(short(12))
    expect(drawn.every((c) => c.align === 'middle' && c.rotate === undefined)).toBe(true)
    expect(heatPlotFor(gridOf(short(12)), 480, 220, size, measure).h).toBe(220 - 4 - (size + 8))
  })
  it('slanted names end at the middle of their column and stay above the lower edge', () => {
    const plot = heatPlotFor(gridOf(long(12)), 480, 220, size, measure)
    const drawn = drawnNames(long(12), 480)
    expect(drawn).toHaveLength(12)
    drawn.forEach((c, i) => {
      expect(c.rotate).toBe(-45)
      expect(c.align).toBe('end')
      expect(c.at.x).toBeCloseTo(plot.x + (plot.w / 12) * (i + 0.5), 9)
      expect(c.at.y + (measure(c.text, size) + size / 2) * Math.SQRT1_2).toBeLessThanOrEqual(220)
    })
  })
  it('the axis of a chart with the same room does the same', () => {
    const names = long(24)
    const plot = heatPlotFor(gridOf(names), 320, 220, size, measure)
    const left = measure('Mon', size) + 8
    const axis = fitNames({ names, at: [], left, room: 320 - left - 4, right: 4, height: 220, fontSize: size, mode: 'auto' }, measure)
    expect([axis.rotate, axis.every, axis.left]).toEqual([-45, 2, plot.x])
    expect(drawnNames(names, 320).map((c) => c.text)).toEqual(names.filter((_, i) => i % 2 === 0))
  })
  it('the svg of the server draws the same cells and names', () => {
    const names = long(24)
    const rows = ['Mon', 'Tue'].flatMap((y, r) => names.map((x, i) => ({ x, y, v: r * 24 + i })))
    const svg = heatmapToSvg({ data: rows, x: (d) => d.x, y: (d) => d.y, value: (d) => d.v, width: 320, height: 220 })
    expect(svg).toBe(renderSvg(renderHeatChart(gridOf(names), 320, 220, defaultTheme, defaultTheme.ramp, 1, measure), 320, 220))
  })
  it('row names that have no line of their own are left out, the others stay beside their row', () => {
    const hours = Array.from({ length: 24 }, (_, i) => `${i + 10}:00`)
    const rowNames = (h: number) => {
      const grid = heatGridFrom(hours.map(() => 'Mon'), hours, hours.map((_, i) => i))
      const plot = heatPlotFor(grid, 320, h, size, measure)
      const drawn = texts(renderHeatChart(grid, 320, h, defaultTheme, HEAT_RAMP, 1, measure)).filter((c) => c.text !== 'Mon')
      for (const c of drawn) expect(c.at.y).toBeCloseTo(plot.y + (plot.h / 24) * (hours.indexOf(c.text) + 0.5), 9)
      for (let i = 1; i < drawn.length; i++) expect(drawn[i]!.at.y - drawn[i - 1]!.at.y).toBeGreaterThanOrEqual(size)

      return drawn.map((c) => c.text)
    }
    expect(rowNames(200)).toEqual(hours.filter((_, i) => i % 2 === 0))
    expect(rowNames(400)).toEqual(hours)
  })
  it('a click finds the painted cell above slanted names', () => {
    const grid = gridOf(long(12))
    const cells = rects(renderHeatChart(grid, 480, 220, defaultTheme, HEAT_RAMP, 1, measure))
    const last = cells[cells.length - 1]!.rect
    expect(hitHeatChart(grid, 480, 220, size, 1, measure, last.x + last.w / 2, last.y + last.h - 1)).toBe(23)
    expect(hitHeatChart(grid, 480, 220, size, 1, measure, last.x + last.w / 2, last.y + last.h + 4)).toBe(-1)
  })
})

describe('hitHeatChart', () => {
  it('reports the cell under the pointer and -1 in the gutters', () => {
    const g = heatGridFrom(['09', '10'], ['Mon', 'Mon'], [1, 2])
    const p = heatPlotFor(g, 300, 200, 11, measure)
    const first = hitHeatChart(g, 300, 200, 11, 1, measure, p.x + p.w * 0.25, p.y + p.h / 2)
    const second = hitHeatChart(g, 300, 200, 11, 1, measure, p.x + p.w * 0.75, p.y + p.h / 2)
    expect(first).toBeGreaterThanOrEqual(0)
    expect(second).toBeGreaterThanOrEqual(0)
    expect(first).not.toBe(second)
    expect(hitHeatChart(g, 300, 200, 11, 1, measure, 1, 1)).toBe(-1)
  })
})
