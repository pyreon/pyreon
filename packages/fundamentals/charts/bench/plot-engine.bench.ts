/**
 * `@pyreon/charts` engine: spec → SVG string against ECharts' server-side renderer, plus engine-only throughput rows.
 *
 * Run: `bun run bench:engine` (from packages/fundamentals/charts). Harness and measurement contract:
 * `scripts/bench/rivals-harness.ts` (one fresh process per op × arm × round, arm order rotated per round and per op,
 * cluster-bootstrap CI95 over processes, correctness gate before any timing, a printed sink, no forced GC,
 * NODE_ENV=production in every child). The engine is imported from SOURCE, so the file always runs from a production
 * bundle (`scripts/bench/folded.ts`), which folds the dev gates as an app's bundler does; a direct
 * `bun bench/plot-engine.bench.ts` re-launches itself through it. Figures are µs per chart (`divide: 1000` turns the
 * harness's ns into µs).
 *
 * COMPARISON ROWS (bars 1k, bars 10k, line 10k, line 100k): the engine's `renderSvg(renderChart(spec))` against
 * `echarts.init(null, null, { ssr: true, renderer: 'svg' })` → `setOption` → `renderToSVGString()` → `dispose()`, the
 * one surface the two share (no DOM). Same data, same 960×400 size, animation off, axes and grid on both sides.
 * Arms:
 *  - Pyreon engine.
 *  - ECharts, axes matched: the value axis is given the engine's ticks (`min`, `max`, `interval`), the category axis
 *    the engine's labelled categories (`axisLabel.customValues`, `axisTick.customValues`) and label rotation, and the grid the engine's plot rectangle, so both
 *    SVGs carry the same tick labels and the same marks. ECharts then skips its own nice-tick search, which the engine
 *    still does inside the timed call (a bias toward ECharts, accepted).
 *  - ECharts, large-data mode: the same, plus ECharts' documented large-data options for the series type: `large: true`
 *    on bars (one compound path for every bar, the same bars), `sampling: 'lttb'` on lines (a down-sampled polyline).
 *  LINES ARE NOT VERTEX-EQUAL. The engine M4-decimates a dense line by default (two columns per CSS pixel,
 *  `ChartSpec.m4Density`): for 10,000 points it drew about 6,000 vertices in the gate run, while ECharts without
 *  `sampling` draws nearly every point (about 9,980) and with `lttb` fewer. The axes-matched line arm therefore does
 *  more drawing work than the engine (a bias against ECharts); the large-data arm is ECharts' own documented reduction.
 *  The gate prints the counts.
 *  - ECharts, default axes (non-ranking diagnostic): the option as a user first writes it. Its own nice ticks and label
 *    spacing differ from the engine's, so it fails the tick-label part of the gate by design and is shown, not ranked.
 *
 * EQUIVALENCE GATE (before timing, on the exact specs and options the timed calls use). Each SVG is parsed for:
 *  - data marks, found by the series colour (#4f7df3, set on both sides): bars = number of rectangles (`<path>`
 *    subpaths or `<rect>` elements in that fill), lines = number of polyline vertices in that stroke;
 *  - the set of `<text>` contents (every tick label on both axes).
 * The axes-matched and large-data ECharts arms must equal the engine on the tick-label set, and every arm must draw
 * exactly one rectangle per bar; a line must have at least 2 vertices (counts printed, not compared: see above). Engine-only rows gate on the draw-command count the
 * shape implies.
 *
 * NOT LIKE-FOR-LIKE, even with the gate: ECharts' SVG carries more chrome per element (class names, a `<style>` block,
 * pointer-events attributes), and ECharts builds a scene graph it can re-render while the engine emits a flat command
 * list once. The number is "spec → SVG string" and nothing finer. Real-browser canvas figures live in
 * `examples/benchmark` (`bun run bench:charts`).
 */
import { ensureFolded } from '../../../../scripts/bench/ensure-folded'
import * as echarts from 'echarts'
import { runRivalBench, type Arm, type OpSpec } from '../../../../scripts/bench/rivals-harness'
import { lttb } from '../src/engine/decimate'
import { layoutChart, renderChart, defaultTheme } from '../src/engine/render'
import type { ChartSpec, Series } from '../src/engine/render'
import { layoutSankey, renderSankey } from '../src/engine/sankey'
import { measureApprox, renderSvg } from '../src/engine/svg'
import { layoutTreemap, renderTreemap } from '../src/engine/treemap'

ensureFolded(process.argv[1] as string)

type Id = 'pyreon' | 'echarts' | 'echarts-large' | 'echarts-default'

const ARMS: readonly Arm<Id>[] = [
  { id: 'pyreon', label: 'Pyreon engine' },
  { id: 'echarts', label: 'ECharts SSR, axes matched', pkg: 'echarts' },
  { id: 'echarts-large', label: 'ECharts SSR, large-data mode', pkg: 'echarts' },
  { id: 'echarts-default', label: 'ECharts SSR, default axes', pkg: 'echarts', ranking: false },
]
const ECHARTS_ARMS = ['echarts', 'echarts-large', 'echarts-default'] as const

const COLOR = '#4f7df3'
const W = 960
const H = 400
/** Distinct data sets per process, rotated per call, so no call re-renders the previous call's data. */
const POOL = 4

let sink = 0
const measure = measureApprox()

function series(kind: Series['kind'], n: number, seed: number): Series {
  const values: number[] = []
  let x = seed

  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) % 2147483648
    values.push(50 + (x % 100) + Math.sin(i / 20) * 20)
  }

  return {
    kind,
    values,
    color: COLOR,
    width: 2.0,
    radius: 3.0,
    label: `s${seed}`,
    showValues: false,
  }
}

function spec(kind: Series['kind'], n: number, count: number, seed = 1): ChartSpec {
  const cats: string[] = []

  for (let i = 0; i < n; i++) cats.push(String(i))
  const s: Series[] = []

  for (let k = 0; k < count; k++) s.push(series(kind, n, seed + k))

  return {
    width: W,
    height: H,
    series: s,
    categories: cats,
    theme: defaultTheme,
    showXAxis: true,
    showYAxis: true,
    showGrid: true,
  }
}

function rotate<T>(items: readonly T[]): () => T {
  let i = 0

  return () => items[i++ % items.length] as T
}

// ─── ECharts options ─────────────────────────────────────────────────────────

type Kind = 'bars' | 'line'

/** The ECharts option for one spec. `matched` copies the engine's axes; `large` adds the documented large-data option. */
function echartsOption(
  sp: ChartSpec,
  kind: Kind,
  arm: (typeof ECHARTS_ARMS)[number],
): Record<string, unknown> {
  const data = sp.series[0]!.values
  const s: Record<string, unknown> = {
    type: kind === 'bars' ? 'bar' : 'line',
    data,
    itemStyle: { color: COLOR },
    lineStyle: { color: COLOR, width: 2 },
  }

  if (arm === 'echarts-large') {
    if (kind === 'bars') s.large = true
    else s.sampling = 'lttb'
  }
  if (arm === 'echarts-default') {
    return {
      animation: false,
      xAxis: { type: 'category', data: sp.categories },
      yAxis: { type: 'value' },
      series: [s],
    }
  }
  const lay = layoutChart(sp, measure)
  const ys = lay.yTicks.map((t) => t.value)
  const step = ys.length > 1 ? (ys[1] as number) - (ys[0] as number) : 1
  const labelled = lay.xTicks.filter((_, j) => j % lay.xLabelEvery === 0).map((t) => t.value)

  return {
    animation: false,
    grid: {
      left: lay.plot.x,
      top: lay.plot.y,
      width: lay.plot.w,
      height: lay.plot.h,
      containLabel: false,
    },
    xAxis: {
      type: 'category',
      data: sp.categories,
      // The engine's labelled categories, given explicitly: with `interval` alone ECharts' min-label overlap rule hid
      // the second label of a rotated axis, so the two SVGs carried different label sets.
      axisLabel: { customValues: labelled, rotate: -lay.xLabelRotate },
      axisTick: { customValues: labelled },
    },
    yAxis: { type: 'value', min: ys[0], max: ys[ys.length - 1], interval: step },
    series: [s],
  }
}

function echartsSvg(option: Record<string, unknown>): string {
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: W, height: H })

  chart.setOption(option)
  const out = chart.renderToSVGString()

  chart.dispose()

  return out
}

// ─── SVG census (gate) ───────────────────────────────────────────────────────

interface Census {
  /** Bars: rectangles in the series fill. Lines: vertices of the polyline(s) in the series stroke. */
  marks: number
  /** Sorted, de-duplicated `<text>` contents. */
  labels: string[]
}

function census(svg: string, kind: Kind): Census {
  let marks = 0

  for (const m of svg.matchAll(/<(path|rect|polyline)\b([^>]*)>/g)) {
    const tag = m[1] as string
    const attrs = m[2] as string

    if (kind === 'bars' && new RegExp(`fill="${COLOR}"`, 'i').test(attrs)) {
      if (tag === 'rect') marks++
      else if (tag === 'path') {
        marks += (/\bd="([^"]*)"/.exec(attrs)?.[1] ?? '').split(/[Mm]/).length - 1
      }
    }
    if (kind === 'line' && new RegExp(`stroke="${COLOR}"`, 'i').test(attrs)) {
      if (tag === 'polyline') {
        marks += (/\bpoints="([^"]*)"/.exec(attrs)?.[1] ?? '')
          .trim()
          .split(/\s+/)
          .filter(Boolean).length
      } else if (tag === 'path') {
        marks += ((/\bd="([^"]*)"/.exec(attrs)?.[1] ?? '').match(/[ML]/g) ?? []).length
      }
    }
  }
  const labels = [
    ...new Set(
      [...svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)]
        .map((m) => (m[1] as string).trim())
        .filter(Boolean),
    ),
  ].sort()

  return { marks, labels }
}

// ─── ops ─────────────────────────────────────────────────────────────────────

/** µs per chart: every call is one whole chart, `divide: 1000` turns the harness's ns into µs. */
const US = { divide: 1000, warmup: 3, runs: 7 } as const

const COMPARE: readonly (readonly [Kind, number, number])[] = [
  ['bars', 1_000, 40],
  ['bars', 10_000, 8],
  ['line', 10_000, 10],
  ['line', 100_000, 3],
]

function compareOp(kind: Kind, n: number, iters: number): OpSpec<Id> {
  return {
    ...US,
    iters,
    note:
      kind === 'line'
        ? 'the engine M4-decimates the line; ECharts axes-matched draws every point, large-data mode samples with lttb (vertex counts in the gate output)'
        : 'large-data mode on bars is `large: true`: one compound path, the same bars',
    make: (arm) => {
      const specs = Array.from({ length: POOL }, (_, k) => spec(kind, n, 1, 1 + k))

      if (arm === 'pyreon') {
        const next = rotate(specs)

        return () => {
          sink += renderSvg(renderChart(next(), measure), W, H).length
        }
      }
      // The option objects are built outside the timed call (an app holds its option); each call is a fresh instance.
      const next = rotate(specs.map((sp) => echartsOption(sp, kind, arm)))

      return () => {
        sink += echartsSvg(next()).length
      }
    },
  }
}

const SKIP_ECHARTS = {
  echarts: 'engine-internal step, no ECharts equivalent',
  'echarts-large': 'engine-internal step, no ECharts equivalent',
  'echarts-default': 'engine-internal step, no ECharts equivalent',
} as const

/** Engine-only rows: the draw-command list, no rival. `expectMin` is the gate's floor on the command count. */
interface EngineRow {
  iters: number
  expectMin: number
  build: (seed: number) => () => number
}

const ENGINE: Record<string, EngineRow> = {
  'engine only: bars ×1 n=1000 → draw list': {
    iters: 60,
    expectMin: 1_000,
    build: (k) => {
      const sp = spec('bars', 1_000, 1, k)
      return () => renderChart(sp, measure).length
    },
  },
  'engine only: bars ×1 n=10000 → draw list': {
    iters: 10,
    expectMin: 10_000,
    build: (k) => {
      const sp = spec('bars', 10_000, 1, k)
      return () => renderChart(sp, measure).length
    },
  },
  'engine only: line ×1 n=10000 → draw list': {
    iters: 20,
    expectMin: 1,
    build: (k) => {
      const sp = spec('line', 10_000, 1, k)
      return () => renderChart(sp, measure).length
    },
  },
  'engine only: line ×1 n=100000 → draw list': {
    iters: 4,
    expectMin: 1,
    build: (k) => {
      const sp = spec('line', 100_000, 1, k)
      return () => renderChart(sp, measure).length
    },
  },
  'engine only: area ×3 n=10000 → draw list': {
    iters: 10,
    expectMin: 3,
    build: (k) => {
      const sp = spec('area', 10_000, 3, k)
      return () => renderChart(sp, measure).length
    },
  },
  'engine only: points ×1 n=10000 → draw list': {
    iters: 10,
    expectMin: 1,
    build: (k) => {
      const sp = spec('points', 10_000, 1, k)
      return () => renderChart(sp, measure).length
    },
  },
  'engine only: lttb 100k → 1k + line render': {
    iters: 4,
    expectMin: 1,
    build: (k) => {
      const sp = spec('line', 100_000, 1, k)

      return () => {
        const dec = sp.series.map((s) => ({
          ...s,
          values: lttb(
            s.values.map((y, x) => ({ x, y })),
            1_000,
          ).map((p) => p.y),
        }))

        return renderChart(
          { ...sp, series: dec, categories: sp.categories.slice(0, 1_000) },
          measure,
        ).length
      }
    },
  },
  'engine only: layoutChart, bars n=10000': {
    iters: 20,
    expectMin: 1,
    build: (k) => {
      const sp = spec('bars', 10_000, 1, k)
      return () => (layoutChart(sp, measure).plot.w > 0 ? 1 : 0)
    },
  },
  'engine only: treemap 1k leaves': {
    iters: 60,
    expectMin: 1_000,
    build: (k) => {
      const nodes = Array.from({ length: 20 }, (_g, g) => ({
        name: `g${g}`,
        children: Array.from({ length: 50 }, (_i, i) => ({
          name: `n${g}-${i}`,
          value: 1 + ((g * 50 + i + k) % 37),
        })),
      }))

      return () =>
        renderTreemap(layoutTreemap(nodes, { x: 0, y: 0, w: W, h: H }), undefined, measure).length
    },
  },
  'engine only: sankey 60 nodes / 200 links': {
    iters: 60,
    expectMin: 200,
    build: (k) => {
      const nodes = Array.from({ length: 60 }, (_, i) => ({ name: `n${i}` }))
      const links = Array.from({ length: 200 }, (_, i) => ({
        source: `n${i % 30}`,
        target: `n${30 + ((i * 7) % 30)}`,
        value: 1 + ((i + k) % 9),
      }))

      return () => renderSankey(layoutSankey(nodes, links, { x: 80, y: 8, w: 800, h: 384 })).length
    },
  },
}

function engineOp(row: EngineRow): OpSpec<Id> {
  return {
    ...US,
    iters: row.iters,
    skip: SKIP_ECHARTS,
    make: () => {
      const next = rotate(Array.from({ length: POOL }, (_, k) => row.build(1 + k)))

      return () => {
        sink += next()()
      }
    },
  }
}

// ─── gate ────────────────────────────────────────────────────────────────────

function gate(): void {
  const fail = (msg: string): never => {
    throw new Error(`[Pyreon] bench correctness: ${msg}`)
  }

  for (const [kind, n] of COMPARE) {
    for (let k = 0; k < POOL; k++) {
      const sp = spec(kind, n, 1, 1 + k)
      const ref = census(renderSvg(renderChart(sp, measure), W, H), kind)
      const row = `${kind} n=${n} (data set ${k + 1})`

      if (kind === 'bars' && ref.marks !== n) {
        fail(`${row}: the engine drew ${ref.marks} bars, expected ${n}`)
      }
      if (kind === 'line' && ref.marks < 2) fail(`${row}: the engine drew an empty line`)
      for (const arm of ECHARTS_ARMS) {
        const got = census(echartsSvg(echartsOption(sp, kind, arm)), kind)

        if (kind === 'bars' && got.marks !== n) {
          fail(`${row}: ${arm} drew ${got.marks} bars, expected ${n}`)
        }
        if (kind === 'line' && got.marks < 2) fail(`${row}: ${arm} drew an empty line`)
        if (arm === 'echarts-default') {
          if (k === 0) {
            console.log(
              `  gate ${row}: ${arm} (non-ranking) ${got.marks} marks, ${got.labels.length} labels vs the engine's ${ref.marks} / ${ref.labels.length}; its labels are not compared`,
            )
          }
          continue
        }
        if (got.labels.join('|') !== ref.labels.join('|')) {
          fail(
            `${row}: ${arm} tick labels [${got.labels.join(', ')}] differ from the engine's [${ref.labels.join(', ')}]`,
          )
        }
        // Bars: every arm must draw every bar (checked above). Lines: the engine M4-decimates and ECharts does not
        // (or LTTB-samples), so vertex counts differ by design; they are printed below, not compared.
        if (k === 0) {
          console.log(
            `  gate ${row}: ${arm} ${got.marks} marks, ${got.labels.length} labels — engine ${ref.marks} / ${ref.labels.length}`,
          )
        }
      }
    }
  }
  for (const [name, row] of Object.entries(ENGINE)) {
    const got = row.build(1)()

    if (got < row.expectMin) {
      fail(
        `${name}: ${got} draw commands, expected at least ${row.expectMin} (an empty measurement)`,
      )
    }
  }
}

const ops: Record<string, OpSpec<Id>> = {}

for (const [kind, n, iters] of COMPARE) {
  ops[`${kind} n=${n} → SVG string`] = compareOp(kind, n, iters)
}
for (const [name, row] of Object.entries(ENGINE)) ops[name] = engineOp(row)

await runRivalBench<Id>({
  title: '@pyreon/charts engine vs ECharts SSR (spec → SVG string) + engine-only rows',
  pyreon: 'pyreon',
  arms: ARMS,
  sink: () => sink,
  gate,
  unit: 'µs per chart',
  footnotes: [
    'Comparison rows pass the equivalence gate above: same bar count and the same tick-label set for the axes-matched and large-data ECharts arms (line vertex counts are NOT equal: the engine M4-decimates, ECharts draws every point or samples with lttb). ECharts default axes is a non-ranking diagnostic with its own ticks.',
    "The axes-matched ECharts arms receive the engine's ticks precomputed, so ECharts skips the nice-tick search the engine performs inside its timed call.",
    "Engine-only rows have no rival: they time the engine's internal steps.",
  ],
  ops,
})
// ECharts keeps a scheduler alive after dispose; the orchestrator is done.
process.exit(0)
