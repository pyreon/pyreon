// Marks → draw commands. The whole chart, as plain data.

import { computeLayout, valueTickTarget, layoutBars, layoutBarsH, layoutSeriesPoints, layoutSeriesPointsAt, layoutSeriesPointsH } from './layout'
import { m4CategoryPoints, m4Pixels } from './decimate-values'
import { DEFAULT_PALETTE } from './palette'
import { layoutGroupedBars, layoutGroupedBarsH, layoutStackLevels, layoutStackLevelsH, layoutWaterfall, normalizeStack, stackLevels, stackLevelsExtent, waterfallExtent } from './stack'
import type { StackLevels, StackSegment, WaterfallStep } from './stack'
import type { Formatter } from './format'
import type { LayoutConfig, PlotLayout } from './layout'
import { extent, isFiniteNumber, niceDomain, xPx, yPx } from './scale'
import { bandFrame, barBand, numericXDomain, shiftRect } from './bar-band'
import { percent, plain } from './format'
import { countToDouble } from './brush'
import { polygonCmd, rectCmd } from './corners'
import { seriesGradient } from './gradient'
import type { SeriesGradient } from './gradient'
import { withAlpha } from './radar'
import { pictorialCommands } from './pictorial'
import type { PictorialBar } from './pictorial'
import type { ChartPattern, DrawCmd, Domain, MeasureText, Pt, Rect, Tick, Double } from './types'

/**
 * A non-linear scale as a VIEW (see `scale-view.ts`): `apply` returns the spec
 * with values (and the x values, annotations, error bounds) in the view and the
 * domain pinned to it; `ticks` places nice ticks in the REAL space, labelled
 * with real values. Descriptors (`sqrt()`, `symlog()`, `log()`) build one, so
 * the code is bundled only where one is imported; natively the emitter builds
 * the same struct from the compile-time literal and the engine's functions.
 */
export interface ScaleView {
  kind: string
  /** The log floor (log) or the constant (symlog); unused by sqrt. */
  param: Double
  apply?: ((spec: ChartSpec, axis: string) => ChartSpec) | undefined
  ticks?: ((real: Domain, r0: Double, r1: Double, count: Double, format: Formatter | undefined) => Tick[]) | undefined
}

/** One drawable series. */
export interface Series {
  kind: 'bars' | 'line' | 'area' | 'points' | 'stacked' | 'grouped' | 'waterfall' | 'band' | 'stackedArea'
  values: Double[]
  color: string
  /** Stroke width for line/area outlines; ignored by bars and points. */
  width: Double
  /** Point radius; ignored by everything else. */
  radius: Double
  /** Name for the legend, the tooltip and the accessible table. */
  label: string
  /** Densifier applied to line/area points — `smooth`/`step` from ./curve. */
  curve?: ((points: Pt[]) => Pt[]) | undefined
  /** The fill's opacity (ECharts' `areaStyle.opacity`, 0.7 by default). */
  areaOpacity?: Double | undefined
  /**
   * Label each datum with its value.
   *
   * Honoured by EVERY mark kind, with the placement each one allows: outside
   * the free edge for `bars`, `grouped` and `waterfall` (above a positive
   * value, below a negative one), above the point for `line`, `area` and
   * `points`, and INSIDE the segment for `stacked` and `stackedArea`, which
   * have no free edge to hang a label from. The value printed is the
   * datum's OWN — for a stack that is the segment, not the running total the
   * outline already shows.
   */
  showValues?: boolean | undefined
  /**
   * The bubble channel's RAW values, before the pixel mapping.
   *
   * `radii` is what the engine draws with; this is what the datum SAID. The
   * tooltip and the accessible table need the second — "radius 12" is a
   * measurement of the drawing, not of the data — and without it a bubble
   * chart's third variable is readable only by eye.
   */
  rValues?: Double[] | undefined
  /** Per-datum radii (the bubble channel), already mapped to pixels. */
  radii?: Double[] | undefined
  /** Which y axis the series scales against; absent = left. See `seriesOnRightAxis`. */
  axis?: 'left' | 'right' | undefined
  /** Halo rings around each point — the effectScatter look; `points` only. */
  effect?: boolean | undefined
  /**
   * Draw bars as a symbol instead of a rect — the pictorialBar look — or,
   * on `points`, the datum symbol (ECharts' `symbol`); on `line`, set it to
   * draw a symbol at every datum (ECharts' `showSymbol`, off by default here).
   */
  symbol?: 'rect' | 'circle' | 'diamond' | 'triangle' | undefined
  /** Repeat the symbol along the bar instead of stretching it. */
  symbolRepeat?: boolean | undefined
  /** Corner radii for bar-family series — `[tl, tr, br, bl]`, clamped at paint time. */
  corners?: Double[] | undefined
  /** Linear-gradient fill for bar-family and area series; resolved against the plot box. */
  gradient?: SeriesGradient | undefined
  /** Repeating fill overlay for bar-family and area series. */
  pattern?: ChartPattern | undefined
  /** Dash pattern for a line's stroke (`[on, off]` in px) — the target-line look; `line` only. */
  dash?: Double[] | undefined
  /** The fill a `waterfall` step takes when its value is negative; `color` otherwise. */
  negativeColor?: string | undefined
  /**
   * Bridge the gaps of a `line` or `area`: one continuous stroke (or fill)
   * through the finite points, instead of a break at every missing value. The
   * gap is still missing data: it has no tooltip row and no table value, and
   * the bridge is drawn straight between its neighbours. Default off (a gap
   * breaks the line), which is the honest reading of a measurement that is
   * absent.
   */
  connectNulls?: boolean | undefined
  /** `selectedMode: 'series'`: every datum of this series draws in its selected state. Set by `applySeriesSelection`. */
  seriesSelected?: boolean | undefined
  /** The brushed datums, in VISUAL indices; set with `brushOpacity` by `applyBrushSelection`. */
  inBrush?: number[] | undefined
  /** ECharts' `outOfBrush.colorAlpha`: the opacity a datum outside the brush fades to. */
  brushOpacity?: Double | undefined
  /**
   * Error-bar bounds, index-aligned with `values` — a whisker from `errLow[i]`
   * to `errHigh[i]` through each bar centre / point. A gap in either bound
   * draws no whisker for that datum. `bars`, `line`, `area` and `points`.
   */
  errLow?: Double[] | undefined
  errHigh?: Double[] | undefined
  /**
   * The SECOND value channel, for marks that span two values per datum.
   *
   * `band` uses it as the lower bound (`values` is the upper), which is what
   * a confidence interval, a min/max range or a forecast cone is. Kept apart
   * from `errLow`/`errHigh` deliberately: those are whiskers DECORATING a
   * value, drawn per datum and never filled, while this is the mark's own
   * geometry — sharing one field would make "draw a whisker" and "draw a
   * region" the same request.
   */
  values2?: Double[] | undefined
  /**
   * One colour per datum (`fill={fillBy(…)}` / `fill={shadeBy(…)}`); '' leaves
   * a datum in `color`. Painted by `stateFill`, the one place a bar or dot's
   * fill is decided, so every bar kind and the brush fade honour it.
   */
  itemColors?: string[] | undefined
  /**
   * The VALUES a `shadeBy` colour was mapped from, index-aligned with `values`.
   * Data, not presentation: a colour is not a number a reader can recover, so
   * the tooltip and the accessible table print these.
   */
  shades?: Double[] | undefined
}

/**
 * A reference rule or band — the "target line" every dashboard needs.
 *
 * Exactly one of `y`, `x`, `yFrom`/`yTo`, `xFrom`/`xTo`, or the segment
 * `x1`/`y1`/`x2`/`y2` should be set; an annotation with none is skipped
 * rather than guessed at. Values are in DOMAIN units — for a categorical x
 * axis that is the datum INDEX, matching how the points are placed.
 */
export interface Annotation {
  /** Horizontal rule at this y value. */
  y?: Double | undefined
  /** Vertical rule at this x value. */
  x?: Double | undefined
  /** Horizontal band between these two y values. */
  yFrom?: Double | undefined
  yTo?: Double | undefined
  /** Vertical band between these two x-domain values. */
  xFrom?: Double | undefined
  xTo?: Double | undefined
  /**
   * Segment between two data-space points — ECharts' point-to-point markLine
   * (`[{ coord }, { coord }]`, or max→min). All four are required for it to
   * draw; the label sits at the second point.
   */
  x1?: Double | undefined
  y1?: Double | undefined
  x2?: Double | undefined
  y2?: Double | undefined
  label?: string | undefined
  color?: string | undefined
}

/**
 * A datum-anchored point marker — ECharts' markPoint, engine-shaped.
 *
 * Exactly one of `at` ('max' | 'min' | 'average' — the datum NEAREST the
 * series mean, ECharts' markPoint placement) or `atIndex` (a concrete datum
 * index) should be set; a marker with neither is skipped rather than guessed at —
 * the Annotation precedent. Split into two fields rather than one
 * `'max' | 'min' | number` union because a mixed string/number union falls
 * outside the native subset the engine compiles in, and the split costs the
 * caller nothing.
 *
 * Stacked/grouped series are skipped (their geometry is a JOINT layout — a
 * single series' values do not place a point in it), and the marker scales
 * against the series' OWN axis, so a right-axis series marks correctly.
 */
export interface PointMarker {
  /** Which series the marker reads; default 0. */
  seriesIndex?: Double | undefined
  /** Anchor at the series' maximum, minimum, or nearest-to-mean datum. */
  at?: 'max' | 'min' | 'average' | undefined
  /** Anchor at a concrete datum index (clamped into range). */
  atIndex?: Double | undefined
  label?: string | undefined
  /** Marker fill; defaults to the series colour. */
  color?: string | undefined
  /** Marker radius; default 4. */
  radius?: Double | undefined
}

/**
 * The chart's token map — every colour, size and timing a chart draws with.
 *
 * ONE theme feeds every family, the legend, the title, the tooltip and the
 * accessible description; `defaultTheme` is the light theme and
 * `chartThemes.dark` (theme.ts) its dark twin. Hosts resolve a theme from
 * `<ChartThemeProvider>` / the system colour scheme and merge the `theme`
 * prop over it, so a chart with no props already reads right on both grounds.
 *
 * It crosses to native as a struct, which is why every field is a plain
 * string / Double / string list and none is optional: a partial is merged on
 * the web (`resolveChartTheme`) and at COMPILE time on native (`native-plugin/hosts.ts`).
 */
export interface ChartTheme {
  /** Series colours in draw order; marks without a `color` cycle through it. */
  palette: readonly string[]
  /** Chart ground; '' paints nothing (the host's own background shows). */
  background: string
  /** Card surfaces — the tooltip, the legend pager. */
  surface: string
  /** Primary text: titles, tooltip values, value labels. */
  text: string
  /** Secondary text: axis tick labels, legend entries, subtitles. */
  label: string
  /** Axis lines and the crosshair. */
  axis: string
  /** Grid lines and hover bands. */
  grid: string
  /** Semantically GOOD: a candle that closed up. Not a palette colour. */
  positive: string
  /** Semantically BAD, or "look here": a down candle, today's rule, a
   * highlighted parallel line. Not a palette colour. */
  negative: string
  /**
   * A cell or region with NO data. Its job is to recede into `background`, so
   * it is definitionally theme-relative — a single value cannot serve both
   * grounds (`#e2e8f0` reads 1.23:1 on white and 14.41:1 on `#141821`, where
   * it becomes the loudest thing on the chart).
   */
  muted: string
  /**
   * The value ramp for heatmap, calendar and geo, low to high. Must rise in
   * CONTRAST against this theme's own `background`, or the chart inverts and
   * higher values read as quieter.
   */
  ramp: readonly string[]
  /** Font family for every text command; '' inherits the host's font. */
  fontFamily: string
  fontSize: Double
  /** Title size; the subtitle uses `fontSize`. */
  titleSize: Double
  /** Corner radius bars fall back to when a mark sets none. */
  radius: Double
  /** Entrance animation length, ms; 0 disables it. */
  enterMs: Double
  /** Data-update tween length, ms; 0 snaps. */
  updateMs: Double
}

/**
 * Datum emphasis, in VISIBLE-row indices (the crosshair's space).
 *
 * `highlight` is the hovered — or dispatched — datum (-1 = none): its whole
 * column gets a faint band so it reads on every series at once (ECharts' axis
 * shadow), and its bars and points an outline. `selected` are the datums a
 * click or a dispatched `select` pinned: a heavier outline that stays.
 */
export interface Emphasis {
  highlight: number
  selected: number[]
}

export interface ChartSpec {
  width: Double
  height: Double
  /**
   * M4 decimation columns per CSS pixel for a dense line. Unset is 2 — finer
   * than a 1× display's pixels, so a noisy line keeps more of its detail. A
   * host trading fidelity for speed (`density: 'device'`) passes the device
   * pixel ratio; below 1 is treated as 1.
   */
  m4Density?: Double
  series: Series[]
  categories: string[]
  theme: ChartTheme
  showXAxis: boolean
  showYAxis: boolean
  showGrid: boolean
  /**
   * Direct labels: each line and area is named at its last point, in its own
   * colour, instead of in a legend box — the reader's eye never leaves the
   * data. The plot gives up the right gutter the widest name needs.
   */
  endLabels?: boolean | undefined
  /**
   * Target tick counts for the x / y (value) axis. Unset, the count follows
   * the chart's size — about one y tick per 40px and one x tick per 80px — so a
   * phone-width chart is not crowded and a tall one is not sparse.
   */
  xTicks?: Double | undefined
  yTicks?: Double | undefined
  /** Pins the y domain; when absent it is derived from the data. */
  yDomain?: Domain | undefined
  /** Tick label formatting, per axis. See `LayoutConfig` for why it matters. */
  yFormat?: Formatter | undefined
  xFormat?: Formatter | undefined
  /** Pins the RIGHT y domain; derived from the right-axis series when absent. */
  y2Domain?: Domain | undefined
  /** Tick label formatting for the right axis. */
  y2Format?: Formatter | undefined
  /**
   * Per-datum x positions, index-aligned with every series' values.
   *
   * Present for a CONTINUOUS x axis (a time series, a scatter over a numeric
   * x). Absent means the points are spaced evenly by index, which is right for
   * a categorical axis and misstates the data for an irregular one. `xDomain`
   * is derived from these when they are given.
   */
  xValues?: Double[] | undefined
  /** Label the x axis with calendar steps — see `LayoutConfig.xTime`. */
  xTime?: boolean | undefined
  /**
   * Flip the frame: categories on Y, values on X, bars growing rightward.
   *
   * Bar-family series only (bars / stacked / grouped): a horizontal line or
   * scatter is a transposed COORDINATE SYSTEM, not a flipped bar chart, and
   * pretending otherwise would draw something misleading. Non-bar series in
   * a horizontal spec are SKIPPED — asserted, not silent.
   */
  horizontal?: boolean | undefined
  /** Reference rules and bands, drawn between the grid and the series. */
  annotations?: readonly Annotation[] | undefined
  /** Datum-anchored point markers, drawn OVER the series. */
  markers?: readonly PointMarker[] | undefined
  /**
   * Entrance progress, 0..1; absent means 1 (fully drawn).
   *
   * Animation lives in the ENGINE as a parameter, not in the hosts as a
   * effect: `renderChart` at progress 0.4 is a pure function returning the
   * 40%-grown frame — bars part-risen from the zero line, lines revealed
   * left-to-right, points part-sized. That makes every frame testable, keeps
   * the draw list flat, and means the SwiftUI/Compose executors animate the
   * day they exist, with no animation code of their own. The host's whole job
   * is to tween this number.
   */
  progress?: Double | undefined
  /** Hover + selection emphasis; absent draws nothing extra. */
  emphasis?: Emphasis | undefined
  /**
   * The left y scale. `'log'` draws the chart in the LOG VIEW — see
   * `logView`: every mark lays out linearly over `log10(v / lo)`, the ticks
   * are decades labelled with the real values, non-positive values are gaps.
   * Bars grow from the axis floor (`lo`), the only place a log bar can start.
   */
  yScale?: 'linear' | 'log' | undefined
  /**
   * A scale DESCRIPTOR for the value axis (`sqrt()`, `symlog()`, `log()`): the
   * view lives on the descriptor, so a chart that never imports one carries none
   * of it. Set instead of `yScale`.
   */
  yView?: ScaleView | undefined
  /** The same for a NUMERIC x axis (`xValues`); a time axis stays linear. */
  xView?: ScaleView | undefined
  /** The REAL bounds a view's ticks are nice in: set by the view's `apply`, read by the layout. */
  yReal?: Domain | undefined
  xReal?: Domain | undefined
  /** Set by a view's `apply`: the spec is already in the view, so a second pass must not apply it again. */
  yViewApplied?: boolean | undefined
  xViewApplied?: boolean | undefined
  /** Label the y axis with calendar steps — the y twin of `xTime`. */
  yTime?: boolean | undefined
  /**
   * Draw the stacked series as SHARES of each column (the 100% stacked bar):
   * every column is scaled to its total, the domain is `{0, 1}` and the y
   * labels read as percent unless `yFormat` says otherwise. The tooltip and
   * the accessible table keep the raw values — the share is a view, not a
   * data edit.
   */
  stackNormalize?: boolean | undefined
  /** Axis titles, drawn in a line of their own outside the tick labels. */
  xTitle?: string | undefined
  yTitle?: string | undefined
  y2Title?: string | undefined
  /** How the x tick labels react to running out of room — see `LayoutConfig.xLabels`. */
  xLabels?: 'auto' | 'rotate' | 'thin' | 'all' | undefined
  /**
   * Bar thickness in px — the width of one bar across its band (x on a vertical
   * chart, y on a horizontal one). It is a ceiling, not a stretch: a bar is
   * never wider than the slot the band leaves, and a chart that sets nothing
   * keeps the band-proportional width. Plain, stacked, grouped and waterfall
   * bars; a pie, a heatmap and every other family ignore it.
   */
  barWidth?: Double | undefined
  /** The space between the bars of one group, as a fraction of a bar's thickness (0 = abutting, the default). Grouped bars only. */
  barGap?: Double | undefined
  /** The space between categories, as a fraction of the band (0.25 by default, clamped to 0..0.9). */
  barCategoryGap?: Double | undefined
  /**
   * Bars on a NUMERIC or time x axis (`xValues`): the width of one bar's slot, in x-domain units (a day is 86400000 on a time axis).
   * Unset, the slot is the smallest positive gap between neighbouring x values. `barWidth` / `barGap` / `barCategoryGap` then
   * work inside the slot as they do inside a category band. Ignored on a category axis.
   */
  barSpan?: Double | undefined
  /**
   * Reverse the value axis: its high end at the bottom (the left, on a
   * horizontal chart) and bars hanging from the top. The data and the
   * accessible table keep their order; only the mapping from a value to a pixel
   * flips, through `Domain.inverse` (see `scaleLinear`).
   */
  yInverse?: boolean | undefined
  /** `yInverse` for the right axis of a dual-axis chart; each axis flips on its own. */
  y2Inverse?: boolean | undefined
  /**
   * Reverse the DIRECTION of the x axis (first category at the right). Only the
   * direction: the y axis stays where it is. A NUMERIC x axis (`xValues`) flips
   * through `Domain.inverse`, here; a category axis is reversed by the host
   * handing the engine its rows in reverse (a "view": hits, brush ranges and
   * callbacks map back to data order), so for a category axis this field is
   * advisory and the engine lays out whatever order it is given.
   */
  xInverse?: boolean | undefined
  /**
   * Grid lines of the VALUE axis (horizontal on a vertical chart): on by
   * default when `showGrid` is, `false` hides them while the other axis keeps its own.
   */
  yGrid?: boolean | undefined
  /**
   * Grid lines at the CATEGORY / x axis ticks (vertical on a vertical chart;
   * off by default — a bar chart's grid has always been the value lines).
   */
  xGrid?: boolean | undefined
  /** Minor grid lines: this many equal subdivisions between the value axis's major ticks (2 or more). Linear value axes only; a log or time axis already ticks its own way. */
  yMinor?: Double | undefined
  /** `yMinor` for a numeric x axis (`xValue`); a category axis has no ticks between categories. */
  xMinor?: Double | undefined
  /**
   * One key per row (`<Chart by>`), aligned with the series values. When set,
   * every plain / stacked / grouped bar command carries its row's `key` and
   * `enter` rect, and a line whose points are its rows one-to-one carries
   * `pointKeys` — what a native host needs to morph a data change by key.
   * Absent (the web, and every unkeyed chart) draws byte-identically.
   */
  rowKeys?: string[] | undefined
}

/**
 * The corners a plain bar gets from the theme when its mark set none: the
 * two corners AWAY from the baseline (top for a positive vertical bar, right
 * for a positive horizontal one), so the bar still reads as growing from zero.
 * Zero radius returns undefined — a square rect, byte-identical to before.
 * Stacked and grouped bars keep their mark corners only: rounding every
 * segment breaks a stack.
 */
/**
 * Whether a bar of value `v` grows toward the axis's high end (up on a vertical
 * chart, right on a horizontal one). A reversed axis flips the direction, so
 * the rounded corners — which sit on the free end — flip with it.
 */
function growsToward(spec: ChartSpec, s: Series, v: Double): boolean {
  const flipped = seriesOnRightAxis(s, spec) ? spec.y2Inverse === true : spec.yInverse === true

  return (v >= 0.0) !== flipped
}

export function themeCorners(radius: Double, positive: boolean, horizontal: boolean): Double[] | undefined {
  if (radius <= 0.0) return undefined
  if (horizontal) return positive ? [0.0, radius, radius, 0.0] : [radius, 0.0, 0.0, radius]
  return positive ? [radius, radius, 0.0, 0.0] : [0.0, 0.0, radius, radius]
}

/** The default fill opacity of an `area` mark (see its paint branch). */
const AREA_MARK_OPACITY = 0.3

export const defaultTheme: ChartTheme = {
  palette: DEFAULT_PALETTE,
  background: '',
  surface: '#ffffff',
  text: '#1f2937',
  label: '#5a6b7a',
  axis: '#8496a5',
  grid: 'rgba(132,150,165,0.18)',
  positive: '#15803d',
  negative: '#b42318',
  muted: '#e2e8f0',
  ramp: ['#eff6ff', '#93c5fd', '#3b82f6', '#1e40af'],
  fontFamily: '',
  fontSize: 11.0,
  titleSize: 15.0,
  radius: 3.0,
  enterMs: 700.0,
  updateMs: 350.0,
}


/** The command a datum's value label draws. */
function valueLabel(text: string, at: Pt, align: 'start' | 'middle' | 'end', baseline: 'top' | 'middle' | 'bottom', t: ChartTheme): DrawCmd {
  return { kind: 'text', text, at, fill: t.label, size: t.fontSize, align, baseline }
}

/** The value of a bar, past its free end: `positive` is the direction the bar grows in (`growsToward`), as for `themeCorners`. */
function barLabel(text: string, r: Rect, positive: boolean, horizontal: boolean, t: ChartTheme): DrawCmd {
  if (horizontal) return valueLabel(text, { x: positive ? r.x + r.w + 4.0 : r.x - 4.0, y: r.y + r.h / 2.0 }, positive ? 'start' : 'end', 'middle', t)

  return valueLabel(text, { x: r.x + r.w / 2.0, y: positive ? r.y - 4.0 : r.y + r.h + 4.0 }, 'middle', positive ? 'bottom' : 'top', t)
}

/** A value label tagged with its row key (a keyed spec only), so a keyed tween can hide it mid-morph as the web does. */
function keyedLabel(key: string, cmd: DrawCmd): DrawCmd {
  switch (cmd.kind) {
    case 'text':
      return { ...cmd, key }
  }

  return cmd
}

/** 0 = plain, 1 = highlighted (a hover or a dispatched `highlight`), 2 = selected. */
export function emphasisLevel(spec: ChartSpec, index: number): number {
  const e: Emphasis = spec.emphasis ?? { highlight: -1, selected: [] }
  for (const sel of e.selected) if (sel === index) return 2
  return e.highlight === index ? 1 : 0
}

/** The spec with whole-series selection applied (`selectedMode: 'series'`): every datum of a listed series draws selected. */
export function applySeriesSelection(spec: ChartSpec, selected: number[]): ChartSpec {
  const series: Series[] = []
  let k = 0
  for (const s of spec.series) {
    let on = false
    for (const i of selected) if (i === k) on = true
    series.push(on ? { ...s, seriesSelected: true } : s)
    k = k + 1
  }

  return { ...spec, series }
}

/** `emphasisLevel` for a SERIES' datum: whole-series selection applies. */
export function seriesEmphasisLevel(spec: ChartSpec, s: Series, index: number): number {
  if (s.seriesSelected === true) return 2
  return emphasisLevel(spec, index)
}

/** The fill a datum paints with: faded when a brush leaves the datum out, else `fill`. */
export function stateFill(s: Series, index: number, own: string): string {
  const item = s.itemColors ?? []
  const fill = index < item.length && item[index]! !== '' ? item[index]! : own
  const brushed = s.inBrush ?? []
  const brushAlpha = s.brushOpacity ?? -1.0
  if (brushAlpha >= 0.0) {
    let inside = false
    for (const b of brushed) if (b === index) inside = true
    if (!inside) return withAlpha(fill, brushAlpha)
  }

  return fill
}

/** The outline a highlighted (1) or selected (2) bar gets — closed, painted over the fill. */
export function emphasisOutline(r: Rect, level: number, stroke: string): DrawCmd {
  return {
    kind: 'polyline',
    points: [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }, { x: r.x, y: r.y }],
    stroke,
    width: level === 2 ? 2.5 : 1.5,
  }
}

/**
 * The y domain across every series.
 *
 * Bars are measured from zero, so a bar chart's domain must INCLUDE zero even
 * when all its values sit far above it — otherwise the shortest bar renders as
 * a sliver and the chart lies about proportion. Line and point series get no
 * such treatment: forcing zero into a series of temperatures around 300K would
 * flatten every variation that matters.
 */
export function resolveYDomain(spec: ChartSpec): Domain {
  // `?? derive` rather than an early return: Swift does not narrow
  // `spec.yDomain` through the guard, and the coalesce is the same contract.
  const d = spec.yDomain ?? pinDomain(spec, leftAxisSeries(spec))

  // `inverse` rides on the domain (`Domain.inverse`): only the mapping from a value to a pixel flips.
  return { min: d.min, max: d.max, inverse: spec.yInverse }
}

/**
 * The RIGHT y domain — meaningful only while `hasRightAxis(spec)` is true.
 *
 * Total rather than optional by design: an optional return forces every
 * caller through a narrowing Swift cannot follow, while a caller that asks
 * for a right domain no right series defines was going to draw nothing with
 * it anyway.
 */
export function resolveY2Domain(spec: ChartSpec): Domain {
  const d = spec.y2Domain ?? niceDomain(rawExtentOver(rightAxisSeries(spec)), valueTicks(spec))

  return { min: d.min, max: d.max, inverse: spec.y2Inverse }
}

/**
 * The positive bounds a log axis spans — the decade floor below the smallest
 * positive left-axis value and the decade ceiling above the largest, or the
 * pinned `yDomain` when it is positive. `{1, 10}` when nothing is positive,
 * so an all-gap chart still draws an axis.
 */
export function logBounds(spec: ChartSpec): Domain {
  const pinned = spec.yDomain ?? { min: 0.0, max: 0.0 }
  if (spec.yDomain !== undefined && pinned.min > 0.0 && pinned.max > pinned.min) return pinned
  let lo = 0.0
  let hi = 0.0
  for (const s of leftAxisSeries(spec)) {
    for (const v of s.values) {
      if (!(v > 0.0)) continue
      if (lo === 0.0 || v < lo) lo = v
      if (v > hi) hi = v
    }
  }
  if (lo === 0.0) return { min: 1.0, max: 10.0 }
  const floor = Math.pow(10.0, Math.floor(Math.log10(lo)))
  let ceil = Math.pow(10.0, Math.ceil(Math.log10(hi)))
  if (ceil <= floor) ceil = floor * 10.0

  return { min: floor, max: ceil }
}

/**
 * The spec every geometry function actually lays out — the same spec unless
 * it asks for a VIEW of its data.
 *
 * `yScale: 'log'` replaces each left-axis value with `log10(v / lo)` (a
 * non-positive value becomes a gap) and pins the domain to
 * `{0, log10(hi / lo)}`, so bars, lines, points, hits and the crosshair all
 * lay out through the ordinary linear arithmetic while the axis draws
 * decades. `stackNormalize` replaces the stacked series with each column's
 * shares and pins `{0, 1}`. The transform lives HERE, in one function every
 * entry point calls, rather than in each host: the tooltip and the table
 * read the ORIGINAL spec, which is how they keep showing real values.
 */
export function geometrySpec(spec: ChartSpec): ChartSpec {
  // A scale descriptor (`sqrt()`, `symlog()`, `log()`) carries its own view, x then y, and skips an axis it already applied.
  const x = spec.xView?.apply?.(spec, 'x') ?? spec

  return baseGeometry(x.yView?.apply?.(x, 'y') ?? x)
}

function baseGeometry(spec: ChartSpec): ChartSpec {
  const isLog = spec.yScale === 'log'
  const norm = spec.stackNormalize === true
  if (!isLog && !norm) return spec
  const lb = isLog ? logBounds(spec) : { min: 1.0, max: 10.0 }
  const viewMax = isLog ? Math.log10(lb.max / lb.min) : 1.0
  // Initialised in one expression: a typed empty-array `let` lowers to a
  // `val` on Kotlin, so a later reassignment would not compile there.
  const stacked: Double[][] = norm ? normalizeStack(spec.series.filter((s) => s.kind === 'stacked').map((s) => s.values)) : []
  let si = 0
  const series: Series[] = []
  for (const s of spec.series) {
    if (norm && s.kind === 'stacked') {
      series.push({ ...s, values: si < stacked.length ? stacked[si]! : s.values })
      si = si + 1
    } else if (isLog && !seriesOnRightAxis(s, spec)) {
      const values: Double[] = []
      for (const v of s.values) values.push(v > 0.0 ? Math.log10(v / lb.min) : NaN)
      const lows: Double[] = []
      const highs: Double[] = []
      for (const v of s.errLow ?? []) lows.push(v > 0.0 ? Math.log10(v / lb.min) : NaN)
      for (const v of s.errHigh ?? []) highs.push(v > 0.0 ? Math.log10(v / lb.min) : NaN)
      series.push({ ...s, values, errLow: s.errLow === undefined ? undefined : lows, errHigh: s.errHigh === undefined ? undefined : highs })
    } else {
      series.push(s)
    }
  }
  const notes: Annotation[] = []
  for (const a of spec.annotations ?? []) {
    if (!isLog) {
      notes.push(a)
      continue
    }
    // Coalesce-first (the Swift-narrowing idiom): each bound is read as a
    // plain Double and its presence decided separately; a non-positive bound
    // has no place on a log axis and is dropped like a gap.
    const ay = a.y ?? 0.0
    const yF = a.yFrom ?? 0.0
    const yT = a.yTo ?? 0.0
    notes.push({
      ...a,
      y: a.y !== undefined && ay > 0.0 ? Math.log10(ay / lb.min) : undefined,
      yFrom: a.yFrom !== undefined && yF > 0.0 ? Math.log10(yF / lb.min) : undefined,
      yTo: a.yTo !== undefined && yT > 0.0 ? Math.log10(yT / lb.min) : undefined,
    })
  }
  // The pinned view domain: a normalized stack always spans 0..1; a log
  // view spans its decades; the two together stay a log view of shares.
  const yDomain: Domain = isLog ? { min: 0.0, max: viewMax } : { min: 0.0, max: 1.0 }

  return { ...spec, series, yDomain, annotations: spec.annotations === undefined ? undefined : notes, yScale: 'linear', stackNormalize: false }
}


/** The domain a series scales against: the right axis, or the left. */
export function seriesDomain(s: Series, spec: ChartSpec, yDomain: Domain, y2Domain: Domain): Domain {
  return seriesOnRightAxis(s, spec) ? y2Domain : yDomain
}

/**
 * Does this series scale on the RIGHT axis?
 *
 * Three deliberate pins, none silent: stacked/grouped are laid out as ONE set
 * against ONE scale (a stack across two axes is not a stack); the horizontal
 * frame has a single value axis; and when NO left series exists the right
 * ones fall back to left — a chart whose every series is "right" is just a
 * chart, and a left axis with no data to define it would label nothing.
 */
export function seriesOnRightAxis(s: Series, spec: ChartSpec): boolean {
  if (spec.horizontal === true) return false
  if (s.kind === 'stacked' || s.kind === 'grouped' || s.kind === 'stackedArea') return false
  if (s.axis !== 'right') return false
  let hasLeft = false
  for (const q of spec.series) {
    const qRight = q.axis === 'right' && q.kind !== 'stacked' && q.kind !== 'grouped' && q.kind !== 'stackedArea'
    if (!qRight) hasLeft = true
  }

  return hasLeft
}

/** True when at least one series actually scales on the right axis. */
export function hasRightAxis(spec: ChartSpec): boolean {
  for (const s of spec.series) if (seriesOnRightAxis(s, spec)) return true
  return false
}

export function leftAxisSeries(spec: ChartSpec): Series[] {
  return spec.series.filter((s) => !seriesOnRightAxis(s, spec))
}

function rightAxisSeries(spec: ChartSpec): Series[] {
  return spec.series.filter((s) => seriesOnRightAxis(s, spec))
}

/**
 * The left axis' domain: its data extent (stack totals and all), any pinned
 * bound applied, niced.
 */
export function pinDomain(spec: ChartSpec, series: Series[]): Domain {
  const raw = rawExtentOver(series)
  return niceDomain(raw, valueTicks(spec))
}

/** The value-axis tick target: the author's `yTicks`, else sized to the chart (`valueTickTarget`). */
export function valueTicks(spec: ChartSpec): Double {
  return spec.yTicks ?? valueTickTarget(spec.width, spec.height, spec.theme.fontSize, spec.horizontal === true)
}

/** The un-niced extent a set of series spans: stack totals, waterfall running totals, band floors and error bars; zero included for bars and areas. */
function rawExtentOver(series: Series[]): Domain {
  // A STACK's domain is its tallest TOTAL, not its tallest value — taking the
  // max of the individual series would clip the stack at the top.
  const stacked = series.filter((s) => s.kind === 'stacked' || s.kind === 'stackedArea')
  if (stacked.length > 0) {
    const e = stackLevelsExtent(levelsOf(stacked))
    const others: Double[] = []
    for (const s of series) if (s.kind !== 'stacked' && s.kind !== 'stackedArea') for (const v of s.values) if (isFiniteValue(v)) others.push(v)
    const max = others.length > 0 ? Math.max(e.max, extent(others).max) : e.max
    const min = others.length > 0 ? Math.min(e.min, extent(others).min, 0.0) : e.min

    return { min, max }
  }
  // Streamed rather than gathered: collecting every finite value into one
  // array and then taking its extent copied a 100,000-point series twice per
  // domain resolve, and the domain is resolved several times a frame.
  let span: ExtentSpan = { seen: false, lo: 0.0, hi: 1.0 }
  let hasBars = false
  for (const s of series) {
    if (s.kind === 'bars' || s.kind === 'area' || s.kind === 'grouped' || s.kind === 'waterfall' || s.kind === 'stackedArea') hasBars = true
    if (s.kind === 'waterfall') {
      // A waterfall's extent is its RUNNING TOTALS, not its steps — a chart
      // of +5, +5, +5 must reach 15.
      const we = waterfallExtent(s.values)
      span = extendSpan(span, [we.min, we.max])
      continue
    }
    // Gaps (NaN) carry no extent — and so do error bars beyond them: the
    // whisker must stay inside the axis.
    span = extendSpan(span, s.values)
    // A band's lower bound is data too; without it a band dipping below every
    // `values` entry is clipped at the axis floor.
    span = extendSpan(span, s.values2 ?? [])
    span = extendSpan(span, s.errLow ?? [])
    span = extendSpan(span, s.errHigh ?? [])
  }
  const e: Domain = span.seen ? { min: span.lo, max: span.hi } : { min: 0.0, max: 1.0 }

  return hasBars
    ? { min: e.min > 0.0 ? 0.0 : e.min, max: e.max < 0.0 ? 0.0 : e.max }
    : e
}

/** M4 columns per CSS pixel (see `ChartSpec.m4Density`). */
function m4Density(spec: ChartSpec): Double {
  const d = spec.m4Density ?? 2.0
  return d > 1.0 ? d : 1.0
}

/** A running extent: the finite values seen so far. */
interface ExtentSpan {
  seen: boolean
  lo: Double
  hi: Double
}

/** `span` widened by the finite entries of `values`. */
function extendSpan(span: ExtentSpan, values: Double[]): ExtentSpan {
  let seen = span.seen
  let lo = span.lo
  let hi = span.hi
  const n = values.length
  let i = 0
  // Two phases instead of one loop branching on `seen` per value: the first
  // finite value seeds the span, then the hot loop is a bare min/max. `else
  // if` is sound because lo <= hi. Measured over 1M values: V8 1.48 → 0.67ms,
  // JSC unchanged (a one-loop `else if` form was SLOWER on JSC). Inlining the
  // finite test as `v - v === 0` shaved V8 to 0.53ms but reads as a typo to
  // static analysis; `Number.isFinite` has no native lowering, so this file
  // keeps the engine's own `isFiniteNumber`.
  if (!seen) {
    while (i < n) {
      const v = values[i]!
      i = i + 1
      if (isFiniteNumber(v)) {
        lo = v
        hi = v
        seen = true
        break
      }
    }
  }
  while (i < n) {
    const v = values[i]!
    if (isFiniteNumber(v)) {
      if (v < lo) lo = v
      else if (v > hi) hi = v
    }
    i = i + 1
  }

  return { seen, lo, hi }
}

/** Finite check — `isFiniteNumber` from `./scale` (NaN AND infinity are gaps; `Number.*` has no native lowering). */
function isFiniteValue(v: Double): boolean {
  return isFiniteNumber(v)
}

/** Longest series length — the x extent for a numeric axis. */
export function seriesMaxLength(series: Series[]): number {
  let n = 0
  for (const s of series) if (s.values.length > n) n = s.values.length
  return n
}

/** Lay the chart out without drawing it — exposed for hit-testing. */
export function layoutChart(raw: ChartSpec, measure: MeasureText): PlotLayout {
  const spec = geometrySpec(raw)
  const n = seriesMaxLength(spec.series)
  const isLog = raw.yScale === 'log'
  const lb = isLog ? logBounds(raw) : { min: 1.0, max: 10.0 }
  const cfg: LayoutConfig = {
    width: spec.width,
    height: spec.height,
    xDomain:
      (spec.xValues ?? []).length > 0
        /* v8 ignore next — the inner `?? []` is unreachable: the test above already
           established a non-empty list. Native needs the unwrap; the web cannot reach it. */
        ? numericXDomain(spec, barBand(spec))
        : { min: 0.0, max: n > 1 ? n - 1 : 1.0 },
    xNumeric: (spec.xValues ?? []).length > 0,
    yDomain: resolveYDomain(spec),
    categories: spec.categories,
    fontSize: spec.theme.fontSize,
    xTickCount: spec.xTicks ?? 0.0,
    yTickCount: valueTicks(spec),
    showXAxis: spec.showXAxis,
    showYAxis: spec.showYAxis,
    // Assigned rather than conditionally SPREAD. `...(cond ? { k } : {})` is
    // the idiomatic TS for an exactOptionalPropertyTypes field, and it emits an
    // EMPTY object literal — which PMTC has no lowering for, so the idiom costs
    // this module its native-readiness for nothing. The engine exists to
    // compile, so it is written in the subset that does.
    // A normalized stack reads as percent unless the caller formats it.
    yFormat: spec.yFormat ?? (raw.stackNormalize === true ? percent(0) : undefined),
    xFormat: spec.xFormat,
    // undefined when unused, so the layout's right gutter stays the slim
    // default for every single-axis chart.
    y2Domain: hasRightAxis(spec) ? resolveY2Domain(spec) : undefined,
    y2Format: spec.y2Format,
    xTime: spec.xTime === true,
    horizontal: spec.horizontal === true,
    xTitle: spec.xTitle,
    yTitle: spec.yTitle,
    y2Title: spec.y2Title,
    yLog: isLog,
    yLogMin: lb.min,
    yLogMax: lb.max,
    yViewTicks: spec.yView?.ticks,
    yViewReal: spec.yReal,
    xViewTicks: spec.xView?.ticks,
    xViewReal: spec.xReal,
    yTime: spec.yTime === true,
    xLabels: spec.xLabels,
    rightReserve: endLabelReserve(spec, measure),
  }

  return computeLayout(cfg, measure)
}

/** The gap between a line's last point and its direct label. */
const END_LABEL_GAP = 6.0

/** Whether a series carries a direct label: a named line or area on a vertical chart. */
function hasEndLabel(spec: ChartSpec, s: Series): boolean {
  return spec.endLabels === true && spec.horizontal !== true && (s.kind === 'line' || s.kind === 'area') && s.label !== ''
}

/** The right gutter direct labels need: the widest name plus its gap; 0 without them. */
function endLabelReserve(spec: ChartSpec, measure: MeasureText): Double {
  let widest = 0.0
  for (const s of spec.series) {
    if (!hasEndLabel(spec, s)) continue
    const w = measure(s.label, spec.theme.fontSize)
    if (w > widest) widest = w
  }

  return widest > 0.0 ? widest + END_LABEL_GAP : 0.0
}

/**
 * Spread direct labels apart: in y order, each sits at least `gap` below the
 * one above it, then the whole column moves up if it ran past `bottom` and is
 * clamped at `top`. Labels move the least distance that keeps them legible.
 */
export function spreadLabels(ys: Double[], gap: Double, top: Double, bottom: Double): Double[] {
  const n = ys.length
  const order: number[] = []
  for (let i = 0; i < n; i++) order.push(i)
  order.sort((a, b) => ys[a]! - ys[b]!)
  const placed: Double[] = []
  for (let i = 0; i < n; i++) placed.push(ys[i]!)
  for (let k = 1; k < n; k++) {
    const prev = placed[order[k - 1]!]!
    if (placed[order[k]!]! < prev + gap) placed[order[k]!] = prev + gap
  }
  if (n > 0) {
    const over = placed[order[n - 1]!]! - bottom
    if (over > 0.0) for (let k = 0; k < n; k++) placed[order[k]!] = placed[order[k]!]! - over
    for (let k = 0; k < n; k++) if (placed[order[k]!]! < top) placed[order[k]!] = top
  }

  return placed
}

/**
 * A data-space x in pixels. On a category axis an index sits at its band
 * centre, where the series drew that datum; a value or time axis scales it.
 */
export function categoryXPixel(spec: ChartSpec, xDomain: Domain, plot: Rect, v: Double): Double {
  const n = seriesMaxLength(spec.series)
  if ((spec.xValues ?? []).length > 0 || n === 0) return xPx(xDomain, plot, v)
  return plot.x + (plot.w / countToDouble(n)) * (v + 0.5)
}

/** A category span `[from, to]` in pixels: band start of the first to band end of the last. */
export function categorySpanPixels(spec: ChartSpec, xDomain: Domain, plot: Rect, from: Double, to: Double): Pt {
  const n = seriesMaxLength(spec.series)
  if ((spec.xValues ?? []).length > 0 || n === 0) return { x: xPx(xDomain, plot, from), y: xPx(xDomain, plot, to) }
  const lo = from < to ? from : to
  const hi = from < to ? to : from
  const band = plot.w / countToDouble(n)

  return { x: plot.x + band * lo, y: plot.x + band * (hi + 1.0) }
}

/** A category series' points, band-centred. */
export function categoryPoints(values: Double[], plot: Rect, dom: Domain): Pt[] {
  return layoutSeriesPoints(values, plot, dom)
}

/** `layoutBars` / `layoutBarsH` for series `k`; on a numeric x axis each bar is centred on its scaled x (see `bar-band.ts`). */
function barsLaidIn(spec: ChartSpec, k: number, plot: Rect, dom: Domain, horizontal: boolean): Rect[] {
  const values = spec.series[k]!.values
  const bf = bandFrame(spec, plot, horizontal, values.length)
  const gap = spec.barCategoryGap ?? 0.25
  const rects = horizontal ? layoutBarsH(values, bf.frame, dom, gap, spec.barWidth) : layoutBars(values, bf.frame, dom, gap, spec.barWidth)

  return rects.map((r, i) => shiftRect(r, bf.shifts, i, horizontal))
}

export function barsLaid(spec: ChartSpec, k: number, plot: Rect, dom: Domain): Rect[] {
  return barsLaidIn(spec, k, plot, dom, false)
}

/** The global series indices of a kind, in order. */
function indicesOf(spec: ChartSpec, kind: string): number[] {
  const out: number[] = []
  for (let k = 0; k < spec.series.length; k++) if (spec.series[k]!.kind === kind) out.push(k)
  return out
}

/** The stack levels for a set of stacked series. */
function levelsOf(series: Series[]): StackLevels {
  const values: Double[][] = []
  for (const s of series) values.push(s.values)
  return stackLevels(values)
}

/** The stacked or grouped segments of a kind, in either frame, each slot centred on its x on a numeric axis. */
function setLaidIn(spec: ChartSpec, kind: string, plot: Rect, dom: Domain, horizontal: boolean): StackSegment[] {
  const idx = indicesOf(spec, kind)
  const values = idx.map((k) => spec.series[k]!.values)
  let n = 0
  for (const v of values) if (v.length > n) n = v.length
  const bf = bandFrame(spec, plot, horizontal, n)
  const gap = spec.barCategoryGap ?? 0.25
  const levels = kind === 'stacked' ? levelsOf(idx.map((k) => spec.series[k]!)) : stackLevels([])
  const stacked = kind === 'stacked'
  const shifted = (segs: StackSegment[]): StackSegment[] => segs.map((seg) => ({ ...seg, rect: shiftRect(seg.rect, bf.shifts, seg.datumIndex, horizontal) }))
  if (horizontal) return shifted(stacked ? layoutStackLevelsH(levels, values, bf.frame, dom, gap, spec.barWidth) : layoutGroupedBarsH(values, bf.frame, dom, gap, spec.barWidth, spec.barGap))

  return shifted(stacked ? layoutStackLevels(levels, values, bf.frame, dom, gap, spec.barWidth) : layoutGroupedBars(values, bf.frame, dom, gap, spec.barWidth, spec.barGap))
}

export function setLaid(spec: ChartSpec, kind: string, plot: Rect, dom: Domain): StackSegment[] {
  return setLaidIn(spec, kind, plot, dom, false)
}

/** `barsLaid` for the horizontal frame. */
export function barsLaidH(spec: ChartSpec, k: number, plot: Rect, dom: Domain): Rect[] {
  return barsLaidIn(spec, k, plot, dom, true)
}

/** `setLaid` for the horizontal frame. */
export function setLaidH(spec: ChartSpec, kind: string, plot: Rect, dom: Domain): StackSegment[] {
  return setLaidIn(spec, kind, plot, dom, true)
}

/** `layoutWaterfall` for a series' values, each step centred on its scaled x on a numeric axis. */
function waterfallLaid(spec: ChartSpec, values: Double[], plot: Rect, dom: Domain): WaterfallStep[] {
  const bf = bandFrame(spec, plot, false, values.length)

  return layoutWaterfall(values, bf.frame, dom, spec.barCategoryGap ?? 0.25, spec.barWidth).map((st) => ({ ...st, rect: shiftRect(st.rect, bf.shifts, st.datumIndex, false) }))
}

/** The value of the line a stack starts at: zero, or the axis' nearer end when zero is outside the domain. */
function stackGrowLine(dom: Domain): Double {
  return dom.min <= 0.0 && dom.max >= 0.0 ? 0.0 : dom.min > 0.0 ? dom.min : dom.max
}

/** The value of the line plain and grouped bars are laid out from (`layoutBars`, `layoutGroupedBars`). */
function barGrowLine(dom: Domain): Double {
  return dom.min < 0.0 && dom.max > 0.0 ? 0.0 : dom.min
}

/**
 * A bar collapsed onto the edge it grows from — where an entering bar starts
 * and an exiting bar ends in a keyed morph. That is the edge nearer the value
 * axis' zero (or its floor/ceiling when zero is outside the domain): a
 * positive bar's foot, a negative bar's head, a stacked segment's own base.
 */
export function growEdgeRect(r: Rect, dom: Domain, plot: Rect, horizontal: boolean): Rect {
  const zero = stackGrowLine(dom)
  if (horizontal) {
    const zx = xPx(dom, plot, zero)
    const ex = r.x >= zx - 0.5 ? r.x : r.x + r.w
    return { x: ex, y: r.y, w: 0.0, h: r.h }
  }
  const zy = yPx(dom, plot, zero)
  const ey = r.y + r.h <= zy + 0.5 ? r.y + r.h : r.y

  return { x: r.x, y: ey, w: r.w, h: 0.0 }
}

/** A bar command tagged with its row key and grow-from rect (a keyed spec only). */
function keyedBar(key: string, enter: Rect, cmd: DrawCmd): DrawCmd {
  switch (cmd.kind) {
    case 'rect':
      return { ...cmd, key, enter }
  }

  return cmd
}

export function renderChart(spec: ChartSpec, measure: MeasureText): DrawCmd[] {
  return renderChartIn(spec, measure, layoutChart(spec, measure))
}

/**
 * `renderChart` over a layout the caller already computed.
 *
 * A host lays the chart out once per frame and then asks four questions of the
 * same geometry — paint it, hit-test it, place the crosshair, draw the focus
 * ring. Before this every one of those recomputed `layoutChart` (which measures
 * every tick label), so one pointer move cost four to six layouts. The layout
 * is a pure function of the spec, so handing it in changes nothing but the
 * work; `renderChart` is that call with the layout made for you.
 */
export function renderChartIn(raw: ChartSpec, measure: MeasureText, l: PlotLayout): DrawCmd[] {
  // Geometry runs over the VIEW; printed values (value labels) read the
  // original series through `printed`, so a log chart labels a bar "1000",
  // not "3".
  const spec = geometrySpec(raw)
  const printed = (k: number, i: number): Double => {
    // A series that is shorter than its set has no value to print there.
    return i < raw.series[k]!.values.length ? raw.series[k]!.values[i]! : NaN
  }
  const yDomain = resolveYDomain(spec)
  // Non-optional on purpose: when no right axis exists this aliases the left
  // domain and is simply never consulted — the binding shape Swift can carry
  // through every branch below without narrowing.
  const useY2 = hasRightAxis(spec)
  const y2Domain = useY2 ? resolveY2Domain(spec) : yDomain
  const plot = l.plot
  const t = spec.theme
  const out: DrawCmd[] = []
  // Empty unless keyed: a bar or line tags its commands only for a row this covers.
  const rowKeys: string[] = spec.rowKeys ?? []
  // `?? 1.0` FIRST, then clamp a non-optional. Swift does not narrow an
  // optional through a ternary chain, so the coalesce-then-clamp idiom is
  // what compiles on native — and it reads better on web too.
  const rawProgress = spec.progress ?? 1.0
  const progress = rawProgress < 0.0 ? 0.0 : rawProgress > 1.0 ? 1.0 : rawProgress

  // Grows a bar from the line it stands on (`line`, a value of the axis): both
  // of its edges travel from there to their place. So a negative bar grows
  // DOWNWARD during the entrance instead of sliding in from above, and a
  // stacked segment stays on top of the one below it.
  const growRect = (r: Rect, dom: Domain, line: Double): Rect => {
    if (progress >= 1.0) return r
    const y0 = yPx(dom, plot, line)
    return { x: r.x, y: y0 - (y0 - r.y) * progress, w: r.w, h: r.h * progress }
  }

  // The horizontal twin: the line is a VERTICAL one in this frame, and a
  // negative bar grows leftward.
  const growRectH = (r: Rect, line: Double): Rect => {
    if (progress >= 1.0) return r
    const x0 = xPx(yDomain, plot, line)
    return { x: x0 - (x0 - r.x) * progress, y: r.y, w: r.w * progress, h: r.h }
  }

  // Stacked and grouped bars come from one loop for both directions.
  const growSegment = (r: Rect, line: Double): Rect =>
    spec.horizontal === true ? growRectH(r, line) : growRect(r, yDomain, line)

  // Reveals a polyline left to right: whole points up to the cut, plus an
  // interpolated point partway along the segment the cut lands in, so the tip
  // advances smoothly instead of popping a segment at a time.
  const reveal = (pts: Pt[]): Pt[] => {
    if (progress >= 1.0 || pts.length < 2) return pts
    const span = pts.length - 1
    const cut = span * progress
    const whole = Math.floor(cut)
    const outPts: Pt[] = []
    for (let i = 0; i <= whole; i++) outPts.push(pts[i]!)
    const frac = cut - whole
    if (frac > 0.0 && whole + 1 < pts.length) {
      const a = pts[whole]!
      const b = pts[whole + 1]!
      outPts.push({ x: a.x + (b.x - a.x) * frac, y: a.y + (b.y - a.y) * frac })
    }

    return outPts
  }

  // The value axis's grid follows its ticks (vertical lines on a horizontal chart); the other axis's grid and the
  // minor lines are opt-in, so a chart that sets none of `xGrid`, `yMinor`, `xMinor` draws exactly the lines it always did.
  const flat = spec.horizontal === true
  const majorTicks = flat ? l.xTicks : l.yTicks
  const crossTicks = flat ? l.yTicks : l.xTicks
  const minorStroke = withAlpha(t.grid, 0.6)
  const gridded: DrawCmd[][] = [
    spec.yGrid ?? spec.showGrid ? tickLines(majorTicks, flat, plot, t.grid, 1.0) : [],
    spec.xGrid === true ? tickLines(crossTicks, !flat, plot, t.grid, 1.0) : [],
    (spec.yMinor ?? 0.0) >= 2.0 && raw.yScale !== 'log' && spec.yTime !== true ? minorLines(majorTicks, spec.yMinor ?? 0.0, flat, plot, minorStroke) : [],
    (spec.xMinor ?? 0.0) >= 2.0 && (spec.xValues ?? []).length > 0 && spec.xTime !== true ? minorLines(crossTicks, spec.xMinor ?? 0.0, !flat, plot, minorStroke) : [],
  ]
  for (const lines of gridded) for (const c of lines) out.push(c)
  const yAxisX = plot.x
  if (spec.showYAxis) {
    out.push({
      kind: 'line',
      from: { x: yAxisX, y: plot.y },
      to: { x: yAxisX, y: plot.y + plot.h },
      stroke: t.axis,
      width: 1.0,
    })
  }
  const xAxisY = plot.y + plot.h
  if (spec.showXAxis) {
    out.push({
      kind: 'line',
      from: { x: plot.x, y: xAxisY },
      to: { x: plot.x + plot.w, y: xAxisY },
      stroke: t.axis,
      width: 1.0,
    })
  }
  if (spec.showYAxis && useY2) {
    out.push({
      kind: 'line',
      from: { x: plot.x + plot.w, y: plot.y },
      to: { x: plot.x + plot.w, y: plot.y + plot.h },
      stroke: t.axis,
      width: 1.0,
    })
  }

  // Reference bands and rules sit BETWEEN the grid and the series: a band is
  // context the data draws over, and a rule must not be buried under a filled
  // area — dashing is what keeps it legible crossing the data. Bands first,
  // rules second, so a rule bounding its own band stays visible.
  const notes = spec.annotations ?? []
  for (const a of notes) {
    // Coalesced before use: Swift does not narrow `a.yFrom` through the
    // guard, and the guard still decides whether the band draws at all.
    const yFrom = a.yFrom ?? 0.0
    const yTo = a.yTo ?? 0.0
    if (a.yFrom !== undefined && a.yTo !== undefined) {
      const y1 = yPx(yDomain, plot, yFrom)
      const y2 = yPx(yDomain, plot, yTo)
      const top = y1 < y2 ? y1 : y2
      out.push({
        kind: 'rect',
        rect: { x: plot.x, y: top, w: plot.w, h: Math.abs(y2 - y1) },
        fill: withAlpha(a.color ?? t.axis, 0.12),
      })
      if (a.label !== undefined) out.push({ kind: 'text', text: a.label, at: { x: plot.x + plot.w - 4.0, y: top + 4.0 }, fill: a.color ?? t.label, size: t.fontSize, align: 'end', baseline: 'top' })
    }
    const xFrom = a.xFrom ?? 0.0
    const xTo = a.xTo ?? 0.0
    if (a.xFrom !== undefined && a.xTo !== undefined) {
      const span = categorySpanPixels(spec, l.xDomainUsed, plot, xFrom, xTo)
      const x1 = span.x
      const x2 = span.y
      const left = x1 < x2 ? x1 : x2
      out.push({
        kind: 'rect',
        rect: { x: left, y: plot.y, w: Math.abs(x2 - x1), h: plot.h },
        fill: withAlpha(a.color ?? t.axis, 0.12),
      })
      if (a.label !== undefined) out.push({ kind: 'text', text: a.label, at: { x: left + 4.0, y: plot.y + 4.0 }, fill: a.color ?? t.label, size: t.fontSize, align: 'start', baseline: 'top' })
    }
  }
  for (const a of notes) {
    const ay = a.y ?? 0.0
    if (a.y !== undefined) {
      const yPos = yPx(yDomain, plot, ay)
      out.push({
        kind: 'line',
        from: { x: plot.x, y: yPos },
        to: { x: plot.x + plot.w, y: yPos },
        stroke: a.color ?? t.axis,
        width: 1.0,
        dash: [4.0, 4.0],
      })
      const yLabel = a.label ?? ''
      if (a.label !== undefined) {
        out.push({
          kind: 'text',
          text: yLabel,
          at: { x: plot.x + plot.w, y: yPos - 4.0 },
          fill: a.color ?? t.label,
          size: t.fontSize,
          align: 'end',
          baseline: 'bottom',
        })
      }
    }
    const ax = a.x ?? 0.0
    if (a.x !== undefined) {
      const xPos = categoryXPixel(spec, l.xDomainUsed, plot, ax)
      out.push({
        kind: 'line',
        from: { x: xPos, y: plot.y },
        to: { x: xPos, y: plot.y + plot.h },
        stroke: a.color ?? t.axis,
        width: 1.0,
        dash: [4.0, 4.0],
      })
      const xLabel = a.label ?? ''
      if (a.label !== undefined) {
        out.push({
          kind: 'text',
          text: xLabel,
          at: { x: xPos + 4.0, y: plot.y },
          fill: a.color ?? t.label,
          size: t.fontSize,
          align: 'start',
          baseline: 'top',
        })
      }
    }
    // A segment between two data-space points, dashed like the rules. Both
    // ends scale on the SAME axes the rules use, so a segment from a datum
    // to a datum lands on the marks the series drew there.
    const sx1 = a.x1 ?? 0.0
    const sy1 = a.y1 ?? 0.0
    const sx2 = a.x2 ?? 0.0
    const sy2 = a.y2 ?? 0.0
    if (a.x1 !== undefined && a.y1 !== undefined && a.x2 !== undefined && a.y2 !== undefined) {
      const p1: Pt = { x: categoryXPixel(spec, l.xDomainUsed, plot, sx1), y: yPx(yDomain, plot, sy1) }
      const p2: Pt = { x: categoryXPixel(spec, l.xDomainUsed, plot, sx2), y: yPx(yDomain, plot, sy2) }
      out.push({ kind: 'line', from: p1, to: p2, stroke: a.color ?? t.axis, width: 1.0, dash: [4.0, 4.0] })
      const segLabel = a.label ?? ''
      if (a.label !== undefined) {
        out.push({ kind: 'text', text: segLabel, at: { x: p2.x, y: p2.y - 4.0 }, fill: a.color ?? t.label, size: t.fontSize, align: 'middle', baseline: 'bottom' })
      }
    }
  }

  // Emphasis band: the highlighted datum's column, UNDER every series, so a
  // hover or a dispatched `highlight` reads on all of them at once.
  //
  // Two native-subset rules decide the shape here. The emitter coerces both
  // operands of a DIVISION (`Double(plot.w) / Double(nb)`) and a LOOP variable
  // (`band * Double(i)`), but not a plain int local in a multiplication — so
  // the width can be written inline while the offset goes through the engine's
  // own `countToDouble`. Swift has no implicit Int/Double promotion, so this
  // is a compile error rather than a style choice; `countToDouble` is O(index)
  // and runs once per frame only while something is highlighted.
  const emph: Emphasis = spec.emphasis ?? { highlight: -1, selected: [] }
  if (emph.highlight >= 0 && spec.horizontal !== true) {
    const xsE = spec.xValues ?? []
    const hi = emph.highlight
    if (xsE.length > emph.highlight) {
      const cx = xPx(l.xDomainUsed, plot, xsE[emph.highlight]!)
      out.push({ kind: 'rect', rect: { x: cx - 6.0, y: plot.y, w: 12.0, h: plot.h }, fill: withAlpha(t.axis, 0.14) })
    } else if (spec.categories.length > emph.highlight) {
      const nb = spec.categories.length
      const bandW = plot.w / nb
      out.push({ kind: 'rect', rect: { x: plot.x + bandW * countToDouble(hi), y: plot.y, w: bandW, h: plot.h }, fill: withAlpha(t.axis, 0.14) })
    }
  }

  // Stacked and grouped series are laid out TOGETHER — each needs to know the
  // others to place its bars — so they are drawn as a set before the
  // independent marks rather than one at a time in the loop below.
  // The flipped frame gets the SAME marks, through the horizontal twins.
  // Before this, `horizontal` simply filtered stacked and grouped series out:
  // the chart drew its axes and nothing else, with no warning — a population
  // pyramid or a ranked breakdown rendered as an empty box.
  const stackedAt = indicesOf(spec, 'stacked')
  const stackedSeries = stackedAt.map((k) => spec.series[k]!)
  if (stackedSeries.length > 0) {
    const stackSegs = spec.horizontal === true
      ? setLaidH(spec, 'stacked', plot, yDomain)
      : setLaid(spec, 'stacked', plot, yDomain)
    const fmtS = spec.yFormat ?? plain
    for (const seg of stackSegs) {
      const rS = growSegment(seg.rect, stackGrowLine(yDomain))
      const gS = seriesGradient(stackedSeries[seg.seriesIndex]!.gradient, plot)
      const cmdS = rectCmd(rS, stateFill(stackedSeries[seg.seriesIndex]!, seg.datumIndex, stackedSeries[seg.seriesIndex]!.color), stackedSeries[seg.seriesIndex]!.corners, gS.stops.length === 0 ? undefined : gS, stackedSeries[seg.seriesIndex]!.pattern)
      out.push(seg.datumIndex < rowKeys.length ? keyedBar(rowKeys[seg.datumIndex]!, growEdgeRect(seg.rect, yDomain, plot, spec.horizontal === true), cmdS) : cmdS)
      const lvlS = seriesEmphasisLevel(spec, stackedSeries[seg.seriesIndex]!, seg.datumIndex)
      if (lvlS > 0) out.push(emphasisOutline(rS, lvlS, t.label))
      // A stacked segment labels INSIDE itself: its value is the segment's
      // own, not the running total, and there is no outside edge to hang it
      // from that would not collide with the segment above.
      // A normalized stack prints the share, which is what it shows.
      const vS = raw.stackNormalize === true ? seg.value : printed(stackedAt[seg.seriesIndex]!, seg.datumIndex)
      if (stackedSeries[seg.seriesIndex]!.showValues === true && progress >= 1.0 && isFiniteValue(vS)) {
        const labS = valueLabel(fmtS(vS), { x: rS.x + rS.w / 2.0, y: rS.y + rS.h / 2.0 }, 'middle', 'middle', t)
        out.push(seg.datumIndex < rowKeys.length ? keyedLabel(rowKeys[seg.datumIndex]!, labS) : labS)
      }
    }
  }
  const groupedAt = indicesOf(spec, 'grouped')
  const groupedSeries = groupedAt.map((k) => spec.series[k]!)
  if (groupedSeries.length > 0) {
    const groupSegs = spec.horizontal === true
      ? setLaidH(spec, 'grouped', plot, yDomain)
      : setLaid(spec, 'grouped', plot, yDomain)
    const fmtG = spec.yFormat ?? plain
    for (const seg of groupSegs) {
      const rG = growSegment(seg.rect, barGrowLine(yDomain))
      const gG = seriesGradient(groupedSeries[seg.seriesIndex]!.gradient, plot)
      const cmdG = rectCmd(rG, stateFill(groupedSeries[seg.seriesIndex]!, seg.datumIndex, groupedSeries[seg.seriesIndex]!.color), groupedSeries[seg.seriesIndex]!.corners, gG.stops.length === 0 ? undefined : gG, groupedSeries[seg.seriesIndex]!.pattern)
      out.push(seg.datumIndex < rowKeys.length ? keyedBar(rowKeys[seg.datumIndex]!, growEdgeRect(seg.rect, yDomain, plot, spec.horizontal === true), cmdG) : cmdG)
      const lvlG = seriesEmphasisLevel(spec, groupedSeries[seg.seriesIndex]!, seg.datumIndex)
      if (lvlG > 0) out.push(emphasisOutline(rG, lvlG, t.label))
      // A grouped bar has a free outer edge, so it labels OUTSIDE like a
      // plain bar.
      const vG = printed(groupedAt[seg.seriesIndex]!, seg.datumIndex)
      if (groupedSeries[seg.seriesIndex]!.showValues === true && progress >= 1.0 && isFiniteValue(vG)) {
        const labG = barLabel(fmtG(vG), rG, growsToward(spec, groupedSeries[seg.seriesIndex]!, vG), spec.horizontal === true, t)
        out.push(seg.datumIndex < rowKeys.length ? keyedLabel(rowKeys[seg.datumIndex]!, labG) : labG)
      }
    }
  }

  // Stacked areas are laid out as a SET, like stacked bars: each band is
  // filled between the running total below it and its own top, so the
  // outline of the topmost series is the total.
  const areaAt = spec.horizontal === true ? [] : indicesOf(spec, 'stackedArea')
  const areaStack = areaAt.map((k) => spec.series[k]!)
  if (areaStack.length > 0) {
    const levels = levelsOf(areaStack)
    // A band with nothing below it fills to zero, held inside the axis (ECharts' `origin: 'auto'`).
    const origin = yDomain.min > 0.0 ? yDomain.min : yDomain.max < 0.0 ? yDomain.max : 0.0
    for (let k = 0; k < areaStack.length; k++) {
      const sA = areaStack[k]!
      const top = levels.tops[k]!
      const base = levels.bases[k]!
      const upper: Pt[] = []
      const lower: Pt[] = []
      for (let i = 0; i < top.length; i++) {
        const xAt = plot.x + (plot.w / Math.max(1.0, countToDouble(top.length))) * (countToDouble(i) + 0.5)
        const lo = isFiniteNumber(base[i]!) ? base[i]! : origin
        // A gap is a zero-height band: it sits on whatever it would have stacked on.
        const hiV = isFiniteNumber(top[i]!) ? top[i]! : k > 0 && isFiniteNumber(levels.tops[k - 1]![i]!) ? levels.tops[k - 1]![i]! : lo
        upper.push({ x: xAt, y: yPx(yDomain, plot, hiV) })
        lower.push({ x: xAt, y: yPx(yDomain, plot, isFiniteNumber(top[i]!) ? lo : hiV) })
      }
      if (upper.length > 1) {
        const poly: Pt[] = []
        for (const p of upper) poly.push(p)
        for (let i = lower.length - 1; i >= 0; i--) poly.push(lower[i]!)
        const gA = seriesGradient(sA.gradient, plot)
        out.push(polygonCmd(poly, sA.color, gA.stops.length === 0 ? undefined : gA, sA.pattern))
        // Like a stacked SEGMENT, a stacked band labels inside itself with
        // its OWN value — the running total is what the outline already
        // shows, and a label repeating it would say nothing per series.
        if (sA.showValues === true && progress >= 1.0) {
          const fmtA = spec.yFormat ?? plain
          for (let i = 0; i < upper.length; i++) {
            const v = printed(areaAt[k]!, i)
            if (!isFiniteValue(v)) continue
            const labA = valueLabel(fmtA(v), { x: upper[i]!.x, y: (upper[i]!.y + lower[i]!.y) / 2.0 }, 'middle', 'middle', t)
            out.push(i < rowKeys.length ? keyedLabel(rowKeys[i]!, labA) : labA)
          }
        }
      }
    }
  }

  // Direct labels, collected while the series draw and placed once every
  // series' last point is known, so they can be spread apart as a column.
  const endYs: Double[] = []
  const endTexts: string[] = []
  const endColors: string[] = []
  for (let sIdx = 0; sIdx < spec.series.length; sIdx++) {
    const s = spec.series[sIdx]!
    if (s.kind === 'stacked' || s.kind === 'grouped' || s.kind === 'stackedArea') continue
    // One helper rather than three call-site conditionals: line, area and
    // points must agree about placement, or an area fill drifts away from the
    // line it is meant to sit under.
    // Coalesced to a sentinel: an EMPTY array means "place by index", and a
    // non-optional binding is what Swift can use on both sides of the branch.
    const xs = spec.xValues ?? []
    // Each independent series scales against ITS axis — the whole point of a
    // dual-axis chart, and the line that decides it.
    const sDomain = seriesDomain(s, spec, yDomain, y2Domain)
    const place = (values: Double[]): Pt[] =>
      xs.length > 0
        ? layoutSeriesPointsAt(values, xs, plot, sDomain, l.xDomainUsed)
        : categoryPoints(values, plot, sDomain)

    // The curve shapes line AND area from the same densified points — an
    // area whose fill followed straight segments under a smoothed outline
    // would show slivers of background between the two.
    // Coalesced to identity: calling through the optional needs a lowering
    // Swift lacks, and "no curve" IS the identity curve.
    const curveFn = s.curve ?? ((q: Pt[]): Pt[] => q)
    // Resolved once per series: the ramp spans the plot, not the shape.
    const sGradAll = seriesGradient(s.gradient, plot)
    const sGrad = sGradAll.stops.length === 0 ? undefined : sGradAll

    if (spec.horizontal === true) {
      if (s.kind !== 'bars') continue
      const rects = barsLaidH(spec, sIdx, plot, yDomain)
      for (let ri = 0; ri < rects.length; ri++) {
        const r = rects[ri]!
        const grown = growRectH(r, barGrowLine(yDomain))
        const fillH = stateFill(s, ri, s.color)
        if (s.symbol === undefined) {
          /* v8 ignore next — `(s.values[ri] ?? 0.0)` is unreachable: `ri` indexes
             rects built FROM `s.values`, so the read is always in range. Native
             needs the unwrap; the web cannot reach it. */
          const cmdH = rectCmd(grown, fillH, s.corners ?? themeCorners(spec.theme.radius, growsToward(spec, s, s.values[ri] ?? 0.0), true), sGrad, s.pattern)
          out.push(ri < rowKeys.length ? keyedBar(rowKeys[ri]!, growEdgeRect(r, yDomain, plot, true), cmdH) : cmdH)
        } else {
          for (const c of pictorialCommands(pictorialBar(s, grown, true, fillH))) out.push(c)
        }
      }
      for (let i = 0; i < rects.length; i++) {
        const lvl = seriesEmphasisLevel(spec, s, i)
        if (lvl > 0) out.push(emphasisOutline(growRectH(rects[i]!, barGrowLine(yDomain)), lvl, t.label))
      }
      if (s.showValues === true && progress >= 1.0) {
        const fmt = spec.yFormat ?? plain
        for (let i = 0; i < rects.length; i++) {
          const r = rects[i]!
          const v = printed(sIdx, i)
          // A gap has no value to print.
          if (!isFiniteValue(v)) continue
          const labH = barLabel(fmt(v), r, growsToward(spec, s, v), true, t)
          out.push(i < rowKeys.length ? keyedLabel(rowKeys[i]!, labH) : labH)
        }
      }
      continue
    }

    if (s.kind === 'bars') {
      const rects = barsLaid(spec, sIdx, plot, sDomain)
      for (let ri = 0; ri < rects.length; ri++) {
        const r = rects[ri]!
        const grown = growRect(r, sDomain, barGrowLine(sDomain))
        const fillV = stateFill(s, ri, s.color)
        if (s.symbol === undefined) {
          /* v8 ignore next — `(s.values[ri] ?? 0.0)` is unreachable: `ri` indexes
             rects built FROM `s.values`, so the read is always in range. Native
             needs the unwrap; the web cannot reach it. */
          const cmdV = rectCmd(grown, fillV, s.corners ?? themeCorners(spec.theme.radius, growsToward(spec, s, s.values[ri] ?? 0.0), false), sGrad, s.pattern)
          out.push(ri < rowKeys.length ? keyedBar(rowKeys[ri]!, growEdgeRect(r, sDomain, plot, false), cmdV) : cmdV)
        } else {
          for (const c of pictorialCommands(pictorialBar(s, grown, false, fillV))) out.push(c)
        }
      }
      for (let i = 0; i < rects.length; i++) {
        const lvl = seriesEmphasisLevel(spec, s, i)
        if (lvl > 0) out.push(emphasisOutline(growRect(rects[i]!, sDomain, barGrowLine(sDomain)), lvl, t.label))
      }
      if (s.showValues === true && progress >= 1.0) {
        const fmt = spec.yFormat ?? plain
        for (let i = 0; i < rects.length; i++) {
          const r = rects[i]!
          const v = printed(sIdx, i)
          if (!isFiniteValue(v)) continue
          const labV = barLabel(fmt(v), r, growsToward(spec, s, v), false, t)
          out.push(i < rowKeys.length ? keyedLabel(rowKeys[i]!, labV) : labV)
        }
      }
    } else if (s.kind === 'waterfall') {
      // Floating bars from running total to running total, joined by a thin
      // dashed connector so the eye carries the level across each gap.
      const steps = waterfallLaid(spec, s.values, plot, sDomain)
      for (let si = 0; si < steps.length; si++) {
        const st = steps[si]!
        const fill = stateFill(s, st.datumIndex, st.value < 0.0 ? s.negativeColor ?? withAlpha(s.color, 0.55) : s.color)
        // Grows from its START level, not the axis zero: a step that begins
        // at 40 and adds 5 must rise from 40.
        const startY = yPx(sDomain, plot, st.start)
        const grownH = st.rect.h * progress
        const grown: Rect = progress >= 1.0 ? st.rect : { x: st.rect.x, y: st.value >= 0.0 ? startY - grownH : startY, w: st.rect.w, h: grownH }
        out.push(rectCmd(grown, fill, s.corners, sGrad, s.pattern))
        const lvlW = seriesEmphasisLevel(spec, s, st.datumIndex)
        if (lvlW > 0) out.push(emphasisOutline(grown, lvlW, t.label))
        if (si + 1 < steps.length && progress >= 1.0) {
          const next = steps[si + 1]!
          const level = yPx(sDomain, plot, st.end)
          out.push({ kind: 'line', from: { x: st.rect.x + st.rect.w, y: level }, to: { x: next.rect.x, y: level }, stroke: t.axis, width: 1.0, dash: [2.0, 2.0] })
        }
        if (s.showValues === true && progress >= 1.0) {
          const fmt = spec.yFormat ?? plain
          const v = printed(sIdx, st.datumIndex)
          const labW = barLabel(fmt(v), st.rect, growsToward(spec, s, v), false, t)
          out.push(st.datumIndex < rowKeys.length ? keyedLabel(rowKeys[st.datumIndex]!, labW) : labW)
        }
      }
    } else if (s.kind === 'line') {
      // A non-finite value is a GAP: the line breaks into runs rather than
      // drawing a zero.
      // A dense category line with the default curve reduces straight from its
      // values (identical output, no per-datum point objects); anything else
      // places, then reduces.
      const direct: Pt[] = s.curve === undefined && xs.length === 0 ? m4CategoryPoints(s.values, plot, sDomain, m4Density(spec)) : []
      const useDirect = direct.length > 0
      const runs: Pt[][] = useDirect ? [direct] : bridgeRuns(splitRuns(s.values, place), s.connectNulls === true)
      // Each run is a maximal stretch of finite values, so the rows it draws
      // are the next finite one onward: that is how a keyed run names them.
      const keyedLine = rowKeys.length === s.values.length && s.curve === undefined && s.connectNulls !== true
      let runFrom = 0
      for (const run of runs) {
        while (runFrom < s.values.length && !isFiniteValue(s.values[runFrom]!)) runFrom = runFrom + 1
        const runKeys: string[] = []
        if (keyedLine) {
          for (let k = 0; k < run.length; k++) {
            if (runFrom + k < rowKeys.length) runKeys.push(rowKeys[runFrom + k]!)
          }
        }
        runFrom = runFrom + run.length
        // M4: more points than pixel columns draw the same pixels from four per column.
        const pts = useDirect ? reveal(run) : m4Pixels(reveal(curveFn(run)), m4Density(spec))
        if (pts.length > 1) {
          // Keyed only when the drawn points ARE the run's rows, one to one
          // (M4 drops points, a curve adds them). The series label keys the
          // runs, so a point matches its row across a gap that opened or closed.
          const oneToOne = keyedLine && runKeys.length === pts.length
          out.push(oneToOne ? { kind: 'polyline', points: pts, pointKeys: runKeys, stroke: s.color, width: s.width, dash: s.dash, key: s.label } : { kind: 'polyline', points: pts, stroke: s.color, width: s.width, dash: s.dash })
        }
      }
      // A line shows its datum symbols only when asked (ECharts' showSymbol):
      // one symbol per finite datum, at the line's own radius, over the line.
      // Coalesced before use: Swift does not narrow `s.symbol` through the guard.
      const lineSymbol = s.symbol ?? 'circle'
      if (s.symbol !== undefined && progress >= 1.0) {
        const dots = place(s.values)
        for (let i = 0; i < dots.length; i++) {
          if (!isFiniteValue(s.values[i]!)) continue
          const d = dots[i]!
          out.push(symbolCommand({ x: d.x - s.radius, y: d.y - s.radius, w: s.radius * 2.0, h: s.radius * 2.0 }, lineSymbol, s.color))
        }
      }
    } else if (s.kind === 'band') {
      // A region between two value channels — a confidence interval, a
      // min/max range, a forecast cone. The polygon runs along the UPPER
      // bound and back along the LOWER one, so the two edges are the data
      // rather than the plot floor an `area` closes to.
      //
      // Gap handling is deliberately joint: a datum is part of the band only
      // when BOTH bounds are finite, because half a bound is not a region.
      const lows = s.values2 ?? []
      const paired: Double[] = []
      const loRun: Double[] = []
      for (let i = 0; i < s.values.length; i++) {
        const lo = i < lows.length ? lows[i]! : NaN
        const valid = isFiniteValue(s.values[i]!) && isFiniteValue(lo)
        paired.push(valid ? s.values[i]! : NaN)
        loRun.push(valid ? lo : NaN)
      }
      // Both boundaries have the SAME gap mask, so their runs correspond by
      // index, including singletons. Resolve them once: scanning the whole
      // lower channel per region both costs O(rows * regions) and closes
      // every later region against the first region's lower edge.
      const upperRuns = splitRuns(paired, place)
      const lowerRuns = splitRuns(loRun, place)
      for (let r = 0; r < upperRuns.length; r++) {
        const upper = reveal(curveFn(upperRuns[r]!))
        if (upper.length < 2) continue
        // The lower edge is placed through the SAME pipeline (curve, reveal)
        // so a smoothed band's two edges cannot drift apart.
        const lower = reveal(curveFn(lowerRuns[r]!))
        const poly: Pt[] = []
        for (const p of upper) poly.push(p)
        for (let i = lower.length - 1; i >= 0; i--) poly.push(lower[i]!)
        // Translucent by default, like `area`: a band is drawn UNDER the lines
        // it frames (a Bollinger envelope under its price), and an opaque fill
        // in a palette colour hid them. `areaOpacity` sets it.
        const bandFill = withAlpha(s.color, s.areaOpacity ?? AREA_MARK_OPACITY)
        if (poly.length > 2) out.push(polygonCmd(poly, bandFill, sGrad, s.pattern))
      }
    } else if (s.kind === 'area') {
      // Gap-splitting (a non-finite value breaks the fill into runs, same
      // as the line branch above) combined with gradient fill support — two
      // independent fixes to this branch that landed as separate PRs.
      for (const run of bridgeRuns(splitRuns(s.values, place), s.connectNulls === true)) {
        const pts = reveal(curveFn(run))
        if (pts.length > 1) {
          const poly: Pt[] = []
          for (const p of pts) poly.push(p)
          // Close down to the baseline so the fill is a band under the line
          // rather than a polygon between the first and last data points.
          // The baseline is the domain's minimum.
          const baseY = yPx(sDomain, plot, sDomain.min)
          poly.push({ x: pts[pts.length - 1]!.x, y: baseY })
          poly.push({ x: pts[0]!.x, y: baseY })
          // Translucent by default, so the grid and anything drawn under the
          // area stay visible: an opaque fill in a palette colour covered the
          // plot. `areaOpacity` sets it.
          out.push(polygonCmd(poly, withAlpha(s.color, s.areaOpacity ?? AREA_MARK_OPACITY), sGrad, s.pattern))
        }
      }
    } else {
      const pts = place(s.values)
      const radii = s.radii ?? []
      for (let i = 0; i < pts.length; i++) {
        // A gap draws no dot.
        if (!isFiniteValue(s.values[i]!)) continue
        const fullR = radii.length > 0 ? radii[i] ?? s.radius : s.radius
        if (s.effect === true) {
          // Two translucent halos under the dot — the ripple, frozen at a frame.
          out.push({ kind: 'circle', center: pts[i]!, radius: fullR * 2.6 * progress, fill: withAlpha(s.color, 0.12) })
          out.push({ kind: 'circle', center: pts[i]!, radius: fullR * 1.7 * progress, fill: withAlpha(s.color, 0.25) })
        }
        const lvlP = seriesEmphasisLevel(spec, s, i)
        if (lvlP > 0) {
          // A halo UNDER the dot: emphasis that never hides the value.
          out.push({ kind: 'circle', center: pts[i]!, radius: fullR * progress + (lvlP === 2 ? 4.0 : 3.0), fill: withAlpha(t.label, 0.35) })
        }
        // The datum symbol: a circle unless the series names another shape.
        const r = fullR * progress
        const pointSymbol = s.symbol ?? 'circle'
        const fillP = stateFill(s, i, s.color)
        if (pointSymbol === 'circle') {
          out.push({ kind: 'circle', center: pts[i]!, radius: r, fill: fillP })
        } else {
          out.push(symbolCommand({ x: pts[i]!.x - r, y: pts[i]!.y - r, w: r * 2.0, h: r * 2.0 }, pointSymbol, fillP))
        }
      }
    }

    // `showValues` on the POINT-LIKE kinds: a label above each datum.
    //
    // Bars have carried this since the beginning; line, area and points
    // silently ignored it, which read as "the option does not apply" and was
    // really "nobody wrote the branch" — labelling the points of a line is as
    // ordinary a request as labelling bars. Bars keep their own placement
    // (below a negative bar, above a positive one, measured from the rect);
    // here the anchor is the placed point itself.
    //
    // `band` joins them for the same reason, one kind later: it takes
    // `MarkOptions`, so it ACCEPTS `showValues`, and drew nothing. It needs no
    // special anchor — a band's `values` IS its high edge, so the shared point
    // placement lands the label on the boundary the reader points at. Only the
    // high edge is labelled: one label per datum, on the line the mark is
    // anchored to. (`stackedArea` was already covered by the stacked path.)
    if (
      s.showValues === true &&
      progress >= 1.0 &&
      (s.kind === 'line' || s.kind === 'area' || s.kind === 'points' || s.kind === 'band')
    ) {
      const fmtP = spec.yFormat ?? plain
      const labelPts = place(s.values)
      for (let i = 0; i < labelPts.length; i++) {
        const v = printed(sIdx, i)
        // A gap has no value to print — same rule as the bars. The label sits
        // above the point, clear of a dot of the series' own radius.
        if (!isFiniteValue(v)) continue
        const labP = valueLabel(fmtP(v), { x: labelPts[i]!.x, y: labelPts[i]!.y - (s.radius + 5.0) }, 'middle', 'bottom', t)
        out.push(i < rowKeys.length ? keyedLabel(rowKeys[i]!, labP) : labP)
      }
    }

    if (hasEndLabel(spec, s) && progress >= 1.0) {
      const endPts = place(s.values)
      let last = -1
      for (let i = 0; i < endPts.length; i++) if (isFiniteValue(s.values[i]!)) last = i
      if (last >= 0) {
        endYs.push(endPts[last]!.y)
        endTexts.push(s.label)
        endColors.push(s.color)
      }
    }

    // Error bars: a whisker through each datum's centre from its low bound
    // to its high one, capped, once the entrance has settled — a whisker
    // growing with its bar would misstate the bounds along the way. Bars
    // centre on their rects, the point-like kinds on their placed points.
    const eLow = s.errLow ?? []
    const eHigh = s.errHigh ?? []
    if (eLow.length > 0 && eHigh.length > 0 && progress >= 1.0 && s.kind !== 'waterfall') {
      const centres: Double[] = []
      if (s.kind === 'bars') {
        for (const r of barsLaid(spec, sIdx, plot, sDomain)) centres.push(r.x + r.w / 2.0)
      } else {
        for (const p of place(s.values)) centres.push(p.x)
      }
      const cap = 4.0
      for (let i = 0; i < centres.length; i++) {
        // Bounds-checked rather than coalesced: a Swift array subscript is
        // never optional, so `?? ` there is a warning and a dead branch.
        const lo = i < eLow.length ? eLow[i]! : NaN
        const hi = i < eHigh.length ? eHigh[i]! : NaN
        if (!isFiniteValue(lo) || !isFiniteValue(hi)) continue
        const cx = centres[i]!
        const yLo = yPx(sDomain, plot, lo)
        const yHi = yPx(sDomain, plot, hi)
        out.push({ kind: 'line', from: { x: cx, y: yLo }, to: { x: cx, y: yHi }, stroke: t.text, width: 1.0 })
        out.push({ kind: 'line', from: { x: cx - cap, y: yLo }, to: { x: cx + cap, y: yLo }, stroke: t.text, width: 1.0 })
        out.push({ kind: 'line', from: { x: cx - cap, y: yHi }, to: { x: cx + cap, y: yHi }, stroke: t.text, width: 1.0 })
      }
    }
  }


  if (endYs.length > 0) {
    const spread = spreadLabels(endYs, t.fontSize + 2.0, plot.y + t.fontSize / 2.0, plot.y + plot.h - t.fontSize / 2.0)
    for (let i = 0; i < spread.length; i++) {
      out.push({ kind: 'text', text: endTexts[i]!, at: { x: plot.x + plot.w + END_LABEL_GAP, y: spread[i]! }, fill: endColors[i]!, size: t.fontSize, align: 'start', baseline: 'middle' })
    }
  }

  // Point markers draw OVER the series (painter's order — a marker buried
  // under an area fill marks nothing) and UNDER the axis labels.
  const markers = spec.markers ?? []
  for (const m of markers) {
    const rawSeriesIndex = m.seriesIndex ?? 0.0
    const s = spec.series[Math.floor(rawSeriesIndex)]
    if (s === undefined) continue
    const n = s.values.length
    if (n === 0) continue
    let idx = -1
    if (m.at === 'max') {
      idx = 0
      for (let i = 1; i < n; i++) if (s.values[i]! > s.values[idx]!) idx = i
    } else if (m.at === 'min') {
      idx = 0
      for (let i = 1; i < n; i++) if (s.values[i]! < s.values[idx]!) idx = i
    } else if (m.at === 'average') {
      // ECharts places an `average` markPoint on the datum NEAREST the mean
      // (`indicesOfNearest`), not at the mean itself — the mean is rarely a
      // point the series drew.
      let sum = 0.0
      for (let i = 0; i < n; i++) sum = sum + s.values[i]!
      const mean = sum / n
      idx = 0
      for (let i = 1; i < n; i++) if (Math.abs(s.values[i]! - mean) < Math.abs(s.values[idx]! - mean)) idx = i
    } else {
      const rawAt = m.atIndex ?? -1.0
      if (m.atIndex !== undefined) {
        // Floor AND clamp in one int-typed scan. The direct forms both fall
        // outside the native subset's Int/Double rules: Math.floor assigns a
        // Double into the Int the argmax branches established, and a
        // rawAt-greater-than-n-minus-one clamp mixes an Int length into
        // Double arithmetic. The scan stops at the last j at-or-below rawAt
        // (the floor), never exceeds n-1 (the high clamp), and the fallback
        // is the low clamp. O(n) over a series the render already walks.
        // jf mirrors j as a Double: Swift rejects an Int-loop-var compared
        // against a Double, and Double-vs-Double is clean on both targets.
        let jf = 0.0
        for (let j = 0; j < n; j++) {
          if (jf <= rawAt) idx = j
          jf = jf + 1.0
        }
        if (idx < 0) idx = 0
      }
    }
    if (idx < 0) continue
    const mDomain = seriesDomain(s, spec, yDomain, y2Domain)
    const xsM = spec.xValues ?? []
    // The anchor is whatever the mark's own geometry put there. Markers used
    // to skip the flipped frame and the set-laid-out kinds entirely — a
    // silent no-op on three shapes, while annotations drew on all of them.
    //
    //   * stacked / grouped: the TOP CENTRE of that series' own segment, so
    //     the marker sits on the piece it names rather than at the raw value,
    //     which is not where a stacked datum is drawn at all.
    //   * horizontal: the band-centred placement the flipped bars use.
    const segMarker = markerAnchor(spec, rawSeriesIndex, idx, plot, yDomain)
    const p =
      segMarker.length > 0
        ? segMarker[0]
        : spec.horizontal === true
          ? layoutSeriesPointsH(s.values, plot, mDomain)[idx]
          : xsM.length > 0
            ? layoutSeriesPointsAt(s.values, xsM, plot, mDomain, l.xDomainUsed)[idx]
            : categoryPoints(s.values, plot, mDomain)[idx]
    if (p === undefined) continue
    const mColor = m.color ?? s.color
    out.push({ kind: 'circle', center: p, radius: (m.radius ?? 4.0) * progress, fill: mColor })
    const mLabel = m.label ?? ''
    if (m.label !== undefined && progress >= 1.0) {
      out.push({
        kind: 'text',
        text: mLabel,
        at: { x: p.x, y: p.y - (m.radius ?? 4.0) - 4.0 },
        fill: mColor,
        size: t.fontSize,
        align: 'middle',
        baseline: 'bottom',
      })
    }
  }

  // The anchors hold in BOTH frames: y-side labels sit left of the plot,
  // x-side labels below it — only what the ticks CONTAIN differs (categories
  // vs values in the horizontal frame).
  // Tick labels 6px off their axis: the y side's end-aligned left of it, the
  // x side's under it.
  for (let ti = 0; ti < l.yTicks.length; ti++) {
    const tick = l.yTicks[ti]!
    // The horizontal frame's category labels thin like x labels do.
    if (l.yLabelEvery > 1 && ti % l.yLabelEvery !== 0) continue
    out.push({ kind: 'text', text: tick.label, at: { x: yAxisX - 6.0, y: tick.pos }, fill: t.label, size: t.fontSize, align: 'end', baseline: 'middle' })
  }
  for (const tick of l.y2Ticks) {
    out.push({ kind: 'text', text: tick.label, at: { x: plot.x + plot.w + 6.0, y: tick.pos }, fill: t.label, size: t.fontSize, align: 'start', baseline: 'middle' })
  }
  const xLabelY = xAxisY + 6.0
  for (let ti = 0; ti < l.xTicks.length; ti++) {
    const tick = l.xTicks[ti]!
    if (l.xLabelEvery > 1 && ti % l.xLabelEvery !== 0) continue
    if (l.xLabelRotate !== 0.0) {
      // Slanted: the label's END sits at the tick and the text hangs
      // down-left along the rotation, which is where the gutter made room.
      out.push({ kind: 'text', text: tick.label, at: { x: tick.pos, y: xLabelY }, fill: t.label, size: t.fontSize, align: 'end', baseline: 'middle', rotate: l.xLabelRotate })
    } else {
      out.push({ kind: 'text', text: tick.label, at: { x: tick.pos, y: xLabelY }, fill: t.label, size: t.fontSize, align: 'middle', baseline: 'top' })
    }
  }

  // Axis titles sit in the line the layout reserved outside the tick
  // labels: the x title centred under the plot, the y titles rotated to run
  // along their axes.
  const xTitle = spec.xTitle ?? ''
  if (xTitle !== '' && spec.showXAxis) {
    out.push({ kind: 'text', text: xTitle, at: { x: plot.x + plot.w / 2.0, y: spec.height - 2.0 }, fill: t.label, size: t.fontSize, align: 'middle', baseline: 'bottom' })
  }
  const yTitle = spec.yTitle ?? ''
  if (yTitle !== '' && spec.showYAxis) {
    out.push({ kind: 'text', text: yTitle, at: { x: t.fontSize * 0.9, y: plot.y + plot.h / 2.0 }, fill: t.label, size: t.fontSize, align: 'middle', baseline: 'middle', rotate: -90.0 })
  }
  const y2Title = spec.y2Title ?? ''
  if (y2Title !== '' && useY2 && spec.showYAxis) {
    out.push({ kind: 'text', text: y2Title, at: { x: spec.width - t.fontSize * 0.9, y: plot.y + plot.h / 2.0 }, fill: t.label, size: t.fontSize, align: 'middle', baseline: 'middle', rotate: 90.0 })
  }

  return out
}

/**
 * Split a series into runs of finite values, each already placed. A run is
 * the piece of a line between two gaps; placing the WHOLE series first keeps
 * every point at the x it would have had, so a gap removes a segment without
 * shifting its neighbours.
 */
/**
 * `connectNulls`: the runs a gap split apart, joined into one. Absent or off, the
 * runs come back untouched, so a series that does not ask draws as it always did.
 */
function bridgeRuns(runs: Pt[][], connect: boolean): Pt[][] {
  if (!connect || runs.length < 2) return runs
  const all: Pt[] = []
  for (const run of runs) for (const p of run) all.push(p)

  return [all]
}

/** A grid line at each tick: vertical (at the tick's x) or horizontal (at its y), across the plot. */
function tickLines(ticks: Tick[], vertical: boolean, plot: Rect, stroke: string, width: Double): DrawCmd[] {
  const out: DrawCmd[] = []
  for (const tick of ticks) {
    out.push(vertical ? { kind: 'line', from: { x: tick.pos, y: plot.y }, to: { x: tick.pos, y: plot.y + plot.h }, stroke, width } : { kind: 'line', from: { x: plot.x, y: tick.pos }, to: { x: plot.x + plot.w, y: tick.pos }, stroke, width })
  }

  return out
}

/** `n - 1` thin lines between each pair of consecutive major ticks, at equal steps of the pixel distance between them. */
function minorLines(ticks: Tick[], n: Double, vertical: boolean, plot: Rect, stroke: string): DrawCmd[] {
  const mid: Tick[] = []
  const parts = Math.floor(n)
  for (let i = 1; i < ticks.length; i++) {
    const a = ticks[i - 1]!
    const b = ticks[i]!
    let k = 1.0
    while (k < parts) {
      mid.push({ value: 0.0, pos: a.pos + ((b.pos - a.pos) * k) / parts, label: '' })
      k = k + 1.0
    }
  }

  return tickLines(mid, vertical, plot, stroke, 0.5)
}

function splitRuns(values: Double[], place: (values: Double[]) => Pt[]): Pt[][] {
  const runs: Pt[][] = []
  let hasGap = false
  for (const v of values) if (!isFiniteValue(v)) hasGap = true
  if (!hasGap) {
    runs.push(place(values))
    return runs
  }
  // Placement needs finite inputs: substitute zero, then drop those points
  // out of the runs — their x positions are still the right ones.
  const filled: Double[] = []
  for (const v of values) filled.push(isFiniteValue(v) ? v : 0.0)
  const pts = place(filled)
  // Track each run by its start index rather than re-assigning a fresh array
  // (a reassigned array binding has no native lowering).
  let runStart = -1
  for (let i = 0; i < pts.length; i++) {
    if (isFiniteValue(values[i]!)) {
      if (runStart < 0) runStart = i
    } else if (runStart >= 0) {
      const run: Pt[] = []
      for (let j = runStart; j < i; j++) run.push(pts[j]!)
      runs.push(run)
      runStart = -1
    }
  }
  if (runStart >= 0) {
    const run: Pt[] = []
    for (let j = runStart; j < pts.length; j++) run.push(pts[j]!)
    runs.push(run)
  }

  return runs
}

/** One symbol filling `cell` — rect, circle, diamond, or triangle. */
function symbolCommand(cell: Rect, symbol: 'rect' | 'circle' | 'diamond' | 'triangle', fill: string): DrawCmd {
  if (symbol === 'circle') {
    const r = (cell.w < cell.h ? cell.w : cell.h) / 2.0
    return { kind: 'circle', center: { x: cell.x + cell.w / 2.0, y: cell.y + cell.h / 2.0 }, radius: r, fill }
  }
  if (symbol === 'diamond') {
    return {
      kind: 'polygon',
      points: [
        { x: cell.x + cell.w / 2.0, y: cell.y },
        { x: cell.x + cell.w, y: cell.y + cell.h / 2.0 },
        { x: cell.x + cell.w / 2.0, y: cell.y + cell.h },
        { x: cell.x, y: cell.y + cell.h / 2.0 },
      ],
      fill,
    }
  }
  if (symbol === 'triangle') {
    return {
      kind: 'polygon',
      points: [
        { x: cell.x + cell.w / 2.0, y: cell.y },
        { x: cell.x + cell.w, y: cell.y + cell.h },
        { x: cell.x, y: cell.y + cell.h },
      ],
      fill,
    }
  }

  return { kind: 'rect', rect: cell, fill }
}

/** A series' pictorial keys for one laid-out bar. The bounding run scales linearly with the datum. */
function pictorialBar(s: Series, bar: Rect, horizontal: boolean, fill: string): PictorialBar {
  /* v8 ignore next — unreachable: `pictorialBar` is only called from the `else` of
     `s.symbol === undefined`, so the symbol is always set here. Native unwrap. */
  return { bar, horizontal, symbol: s.symbol ?? 'rect', repeat: s.symbolRepeat === true, fill }
}

/** Bar rects for a series index — what a hit test runs against. */
export function barsFor(spec: ChartSpec, index: number, measure: MeasureText): Rect[] {
  return barsForIn(spec, index, layoutChart(spec, measure).plot)
}

/** `barsFor` over a plot rect the caller already laid out. */
export function barsForIn(raw: ChartSpec, index: number, plot: Rect): Rect[] {
  const spec = geometrySpec(raw)
  const s = spec.series[index]
  if (s === undefined) return []
  // A stacked or grouped series' own segments, index-aligned with its values
  // (a datum with no segment — a gap, a non-positive stack value — gets an
  // empty rect nothing can land in).
  if (s.kind === 'stacked' || s.kind === 'grouped') {
    const idx = indicesOf(spec, s.kind)
    let local = -1
    for (let q = 0; q < idx.length; q++) if (idx[q] === index) local = q
    const rects: Rect[] = []
    for (let i = 0; i < s.values.length; i++) rects.push({ x: 0.0, y: 0.0, w: -1.0, h: -1.0 })
    // Each frame's own layout — the horizontal one counts its bands along y.
    const segs = spec.horizontal === true ? setLaidH(spec, s.kind, plot, resolveYDomain(spec)) : setLaid(spec, s.kind, plot, resolveYDomain(spec))
    for (const seg of segs) if (seg.seriesIndex === local && seg.datumIndex < rects.length) rects[seg.datumIndex] = seg.rect

    return rects
  }
  if (s.kind !== 'bars' && s.kind !== 'waterfall') return []
  // The hit rects must come from the SAME domain the bars were drawn with,
  // or a right-axis bar reports hits where the left-axis geometry would be.
  const dom = seriesDomain(s, spec, resolveYDomain(spec), resolveY2Domain(spec))
  if (s.kind === 'waterfall') {
    // Index-aligned with the values: a gap's slot is an empty rect nothing
    // can land in, so the datum index a hit reports stays the row's.
    const rects: Rect[] = []
    for (let i = 0; i < s.values.length; i++) rects.push({ x: 0.0, y: 0.0, w: -1.0, h: -1.0 })
    for (const st of waterfallLaid(spec, s.values, plot, dom)) rects[st.datumIndex] = st.rect

    return rects
  }

  return spec.horizontal === true ? barsLaidH(spec, index, plot, dom) : barsLaid(spec, index, plot, dom)
}

/**
 * The datum index under a point for the STACKED and GROUPED bar sets, or -1.
 *
 * `barsFor` answers only for `kind === 'bars'`, because a plain bar series is
 * laid out on its own. Stacked and grouped series are laid out TOGETHER — each
 * needs the others to place its bars — so they cannot be asked one series at a
 * time, which is why the host's hit test skipped them entirely and every click
 * on a stacked or grouped chart reported a miss. They draw real rects, and
 * `onSelect`'s contract is "the datum index when a bar is tapped".
 *
 * The segment carries both indices; the DATUM index is returned, matching what
 * a plain bar series reports and what the tooltip renders. Which SERIES a
 * segment belongs to is not expressible through a single-index callback, so it
 * is deliberately not surfaced here rather than guessed at.
 */
export function stackedHitAt(
  spec: ChartSpec,
  measure: MeasureText,
  px: Double,
  py: Double,
): number {
  return stackedHitIn(spec, layoutChart(spec, measure).plot, px, py)
}

/** `stackedHitAt` over a plot rect the caller already laid out. */
/**
 * Where a marker sits on a SET-laid-out series (`stacked` / `grouped`).
 *
 * Addressed by SERIES INDEX, and returning a 0- or 1-element list rather than
 * an optional. Both are the engine's native subset speaking, and both were
 * found by the generator rather than by review: an optional return lowers to
 * nothing, and comparing two `Series` with `===` cannot lower at all, because
 * a Series is a STRUCT on Swift and Kotlin — there is no identity to compare.
 * Everything here is index arithmetic for that reason.
 *
 * The anchor matters because a stacked datum is NOT drawn at its raw value:
 * it is drawn at its running total, in a segment whose x is a band centre.
 * Putting a marker through the point-like placement would land it where the
 * data never appears, which is why markers used to skip these kinds outright
 * rather than land in the wrong place. Reading the segment back from the same
 * layout the paint used is what makes the anchor honest.
 */
export function markerAnchor(spec: ChartSpec, seriesIdx: Double, idx: number, plot: Rect, yDomain: Domain): Pt[] {
  const out: Pt[] = []
  // `seriesIdx` stays a DOUBLE and is matched by a Double counter rather than
  // used as a subscript: the caller has it as `Math.floor(...)`, which lowers
  // to a Swift `Double`, and handing that to an Int parameter is the same
  // Int/Double slip the argmax branches above already document. Scanning
  // costs one pass over a series list the render is walking anyway.
  let kind = ''
  let f = 0.0
  for (const q of spec.series) {
    if (f === seriesIdx) kind = q.kind
    f = f + 1.0
  }
  if (kind !== 'stacked' && kind !== 'grouped') return out
  // Which of the same-kind peers this series is — counted by position, since
  // the peers list is what the joint layout is built from.
  let which = -1
  let seen = 0
  let g = 0.0
  for (const q of spec.series) {
    if (q.kind === kind) {
      if (g === seriesIdx) which = seen
      seen = seen + 1
    }
    g = g + 1.0
  }
  const flipped = spec.horizontal === true
  const segs =
    kind === 'stacked'
      ? flipped
        ? setLaidH(spec, 'stacked', plot, yDomain)
        : setLaid(spec, 'stacked', plot, yDomain)
      : flipped
        ? setLaidH(spec, 'grouped', plot, yDomain)
        : setLaid(spec, 'grouped', plot, yDomain)
  for (const seg of segs) {
    if (seg.seriesIndex !== which) continue
    if (seg.datumIndex !== idx) continue
    // The FAR edge of the segment, centred on its other axis — the top of a
    // vertical bar, the right end of a horizontal one.
    if (flipped) out.push({ x: seg.rect.x + seg.rect.w, y: seg.rect.y + seg.rect.h / 2.0 })
    else out.push({ x: seg.rect.x + seg.rect.w / 2.0, y: seg.rect.y })
  }

  return out
}

export function stackedHitIn(raw: ChartSpec, plot: Rect, px: Double, py: Double): number {
  const spec = geometrySpec(raw)
  const yDomain = resolveYDomain(spec)
  // The hit reads the SAME layout the paint used, per orientation. It used to
  // bail on the horizontal frame — correct while nothing was drawn there, and
  // a silently dead tap the moment something was.
  const flipped = raw.horizontal === true
  for (const kind of ['stacked', 'grouped'] as const) {
    const series = spec.series.filter((s) => s.kind === kind)
    if (series.length === 0) continue
    const segs =
      kind === 'stacked'
        ? flipped
          ? setLaidH(spec, 'stacked', plot, yDomain)
          : setLaid(spec, 'stacked', plot, yDomain)
        : flipped
          ? setLaidH(spec, 'grouped', plot, yDomain)
          : setLaid(spec, 'grouped', plot, yDomain)
    for (const seg of segs) {
      const r = seg.rect
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return seg.datumIndex
    }
  }

  return -1
}
