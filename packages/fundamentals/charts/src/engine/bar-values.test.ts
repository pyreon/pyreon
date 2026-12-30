// Where the value of a bar stands: past its free end, on the bar's own line, for every kind of bar and both directions.

import { describe, expect, it } from 'vitest'
import { bars, groupedBars, resolveMarks } from './marks'
import { defaultTheme, renderChart } from './render'
import type { ChartSpec } from './render'
import type { DrawCmd, Rect } from './types'

interface Row { v: number; w: number }

const ROWS: Row[] = [{ v: 80, w: 31 }, { v: -50, w: 45 }, { v: 20, w: -25 }]
const measure = (): number => 10

const specOf = (kind: 'plain' | 'grouped', rows: Row[], more: Partial<ChartSpec> = {}): ChartSpec => ({
  width: 400,
  height: 300,
  series: resolveMarks(rows, kind === 'plain'
    ? [bars<Row>((d) => d.v, { showValues: true })]
    : [groupedBars<Row>((d) => d.v, { showValues: true }), groupedBars<Row>((d) => d.w, { showValues: true })]),
  categories: rows.map((_, i) => `c${i}`),
  theme: defaultTheme,
  showXAxis: false,
  showYAxis: false,
  showGrid: false,
  ...more,
})

type Label = Extract<DrawCmd, { kind: 'text' }>

/** Each bar with its value, in the order they are drawn. */
function pairs(spec: ChartSpec): { bar: Rect; label: Label }[] {
  const cmds = renderChart(spec, measure)
  const rects = cmds.flatMap((c) => (c.kind === 'rect' ? [c.rect] : []))
  const labels = cmds.flatMap((c) => (c.kind === 'text' ? [c] : []))
  expect(labels).toHaveLength(rects.length)

  return rects.map((bar, i) => ({ bar, label: labels[i]! }))
}

describe.each(['plain', 'grouped'] as const)('%s bars', (kind) => {
  it('a horizontal bar has its value past its end, at half its height', () => {
    for (const { bar, label } of pairs(specOf(kind, ROWS, { horizontal: true }))) {
      const negative = label.text.startsWith('-')
      expect(label.at, label.text).toEqual({ x: negative ? bar.x - 4 : bar.x + bar.w + 4, y: bar.y + bar.h / 2 })
      expect([label.align, label.baseline]).toEqual([negative ? 'end' : 'start', 'middle'])
    }
  })

  it('a vertical bar has its value above its top, or below its lower end when it is negative', () => {
    for (const { bar, label } of pairs(specOf(kind, ROWS))) {
      const negative = label.text.startsWith('-')
      expect(label.at, label.text).toEqual({ x: bar.x + bar.w / 2, y: negative ? bar.y + bar.h + 4 : bar.y - 4 })
      expect([label.align, label.baseline]).toEqual(['middle', negative ? 'top' : 'bottom'])
    }
  })

  it.each([false, true])('on a reversed axis the value is at the free end too (horizontal: %s)', (horizontal) => {
    for (const { bar, label } of pairs(specOf(kind, ROWS, { horizontal, yInverse: true }))) {
      const negative = label.text.startsWith('-')
      if (horizontal) expect(label.at.x, label.text).toBe(negative ? bar.x + bar.w + 4 : bar.x - 4)
      else expect(label.at.y, label.text).toBe(negative ? bar.y - 4 : bar.y + bar.h + 4)
    }
  })
})
