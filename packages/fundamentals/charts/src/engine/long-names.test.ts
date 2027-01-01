// Names that have no room: on an axis each pair of neighbours has to fit, and
// names on one side of a plot leave most of the chart to the plot.

import { describe, expect, it } from 'vitest'
import { fiveNumber } from './boxplot'
import { renderBoxplotChart } from './boxplot-chart'
import { renderCandlestickChart } from './candlestick-chart'
import { candlestickToSvg } from './family-svg'
import { layoutGantt, renderGantt } from './gantt'
import { HEAT_RAMP } from './heat'
import { heatGridFrom, heatPlotFor, renderHeatChart } from './heat-chart'
import { computeLayout, fitLine, fitNames, shortName, startOf } from './layout'
import { bars, line, resolveCategories, resolveMarks } from './marks'
import { defaultTheme, layoutChart, renderChart } from './render'
import { measureApprox, renderSvg } from './svg'
import type { NameFit } from './layout'
import type { ChartSpec } from './render'
import type { DrawCmd } from './types'

const measure = measureApprox()
const size = defaultTheme.fontSize
const issue = ['A', 'B', 'C', 'A rather long name one', 'A rather long name two', 'D']
const customers = ['Customers who came back within a month', 'Customers who never came back afterwards', 'New']

/** Ten sets of names, each short, long or mixed. */
const sets = Array.from({ length: 10 }, (_, s) =>
  Array.from({ length: 3 + s }, (_, i) => ['Jan', 'Warehouse', 'Q1', 'Customer retention', 'A', 'Payment service', 'Support'][(i * (s + 1) + s) % 7]!))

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

type TextCmd = Extract<DrawCmd, { kind: 'text' }>
const texts = (cmds: DrawCmd[]): TextCmd[] => cmds.flatMap((c) => (c.kind === 'text' ? [c] : []))
/** The names under a plot that stand upright. */
const upright = (cmds: DrawCmd[]): TextCmd[] => texts(cmds).filter((c) => c.align === 'middle' && c.baseline === 'top')
const slanted = (cmds: DrawCmd[]): TextCmd[] => texts(cmds).filter((c) => c.rotate === -45)
/** The names left of a plot. */
const beside = (cmds: DrawCmd[]): TextCmd[] => texts(cmds).filter((c) => c.align === 'end' && c.rotate === undefined)
const leftOf = (c: TextCmd): number => c.at.x - measure(c.text, size) / 2
const rightOf = (c: TextCmd): number => c.at.x + measure(c.text, size) / 2

describe('names on an axis fit as pairs of neighbours', () => {
  it('two long names beside each other slant, although the others are short', () => {
    const cmds = renderChart(specOf(issue, 420), measure)
    expect(upright(cmds)).toEqual([])
    expect(slanted(cmds).map((c) => c.text)).toEqual(issue)
  })

  it.each([320, 420, 640, 800])('at %i px upright names leave a gap, and none is cut at the edge of the chart', (width) => {
    let stand = 0
    for (const names of sets) {
      const got = upright(renderChart(specOf(names, width), measure))
      stand += got.length
      got.forEach((c, i) => {
        expect(leftOf(c), c.text).toBeGreaterThanOrEqual(0)
        expect(rightOf(c), c.text).toBeLessThanOrEqual(width)
        if (i > 0) expect(leftOf(c) - rightOf(got[i - 1]!), `${got[i - 1]!.text} | ${c.text}`).toBeGreaterThanOrEqual(6 - 1e-9)
      })
    }
    expect(stand).toBeGreaterThan(0)
  })

  it.each([320, 420, 640])('at %i px `thin` leaves out as few names as possible', (width) => {
    for (const names of sets) {
      const spec = specOf(names, width, { xLabels: 'thin' })
      const { every, plot } = { every: layoutChart(spec, measure).xLabelEvery, plot: layoutChart(spec, measure).plot }
      const apart = (step: number): boolean =>
        names.every((name, i) => i % step !== 0 || i + step >= names.length || (measure(name, size) + measure(names[i + step]!, size)) / 2 + 6 <= (plot.w / names.length) * step)
      expect(apart(every)).toBe(true)
      for (let step = 1; step < every; step++) expect(apart(step), `${step} of ${names}`).toBe(false)
      expect(upright(renderChart(spec, measure)).map((c) => c.text)).toEqual(names.filter((_, i) => i % every === 0))
    }
  })

  describe('the exact limit, with 10 px per letter and places of 100 px', () => {
    const letters = (text: string): number => text.length * 10
    const fit = (widths: number[], more: { left?: number; right?: number; mode?: string } = {}): NameFit =>
      fitNames({ names: widths.map((w) => 'x'.repeat(w / 10)), at: [], left: more.left ?? 100, room: widths.length * 100, right: more.right ?? 100, height: 1000, fontSize: 10, mode: more.mode ?? 'auto' }, letters)

    it('a wide name stands beside narrow ones as long as each pair fits', () => {
      expect(fit([20, 160, 20, 160]).rotate).toBe(0)
      expect(fit([20, 170, 20, 170]).rotate).toBe(-45)
      // The sum of these is more than the row, and yet no two of them touch.
      expect(fit([170, 10, 170]).rotate).toBe(0)
    })

    it('the outer names may hang over the room beside the plot, and no further', () => {
      expect([fit([140, 20, 20], { left: 20 }).rotate, fit([150, 20, 20], { left: 20 }).rotate]).toEqual([0, -45])
      expect([fit([20, 20, 140], { right: 20 }).rotate, fit([20, 20, 150], { right: 20 }).rotate]).toEqual([0, -45])
    })

    it('one name alone stays upright', () => {
      expect(fit([400]).rotate).toBe(0)
    })

    it('`thin` looks at the names it draws, not at the ones between them', () => {
      expect(fit([20, 190, 20, 190, 20], { mode: 'thin' }).every).toBe(2)
      expect(fit([90, 90, 90, 90], { mode: 'thin' }).every).toBe(1)
      expect(fit([150, 150, 150, 150], { mode: 'thin' }).every).toBe(2)
    })
  })

  it.each([40, 41, 60, 79])('one long name among %i leaves out as few names as possible', (count) => {
    const names = Array.from({ length: count }, (_, i) => (i === 10 ? 'All the other customers together' : `R${i}`))
    const l = layoutChart(specOf(names, 800, { xLabels: 'thin' }), measure)
    const apart = (step: number): boolean =>
      names.every((name, i) => i % step !== 0 || i + step >= count || (measure(name, size) + measure(names[i + step]!, size)) / 2 + 6 <= (l.plot.w / count) * step)
    expect(l.xLabelEvery).toBe(Array.from({ length: count }, (_, i) => i + 1).find(apart))
    expect(l.xLabelEvery).toBeLessThan(5)
  })

  it('a row of 80 names and more is fitted by its widest name', () => {
    const names = Array.from({ length: 200 }, (_, i) => (i % 5 === 0 ? 'Warehouse' : 'A'))
    const l = layoutChart(specOf(names, 800, { xLabels: 'thin' }), measure)
    const step = (l.plot.w / 200) * l.xLabelEvery
    expect(step).toBeGreaterThanOrEqual(measure('Warehouse', size) + 6)
    expect(step - l.plot.w / 200).toBeLessThan(measure('Warehouse', size) + 6)
  })

  it('a long last name is seen in a long row, also when no sample holds it', () => {
    const row = Array.from({ length: 99 }, () => 'A')
    expect(layoutChart(specOf([...row, 'A'], 2000), measure).xLabelRotate).toBe(0)
    expect(layoutChart(specOf([...row, 'A rather long name'], 2000), measure).xLabelRotate).toBe(-45)
  })

  it('numbers are compared by their own places', () => {
    const at = [1_000_000, 1_250_000, 1_500_000, 1_750_000, 2_000_000]
    const spec: ChartSpec = { ...specOf([], 420), series: resolveMarks(at, [line<number>((v) => v)]), xValues: at, xTicks: 8, xFormat: (v) => `${v} EUR` }
    const got = upright(renderChart(spec, measure))
    expect(got.length).toBeGreaterThan(1)
    got.forEach((c, i) => i > 0 && expect(leftOf(c) - rightOf(got[i - 1]!)).toBeGreaterThan(0))
  })
})

describe('names beside a plot take 40 percent of the width at most', () => {
  it.each([320, 420, 800])('at %i px the bars keep about half of a horizontal chart', (width) => {
    const spec = specOf(customers, width, { horizontal: true })
    const { plot } = layoutChart(spec, measure)
    expect(plot.x).toBeLessThanOrEqual(width * 0.4 + 10 + 1e-9)
    expect(plot.w).toBeGreaterThan(width * 0.5)
    const got = beside(renderChart(spec, measure))
    expect(got.map((c) => customers.findIndex((name) => name.startsWith(c.text.replace(/\.\.\.$/, ''))))).toEqual([0, 1, 2])
    expect(got.map((c) => c.text.endsWith('...'))).toEqual([width < 800, width < 800, false])
    for (const c of got) expect(c.at.x - measure(c.text, size), c.text).toBeGreaterThanOrEqual(0)
  })

  it('the column of names that have room is as wide as the widest one', () => {
    const l = layoutChart(specOf(['Warehouse', 'Support'], 420, { horizontal: true }), measure)
    expect(l.plot.x).toBe(measure('Warehouse', size) + 10)
    expect(l.yTicks.map((t) => t.label)).toEqual(['Warehouse', 'Support'])
  })

  it('a title keeps its line, and numbers beside the plot are drawn whole', () => {
    const spec = specOf(customers, 320, { horizontal: true })
    expect(layoutChart({ ...spec, yTitle: 'Groups' }, measure).plot.x - layoutChart(spec, measure).plot.x).toBeCloseTo(size + 6, 9)
    const at = [1, 2, 3]
    const numbers: ChartSpec = { ...specOf([], 160), horizontal: true, series: resolveMarks(at, [bars<number>((v) => v)]), xValues: at, xFormat: (v) => `${v} hundred thousand` }
    const got = beside(renderChart(numbers, measure))
    expect(got.length).toBeGreaterThan(1)
    for (const c of got) expect(c.text).toMatch(/hundred thousand$/)
  })

  it.each([60, 80, 120, 400])('of %i rows the names that are drawn make the column', (count) => {
    const names = Array.from({ length: count }, (_, i) => (i % 2 === 0 ? `Q${i}` : `Total of the region ${i}`))
    const spec = specOf(names, 600, { height: 500, horizontal: true })
    const drawn = names.filter((_, i) => i % layoutChart(spec, measure).yLabelEvery === 0)
    expect(beside(renderChart(spec, measure)).map((c) => c.text)).toEqual(drawn)
    expect(layoutChart(spec, measure).plot.x).toBeCloseTo(Math.max(...drawn.map((name) => measure(name, size))) + 10, 9)
  })

  it('a long name in a long list is shortened too, and names that are left out are not measured', () => {
    let calls = 0
    const layoutOf = (names: string[]) =>
      computeLayout({ width: 420, height: 400, xDomain: { min: 0, max: 1 }, yDomain: { min: 0, max: 10 }, categories: names, fontSize: size, xTickCount: 0, yTickCount: 0, showXAxis: true, showYAxis: true, horizontal: true }, (text, s) => {
        calls++

        return measure(text, s)
      })
    const names = Array.from({ length: 400 }, (_, i) => `Row ${i}`)
    const at = layoutOf(names).yLabelEvery * 3
    names[at] = customers[0]!
    calls = 0
    expect(layoutOf(names).yTicks[at]!.label).toMatch(/^Cus.*\.\.\.$/)
    expect(calls).toBeLessThan(100)
  })

  it('the rows of a heatmap do the same', () => {
    const grid = heatGridFrom(['a', 'b', 'c'], customers, [1, 2, 3])
    expect(heatPlotFor(grid, 320, 220, size, measure).x).toBe(320 * 0.4 + 8)
    const rows = beside(renderHeatChart(grid, 320, 220, defaultTheme, HEAT_RAMP, 1, measure))
    expect(rows.map((c) => c.text.endsWith('...'))).toEqual([true, true, false])
    for (const c of rows) expect(c.at.x - measure(c.text, size), c.text).toBeGreaterThanOrEqual(0)
  })

  it('row names of a heatmap use the room that slanted column names make', () => {
    const cols = Array.from({ length: 9 }, (_, i) => `${customers[1]} ${i}`)
    const grid = heatGridFrom(cols, cols.map((_, i) => customers[i % 2]!), cols.map((_, i) => i))
    const plot = heatPlotFor(grid, 320, 600, size, measure)
    expect(plot.x).toBeGreaterThan(320 * 0.4 + 8)
    const [first] = beside(renderHeatChart(grid, 320, 600, defaultTheme, HEAT_RAMP, 1, measure))
    expect(measure(first!.text, size)).toBeGreaterThan(320 * 0.4)
    expect(first!.at.x - measure(first!.text, size)).toBeGreaterThanOrEqual(0)
  })
})

describe('slanted names take 40 percent of the height at most', () => {
  const lowest = (c: TextCmd): number => c.at.y + (measure(c.text, size) + size / 2) * Math.SQRT1_2
  const many = Array.from({ length: 8 }, (_, i) => customers[i % 3]!)
  const candles = many.map((_, i) => ({ open: i, high: i + 3, low: i - 1, close: i + 1 }))
  const drawings: [string, () => DrawCmd[]][] = [
    ['a chart', () => renderChart(specOf(many, 420, { height: 200 }), measure)],
    ['a heatmap', () => renderHeatChart(heatGridFrom(many.map((name, i) => `${name} ${i}`), many.map(() => 'Mon'), many.map((_, i) => i)), 420, 200, defaultTheme, HEAT_RAMP, 1, measure)],
    ['a candlestick chart', () => renderCandlestickChart(candles, 420, 200, many, defaultTheme, undefined, measure)],
    ['a boxplot', () => renderBoxplotChart(many.map((_, i) => fiveNumber([i, i + 1, i + 4, i + 9])), 420, 200, many, defaultTheme, {}, measure)],
  ]

  it.each(drawings)('in %s they end in an ellipsis, inside the chart', (_name, draw) => {
    const names = slanted(draw())
    expect(names).toHaveLength(8)
    expect(names.some((c) => c.text.includes('...'))).toBe(true)
    for (const c of names) {
      expect(lowest(c), c.text).toBeLessThanOrEqual(200)
      expect(lowest(c) - c.at.y, c.text).toBeLessThanOrEqual(200 * 0.4)
    }
  })

  it('the plot keeps half of the height', () => {
    expect(layoutChart(specOf(many, 420, { height: 200 }), measure).plot.h).toBeGreaterThanOrEqual(100)
  })

  it('numbers are never shortened', () => {
    const at = [1, 2, 3]
    const spec: ChartSpec = { ...specOf([], 420, { height: 100 }), series: resolveMarks(at, [line<number>((v) => v)]), xValues: at, xLabels: 'rotate', xFormat: (v) => `${v} hundred thousand` }
    const got = slanted(renderChart(spec, measure))
    expect(got.length).toBeGreaterThan(1)
    for (const c of got) expect(c.text).toMatch(/hundred thousand$/)
  })

  it('names that take less are drawn whole', () => {
    expect(slanted(renderChart(specOf(many, 420, { height: 600 }), measure)).map((c) => c.text)).toEqual(many)
  })

  it('`candlestickToSvg` draws what the component draws', () => {
    const svg = candlestickToSvg({ data: candles, open: (d) => d.open, high: (d) => d.high, low: (d) => d.low, close: (d) => d.close, x: (_, i) => many[i]!, width: 420, height: 200 })
    expect(svg).toBe(renderSvg(renderCandlestickChart(candles, 420, 200, many, defaultTheme, undefined, measure), 420, 200))
  })
})

describe('a cut never makes two different names equal', () => {
  const lines = Array.from({ length: 8 }, (_, i) => `Production line ${i + 1}`)
  const days = Array.from({ length: 14 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`)
  /** They differ in the middle, so neither their starts nor their ends tell them apart. */
  const inside = Array.from({ length: 6 }, (_, i) => `The warehouse of customer ${i} in the northern region`)
  const heat = (cols: string[], rows: string[], width: number, height: number): DrawCmd[] =>
    renderHeatChart(heatGridFrom(cols, rows, rows.map((_, i) => i)), width, height, defaultTheme, HEAT_RAMP, 1, measure)
  const gantt = (names: string[], width: number): DrawCmd[] =>
    renderGantt(layoutGantt(names.map((name, i) => ({ id: name, name, start: `2026-12-0${i + 1}`, end: '2026-12-20' })), { x: 0, y: 0, w: width, h: 240 }))
  const drawings: [string, string[], (names: string[]) => DrawCmd[]][] = [
    ['slanted', lines, (names) => slanted(renderChart(specOf(names, 320, { height: 160 }), measure))],
    ['slanted days', days, (names) => slanted(renderChart(specOf(names, 320, { height: 100 }), measure))],
    ['slanted, in a very low chart', ['Warehouse', 'Support', 'Payments', 'Logistics'], (names) => slanted(renderChart(specOf(names, 240, { height: 60 }), measure))],
    ['beside the bars', lines, (names) => beside(renderChart(specOf(names, 160, { horizontal: true }), measure))],
    ['columns of a heatmap', lines, (names) => slanted(heat(names, names.map(() => 'Mon'), 320, 160))],
    ['rows of a heatmap', lines, (names) => beside(heat(names.map(() => 'Mon'), names, 160, 200))],
    ['tasks of a Gantt chart', lines, (names) => texts(gantt(names, 220)).filter((c) => c.at.x === 4)],
  ]

  it.each(drawings)('%s', (_name, names, draw) => {
    for (const all of [names, inside]) {
      const got = texts(draw(all)).map((c) => c.text)
      expect(got).toHaveLength(all.length)
      expect(new Set(got).size, got.join()).toBe(all.length)
      expect(got.some((text) => text.includes('...')), got.join()).toBe(true)
    }
  })

  it('names that differ at their ends keep start and end, and the plot keeps its room', () => {
    expect(slanted(renderChart(specOf(days, 320, { height: 100 }), measure)).slice(0, 2).map((c) => c.text)).toEqual(['2026-...01', '2026-...02'])
    expect(layoutChart(specOf(lines, 160, { horizontal: true }), measure).plot.x).toBeCloseTo(160 * 0.4 + 10, 9)
    // Where the starts are enough, the names are cut at their ends.
    expect(beside(renderChart(specOf(customers, 320, { horizontal: true }), measure)).some((c) => /\.\.\.\S/.test(c.text))).toBe(false)
  })

  it('names that differ in the middle show the word that differs, and the plot keeps its room', () => {
    const links = Array.from({ length: 6 }, (_, i) => `https://shop.example.com/en/products/garden/${100 + i}/reviews-and-questions-of-customers`)
    const flat = specOf(links, 320, { horizontal: true })
    expect(layoutChart(flat, measure).plot.x).toBeCloseTo(320 * 0.4 + 10, 9)
    for (const [i, c] of beside(renderChart(flat, measure)).entries()) expect(c.text).toMatch(new RegExp(`^https:.*\\.\\.\\.10${i}/.*\\.\\.\\.$`))
    const upright = layoutChart(specOf(links, 320, { height: 240 }), measure)
    expect(upright.xLabelRotate).toBe(-45)
    expect(upright.plot.h).toBeGreaterThan(240 * 0.4)
  })

  it('names that differ in two places take up to 60 percent, and look the same where that is not enough', () => {
    const groups = (between: string, after = ''): string[] => ['north', 'south'].flatMap((side) => [1, 2, 3].map((i) => `Customers of the ${side} ${between} ${i}, all of the articles${after}`))
    const near = specOf(groups('region, shop'), 420, { horizontal: true })
    expect(new Set(beside(renderChart(near, measure)).map((c) => c.text)).size).toBe(6)
    expect(layoutChart(near, measure).plot.x).toBeCloseTo(420 * 0.6 + 10, 9)
    const far = specOf(groups('region and of all the shops that belong to it, shop', ' that they bought there in the last two years'), 420, { horizontal: true })
    expect(new Set(beside(renderChart(far, measure)).map((c) => c.text)).size).toBeLessThan(6)
    expect(layoutChart(far, measure).plot.x).toBeCloseTo(420 * 0.4 + 10, 9)
  })

  it('5,000 long names are compared in one pass', () => {
    let reads = 0
    const tasks = Array.from({ length: 5000 }, (_, i) => ({ id: String(i), name: `Installation of the machine in production hall number ${i}`, start: '2026-12-01', end: '2026-12-20' }))
    const { rows } = layoutGantt(tasks, { x: 0, y: 0, w: 800, h: 5000 * 24 }, undefined, (text, fontSize) => { reads++; return measure(text, fontSize) })
    expect(new Set(rows.map((r) => r.shortLabel)).size).toBe(5000)
    expect(reads).toBeLessThan(5000 * 25)
  })

  it('names that are equal from the start take no room for it', () => {
    const l = layoutChart(specOf([customers[0]!, customers[0]!, customers[1]!], 320, { horizontal: true }), measure)
    expect(l.plot.x).toBeCloseTo(320 * 0.4 + 10, 9)
  })
})

it('slanted names of a long list are drawn inside the chart, also a long one that no sample held', () => {
  const names = Array.from({ length: 120 }, (_, i) => (i % 3 === 0 ? `Q${i % 4}` : `Region ${i}`))
  const cmds = slanted(renderChart(specOf(names, 420, { height: 300 }), measure))
  expect(cmds.some((c) => c.text.startsWith('Region'))).toBe(true)
  for (const c of cmds) expect(c.at.y + (measure(c.text, size) + size / 2) * Math.SQRT1_2, c.text).toBeLessThanOrEqual(300)
})

it('a shortened name takes its room, and is not cut through an emoji', () => {
  // Widths as uneven as those of a real font.
  const uneven = (text: string): number => [...text].reduce((w, c) => w + ('il.,\' '.includes(c) ? 3 : 'mwMW🚀'.includes(c) ? 10 : 6), 0)
  for (const name of [...customers, 'Team 🚀🚀🚀 rockets and others 🚀🚀🚀🚀', 'illimitable illicit illnesses, mmm wwww MMM', 'mmm wwww MMM illimitable illicit illnesses']) {
    // At its end, and before each of its characters as if another name differed there.
    for (let shared = 0; shared < name.length; shared++) {
      for (let room = 12; room < uneven(name); room += shared === 0 ? 1 : 7) {
        const got = shortName(name, room, shared, 11, uneven)
        const [start, part] = got.split('...') as [string, string]
        expect(uneven(got), `${got} in ${room}`).toBeLessThanOrEqual(room)
        expect(got.isWellFormed(), got).toBe(true)
        expect(name.startsWith(start), got).toBe(true)
        if (part === '') continue
        const from = name.lastIndexOf(part, shared)
        expect(from, `${got} shows what differs at ${shared}`).toBeGreaterThanOrEqual(start.length)
        expect(from + part.length).toBeGreaterThan(shared)
      }
      // The next character is 10 px at most, an emoji is dropped whole, and a second ellipsis takes 9.
      if (uneven(name) > 100) expect(uneven(shortName(name, 100, shared, 11, uneven))).toBeGreaterThanOrEqual(shared === 0 ? 90 : 75)
    }
  }
})

describe('a name is cut between two characters', () => {
  const texts: [string, string][] = [
    ['accents as letters of their own', 'Prodejna ne\u0301vyra\u0301be\u0301ni\u0301 zboz\u030ci\u0301'],
    ['Vietnamese', 'Cửa hàng ở miền Bắc'.normalize('NFD')],
    ['Hindi', 'उत्तरी क्षेत्र की बिक्री और सेवाएँ'],
    ['Bengali', 'উত্তর অঞ্চলের বিক্রয় এবং পরিষেবা'],
    ['Tamil', 'வடக்கு பகுதி விற்பனை மற்றும் சேவைகள்'],
    ['Telugu', 'ఉత్తర ప్రాంత అమ్మకాలు మరియు సేవలు'],
    ['Sinhala', 'උතුරු කලාපයේ අලෙවිය සහ සේවා'],
    ['Thai', 'ยอดขายของภาคเหนือและบริการทั้งหมดที่ร้าน'],
    ['Lao', 'ຍອດຂາຍຂອງພາກເໜືອ ແລະ ການບໍລິການທັງໝົດ'],
    ['Burmese', 'မြောက်ပိုင်းဒေသ အရောင်းနှင့် ဝန်ဆောင်မှု'],
    ['Khmer', 'ការលក់នៅតំបន់ភាគខាងជើង និងសេវាកម្ម'],
    ['Arabic with vowels', 'مَبِيعَاتُ المِنطَقَةِ الشَّمَالِيَّةِ'],
    ['Hebrew with vowels', 'מְכִירוֹת בָּאֵזוֹר הַצְּפוֹנִי'],
    ['Korean in its parts', '북부 지역 매출과 서비스'.normalize('NFD')],
    ['Japanese in its parts', 'ダイガク ガッコウ パン屋'.normalize('NFD')],
    ['flags', 'Shops 🇨🇿🇨🇦🇩🇪🇨🇭 and 🇵🇱'],
    ['the flags of England and Wales', 'Fans 🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}🏴\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}!'],
    ['families', 'Visitors 👨‍👩‍👧‍👦👨‍👩‍👧 all'],
    ['colors of skin', 'Votes 👍🏽👍🏿👍🏽'],
    ['emoji with a joiner and a selector', 'Love ❤️‍🔥 and 1️⃣2️⃣'],
  ]
  const characters = new Intl.Segmenter('en', { granularity: 'grapheme' })

  it.each(texts)('%s', (_name, text) => {
    const ends = new Set([0, text.length, ...[...characters.segment(text)].map((c) => c.index)])
    let given = 0
    for (let count = 0; count <= text.length; count++) {
      const end = startOf(text, count).length
      expect(ends.has(end), JSON.stringify(startOf(text, count))).toBe(true)
      expect(end).toBeLessThanOrEqual(count)
      // It goes on: a cut gives up two characters at most.
      given = Math.max(given, [...ends].filter((e) => e > end && e <= count).length)
    }
    expect(given).toBeLessThanOrEqual(1)
  })

  it('also where another name differs in the accent alone', () => {
    const [one, other] = ['e\u0301', 'e\u0300'].map((e) => `Installation in the production hall n${e}`)
    const { names } = fitLine([one!, other!], 1, 90, size, measure)
    expect(new Set(names).size).toBe(2)
    expect(names.map((n) => n.slice(-3))).toEqual(['ne\u0301', 'ne\u0300'])
  })
})
