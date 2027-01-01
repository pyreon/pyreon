// The heatmap's whole frame — category resolution, the plot rect sized from
// the row labels, the cells and both label rails — as pure geometry, so the
// web host and the native canvas paint the SAME command list.

import { buildHeatGrid, hitHeatCell, renderHeat } from './heat'
import type { HeatGrid } from './heat'
import { NAMES_SHARE, bandTicks, fitLine, fitNames, fitRows, labelsBelow } from './layout'
import type { NameFit } from './layout'
import type { ChartTheme } from './render'
import type { Domain, Double, DrawCmd, MeasureText, Rect } from './types'
import { isFiniteNumber } from './scale'

/**
 * A grid from parallel per-datum arrays: the x category, the y category and
 * the value. Categories keep FIRST-SEEN order — the order the data means:
 * weekday names, funnel stages and cohort labels all carry an order that
 * alphabetical sorting would destroy. A NaN value counts as 0.
 */
export function heatGridFrom(xs: string[], ys: string[], values: Double[]): HeatGrid {
  const cols: string[] = []
  const rows: string[] = []
  const colOf: Double[] = []
  const rowOf: Double[] = []
  const vals: Double[] = []
  const n = xs.length
  for (let i = 0; i < n; i++) {
    const x = xs[i]!
    let ci = -1.0
    let cf = 0.0
    for (let j = 0; j < cols.length; j++) {
      if (cols[j] === x) ci = cf
      cf += 1.0
    }
    if (ci < 0.0) {
      ci = cf
      cols.push(x)
    }
    colOf.push(ci)
    const y = i < ys.length ? ys[i]! : ''
    let ri = -1.0
    let rf = 0.0
    for (let j = 0; j < rows.length; j++) {
      if (rows[j] === y) ri = rf
      rf += 1.0
    }
    if (ri < 0.0) {
      ri = rf
      rows.push(y)
    }
    rowOf.push(ri)
    const v = i < values.length ? values[i]! : 0.0
    vals.push(isFiniteNumber(v) ? v : 0.0)
  }

  return buildHeatGrid(cols, rows, colOf, rowOf, vals)
}

/** The plot rect of a heatmap and the names around it. */
export interface HeatFrame {
  plot: Rect
  /** The names of the rows as they are drawn, and every how many of them is drawn. */
  rowNames: string[]
  everyRow: number
  colNames: NameFit
}

/**
 * The frame for a given size: gutters sized from the actual labels (rows on
 * the left, columns along the bottom). Names that have too little room do what
 * they do on the axes of `<Chart>`: row names end in an ellipsis, column names
 * slant, and some are left out.
 */
export function heatFrameFor(grid: HeatGrid, w: Double, h: Double, fontSize: Double, measure: MeasureText): HeatFrame {
  const count = grid.rows.length
  const every = fitRows(count, Math.max(1.0, h - fontSize - 12.0), fontSize)
  const rows = fitLine(grid.rows, every, w * NAMES_SHARE, fontSize, measure)
  const before = rows.room + 8.0
  const colNames = fitNames({ names: grid.cols, at: [], left: before, room: Math.max(0.0, w - before - 4.0), right: 4.0, height: h, fontSize, mode: 'auto' }, measure)
  const left = colNames.left
  const bottom = fontSize + 8.0 + colNames.slantH
  const plot: Rect = { x: left, y: 4.0, w: Math.max(0.0, w - left - 4.0), h: Math.max(0.0, h - 4.0 - bottom) }
  // Slanted names under the plot move it to the right: the names of the rows use that room too.
  const wider = fitLine(grid.rows, every, left - 8.0, fontSize, measure)

  return {
    plot,
    rowNames: wider.room > left - 8.0 ? rows.names : wider.names,
    // They also take height, so more rows may be left out: of the ones that are fitted, every second or third is drawn.
    everyRow: every * fitRows(count, plot.h * Number(every), fontSize),
    colNames,
  }
}

/** The plot rect of `heatFrameFor`. Shared by the draw and the hit test, so a hit can never disagree with the paint. */
export function heatPlotFor(grid: HeatGrid, w: Double, h: Double, fontSize: Double, measure: MeasureText): Rect {
  return heatFrameFor(grid, w, h, fontSize, measure).plot
}

/** A visualMap's hold on the cells: its value domain and its selection. */
export interface HeatSelection {
  domain?: Domain | undefined
  inRange?: Domain | undefined
  outBands?: Double[] | undefined
  outColor?: string | undefined
}

/** The cells, then the row labels down the left and the column labels along the bottom. */
export function renderHeatChart(
  grid: HeatGrid,
  w: Double,
  h: Double,
  theme: ChartTheme,
  stops: readonly string[],
  gap: Double,
  measure: MeasureText,
  progress?: Double,
  selection?: HeatSelection,
): DrawCmd[] {
  const frame = heatFrameFor(grid, w, h, theme.fontSize, measure)
  const plot = frame.plot
  const colNames = frame.colNames
  // A fresh array: on Kotlin an array RETURNED by a function is an immutable
  // List, so the labels below could not be pushed onto the cells' own list.
  const cmds: DrawCmd[] = []
  const cells = renderHeat({ grid, plot, stops, gap, progress: progress ?? 1.0, inRange: selection?.inRange, outBands: selection?.outBands, outColor: selection?.outColor, domain: selection?.domain })
  for (const c of cells) cmds.push(c)
  let nrF = 0.0
  for (let i = 0; i < grid.rows.length; i++) nrF += 1.0
  const rowStep = plot.h / Math.max(1.0, nrF)
  for (let i = 0; i < grid.rows.length; i++) {
    if (i % frame.everyRow !== 0) continue
    cmds.push({ kind: 'text', text: frame.rowNames[i]!, at: { x: plot.x - 4.0, y: plot.y + rowStep * (Number(i) + 0.5) }, fill: theme.label, size: theme.fontSize, align: 'end', baseline: 'middle' })
  }
  const ticks = bandTicks(colNames.names, plot)
  for (const c of labelsBelow(ticks, colNames.every, colNames.rotate, plot.y + plot.h + 4.0, theme)) cmds.push(c)

  return cmds
}

/** The index into `grid.cells` under (px, py) for the same frame the chart painted, or -1. */
export function hitHeatChart(
  grid: HeatGrid,
  w: Double,
  h: Double,
  fontSize: Double,
  gap: Double,
  measure: MeasureText,
  px: Double,
  py: Double,
): number {
  return hitHeatCell(grid, heatPlotFor(grid, w, h, fontSize, measure), gap, px, py)
}
