---
title: Charts
description: "@pyreon/charts — charts on Pyreon's own engine: marks as JSX children, typed channels, canvas and SVG, and the same chart on iOS and Android."
---

<ProductPitch id="charts" />

<LiveDemo id="charts" />

`@pyreon/charts` is Pyreon's **own chart engine**. You write `<Chart>` with your
rows and put marks inside it as children. Channels are field names, typed
against the row, so a typo is a compile error when the chart and its marks
know the row type (`<Chart<Row>>`, and `const RowBar = Bar<Row>` declared once
for the marks). Axes, palette, tooltip, an
accessible data table and a spoken description come without configuration.

It has zero runtime dependencies: geometry is computed in pure TypeScript into
a flat draw list, which a small canvas host paints in the browser, a pure string
builder serializes on the server, and the Swift and Kotlin runtimes draw
natively (the geometry is generated into them). Every mark and chart family is
an imported binding, so an unused family (pie, radar, candlestick, heatmap, …)
tree-shakes out of your bundle like any unused function.
The family marks follow the same rule: `<Arc>`, `<Stage>`, `<Cell>` and
`<Candle>` each carry their own renderer, so a `<Chart>` with only cartesian
marks never includes the pie, funnel, heatmap or candlestick code. A CI import
budget locks it.

The package has three entries:

| Entry | For |
| --- | --- |
| `@pyreon/charts` | `<Chart>`, its marks, the family components, formatters, theme and linking. The stable surface. |
| `@pyreon/charts/svg` | `chartToSvg` and every `*ToSvg`: charts as SVG strings with no DOM, for SSR and export. Imported on a server, it also makes every `<Chart>` and every family chart (`<GaugeChart>`, `<TreemapChart>`, `<SankeyChart>`, …) ship its first frame as SVG in the SSR / SSG HTML. |
| `@pyreon/charts/engine` | Every layout, hit test and draw-list builder, and the array form `<PlotChart marks>`. Not covered by the stability promise. |

<PackageBadge name="@pyreon/charts" href="/docs/charts" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/charts
```

```bash [bun]
bun add @pyreon/charts
```

```bash [pnpm]
pnpm add @pyreon/charts
```

```bash [yarn]
yarn add @pyreon/charts
```

:::

## Quick start

```tsx
// @check
import { Axis, Bar, Legend, Line, Chart, Tooltip, currency } from '@pyreon/charts'

type Row = { month: string; revenue: number; target: number }
const rows: Row[] = [
  { month: 'Jan', revenue: 3200, target: 3000 },
  { month: 'Feb', revenue: 4100, target: 3400 },
  { month: 'Mar', revenue: 3800, target: 3800 },
]

export const Revenue = () => (
  <Chart<Row> data={rows} x="month" title="Monthly revenue vs target" showTitle>
    <Bar y="revenue" label="Revenue" />
    <Line y="target" label="Target" />
    <Axis y format={currency('$')} />
    <Tooltip />
    <Legend />
  </Chart>
)
```

That is the whole grammar: **channels are field names** (`y="revenue"` is
typed against `Row`; an accessor `y={(d) => d.revenue}` works too), **marks are
children** (they draw in order, so an `<Area>` under a `<Line>` under `<Dot>`
is three lines of JSX), and the tooltip, legend, axes, zoom and reference
lines are **declared as data** beside the marks they apply to. A `<Show>`
around a mark adds and removes its series like any other Pyreon child.

| Child | Declares |
| --- | --- |
| `<Bar y stack? group? />` `<Line y />` `<Area y />` `<Dot y r? />` | The marks. `stack` / `group` combine bars; `r` turns dots into area-mapped bubbles. |
| `<Rule y label? />` `<Rule from to />` `<Rule x />` | A reference line (horizontal, or vertical at a continuous x) or band. |
| `<Label text at? series? />` | A datum-anchored label: at the series' `max` / `min`, or at an index. |
| `<Axis y format domain ticks />` `<Axis x time hidden ticks />` `<Axis y2 … />` | Axis formatting and domains. Tick density follows the chart's size — about one value tick per 40px of height, one x tick per 80px of width — and the domain is rounded to the same step, so the axis always ends on a label. `ticks={n}` pins the target. |
| `<Tooltip crosshair? format? />` | The pointer tooltip. |
| `<Legend toggle? maxRows? direct? />` | The legend (click toggles series). `direct` labels each line at its last point instead, in the series colour, nudging labels apart when they collide. |
| `<Zoom inside? navigator? presets? link? brush? window? lock? />` | Pinch/wheel zoom and drag pan, the slider strip, preset buttons, cross-chart linking, the range brush. `window={{ start, end }}` (fractions) is the opening view; `lock` pins its span. |
| `<Toolbox saveAsImage? restore? magicType? dataZoom? dataView? brush? />` | The tool strip: save as SVG or PNG, restore, switch line and bar or stacked and tiled, a box-select zoom, a data table view, the area brushes. |

The interaction children carry their own code: a chart without `<Zoom>` does
not bundle the navigator, the presets or the range brush, and one without
`<Toolbox>` does not bundle the tool strip or the SVG serializer, and one
without an indicator mark does not bundle the indicator arithmetic. CI import
budgets lock the size of a `<Chart>` with one `<Line>` and of a pie through
`<Arc>`; see [Benchmarks](/docs/benchmarks) for current measurements.

`<Chart by="id">` gives rows an identity for update animation, like `<For by>`, with D3's data join: a surviving row slides from its old slot to its new one, a new row grows in from the zero line in its slot, and a removed row shrinks out in its old slot. That holds for bars, lines, stacked and grouped bars, in a vertical or horizontal frame, on a log scale and on either axis of a dual-axis chart, and every frame of the morph is drawn with the same geometry and styling the finished chart uses. Areas, bands, waterfalls, scatter and numeric-x charts tween each row from its own previous value, as does an update that changes a series' kind or the orientation. Without `by` rows are matched by position, so a sliding window (drop the oldest, append the newest) animates every bar toward its neighbour's value. On iOS and Android `by` lowers to the spec's `rowKeys`: the engine tags each bar with its row key and the edge it grows from, and the native canvas matches those commands by key, so bars (plain, stacked, grouped, horizontal) slide, grow in and shrink out exactly as on the web, and a line whose points are its rows moves its points by key.

`<Chart color="region">` switches to **long format**: every `y` mark becomes
one series per distinct `region`, categories come from `x`, a missing
(category, series) pair is a gap, and bars group side by side unless `stack`.

The **family marks** make the same grammar cover the row-array families — one
family per plot, and `<Chart>` renders that family's host instead of the
cartesian plot:

| Family mark | Renders | Channels |
| --- | --- | --- |
| `<Arc value label color? innerRadius? />` | A pie (`innerRadius={0}`) or donut. | one slice per row |
| `<Stage value label color? sort? gap? />` | A funnel, descending by default. | one stage per row |
| `<Cell x y value colors? gap? visualMap? />` | A heatmap; duplicate `(x, y)` cells sum. `visualMap` adds a continuous legend over the data's extent in the theme ramp; `visualMap({ domain })` pins it. | one observation per row |
| `<Candle open high low close upColor? downColor? />` | A candlestick; the plot's `x` labels each period. | one period per row |

```tsx
// @check
import { Arc, Legend, Chart, Tooltip } from '@pyreon/charts'

type Share = { browser: string; pct: number }
const share: Share[] = [
  { browser: 'Chrome', pct: 65 },
  { browser: 'Safari', pct: 19 },
  { browser: 'Firefox', pct: 8 },
]

export const BrowserShare = () => (
  <Chart<Share> data={share} title="Browser share" showTitle>
    <Arc value="pct" label="browser" innerRadius={0.6} />
    <Tooltip />
    <Legend />
  </Chart>
)
```

`<Tooltip>`, `<Legend>` and `<Axis y format>` apply to a family host too, and
`<Zoom window lock>` opens a `<Candle>` chart's navigator on that window. Any
other cartesian mark or `<Zoom>` prop beside a family mark is reported and
ignored.

<Example file="./examples/charts/plot-grammar" title="The grammar — marks as children, a Show around one" />

The grammar and the array form below are ONE spec: `<Chart>` resolves its
children into the `marks={[bars(…)]}` props `<PlotChart>` takes (`resolveGrammar`
is exported and tested to produce identical series), and on native the
compiler desugars `<Chart>` to that element before lowering — the two emit
byte-identical Swift and Kotlin.

## The array form

```tsx
// @check
import { signal } from '@pyreon/reactivity'
import { currency } from '@pyreon/charts'
import { PlotChart, bars, line } from '@pyreon/charts/engine'

type Row = { month: string; revenue: number; target: number }

const rows = signal<Row[]>([
  { month: 'Jan', revenue: 3200, target: 3000 },
  { month: 'Feb', revenue: 4100, target: 3400 },
  { month: 'Mar', revenue: 3800, target: 3800 },
])

export const Revenue = () => (
  <PlotChart
    data={rows()}
    x={(d: Row) => d.month}
    marks={[
      bars((d: Row) => d.revenue, { label: 'Revenue', color: '#6366f1' }),
      line((d: Row) => d.target, { label: 'Target', color: '#f59e0b' }),
    ]}
    format={currency('$')}
    title="Monthly revenue vs target"
    showLegend
    tooltip
  />
)
```

`data` accepts a plain array (static), a signal read such as `rows()` or an
accessor (`() => rows()`). The compiler passes a signal read in a prop as a
reactive prop, so a `rows.set(...)` repaints the chart with no other wiring.
Since 0.62 the same holds for everything else the chart draws: its size, titles,
axes and legend, and a signal that an accessor or a formatter reads.

<Example file="./examples/charts/plot-marks" title="Marks, reactivity and formatting" />

That demo is the real engine, mounted live: marks compose in paint order (area
under line under points), `data={rows()}` is a reactive prop, so **Regenerate**
repaints without re-mounting anything, and one `format` feeds the axis, the tooltip and
the accessible description together.

## Marks

A mark is a child of `<Chart>`, and marks draw in the order they are written.
Each takes its value channel as a field name (`y="revenue"`, typed against the
row) or an accessor.

| Mark | Draws |
| --- | --- |
| `<Bar y />` | Vertical bars from the zero line, since 0.62 also when every value is negative. |
| `<Bar y stack />` / `<Bar y group />` | One stack segment per mark, or side-by-side bars per category; `<Scale normalize>` draws a stack as shares (the 100% stack). |
| `<Bar y waterfall />` | Floating steps from running total to running total (the bridge chart); `negativeColor` fills the falls, dashed connectors carry the level across. |
| `<Line y />` | A polyline through the values; `dash={[4, 2]}` draws it dashed (a target or a forecast). |
| `<Area y />` | A filled area between the line and zero, on both sides of it when the values have both signs. Since 0.62; before, it closed to the lowest value of the axis. |
| `<StackedArea y />` | Shares over time: one filled area per mark, each between the running total below it and its own top, so the topmost outline is the total. |
| `<Dot y />` / `<Dot y r />` | Discrete points; an `r` channel makes area-mapped bubbles. |
| `<Band low high />` | A filled REGION between two channels — a confidence interval or a min/max range. Its floor is the data rather than the zero line an `<Area>` closes to. `showValues` labels the HIGH edge; the tooltip and the accessible table carry both. |
| `<Histogram x bins />` | Bins the `x` channel (nice-step edges) and draws one bar per bin. It replaces the rows with bins, so it is the whole chart. |
| `<Rule y />` / `<Label text at />` | A reference line or band, and a datum-anchored label. |

The technical indicators are marks too, derived from their `y` series rather
than read off each datum:

| Mark | Draws |
| --- | --- |
| `<Sma y window />` | A simple moving average over `window` points. The first `window - 1` points are gaps, not zeros. |
| `<Ema y window />` | An exponential moving average. |
| `<Trend y />` | The least-squares line through the series. |
| `<Bollinger y window k />` | A filled envelope `k` standard deviations wide (2 by default) plus its middle line: two marks, a band and a line. |

```tsx
<Chart data={candles} x="day">
  <Line y="close" label="Close" />
  <Sma y="close" window={20} label="SMA 20" />
  <Bollinger y="close" window={20} />
</Chart>
```

Under a `color` pivot each series gets its own indicator over its own column.
They lower to iOS and Android as long as `window` and `k` are numeric literals;
the array-form factories (`sma`, `ema`, `trend`, `bollinger` in
`@pyreon/charts/engine`) are the same marks.

<Example file="./examples/charts/plot-marks-intervals" title="The marks that are not one value per category" />

That second demo covers the shapes the table above describes and the first demo
does not draw: an interval, a rolling envelope, shares over time, a running
total, and a raw sample binned.

`<Bar>`, `<Line>`, `<Area>` and `<Dot>` also take `errorLow` / `errorHigh`
channels: a capped whisker from the low bound to the high one through each
datum, both bounds joining the domain so a whisker never leaves the axis.

Every mark takes `label` (legend/tooltip/a11y name), `color`, `width` (stroke),
`radius` (points) and `showValues` (a value label per datum — on every kind,
not only bars: a line, area or point labels the placed point, a bar labels its
rect, and a `<Band>` labels its HIGH edge). Since 0.62 the value of a grouped
bar on a horizontal chart, and of a bar on a reversed axis, stands past the free
end of its bar. `curve` takes an imported interpolator rather than a string, so
an unused curve tree-shakes:

```tsx
// @check
import { Area, Chart, smooth, step } from '@pyreon/charts'

const readings = [3, 7, 4, 9, 6]

export const Curves = () => (
  <Chart<number> data={readings}>
    <Area<number> y={(d) => d} curve={smooth} label="Smoothed" />
    <Area<number> y={(d) => d} curve={step} label="Stepped" />
  </Chart>
)
```

### Bar thickness

`<Chart barWidth barGap barCategoryGap>` sets how thick the bars are. Unset, a bar
takes 75% of its band, as it always did.

| Prop | Meaning |
| --- | --- |
| `barWidth` | The thickness of one bar in px, across its band: width on a vertical chart, height on a horizontal one. A **ceiling**, not a stretch: a bar is never wider than the slot its band leaves, so a narrow chart cannot overflow. |
| `barGap` | The space between the bars of a group (`<Bar group>`), as a fraction of one bar. `0` (the default) means the bars abut. |
| `barCategoryGap` | The space between categories, as a fraction of the band: `0.25` by default, clamped to `0`..`0.9`. |

They reach plain, stacked, grouped and waterfall bars in both orientations, and the
hit target, the keyed update morph and the server-rendered first frame follow the
drawn bar. `barWidth` is px and the two gaps are fractions on purpose: a pixel
width is what a designer asks for, and a fraction survives a resize. On iOS and
Android all three lower as literals (a computed value warns by name).

### Bars on a time or numeric axis

With `xValue` (and `<Axis x time>` for dates) each bar sits at its own x instead of in an
equal band. Its **slot** is the smallest positive gap between two x values, or `barSpan` (in
x units; a day is `86_400_000` on a time axis). Bars are centred on x, the axis is padded by
half a slot so the first and last bar are whole, and `barWidth` / `barGap` / `barCategoryGap`
work inside the slot as they do inside a band. Plain, grouped, stacked and waterfall bars,
horizontal charts (the numeric axis runs down the y side), `<Axis x inverse>` and RTL all
follow. A missing day is an empty stretch, not a squeezed bar. The hit rects, the tooltip,
the keyed update morph (give the chart `by`; a series with a line keeps the plain update)
and the server-rendered first frame use the same rects; the accessible table is unchanged.
Zoom and brush windows are fractions of the DATA INDEX, as for every numeric axis, so on
an irregular series the window edge is not at the same x as the pointer. On iOS and Android
`barSpan` lowers as a literal (a computed value warns by name). A non-linear x scale lays
the slots out in the scale's view, so their widths follow it.

### Colouring a datum

`color` is one colour for the whole series, and `<Chart color="field">` splits
long-format rows into a series per value. Colouring each **datum** is a third job
with a third spelling, so it cannot be confused with either: `fill` takes a
descriptor made by an imported binding.

```tsx
// @check
import { Bar, Chart, Tooltip, fillBy, shadeBy } from '@pyreon/charts'

interface Region { name: string; revenue: number; margin: number; status: string }
const regions: Region[] = [
  { name: 'North', revenue: 420, margin: 12, status: '#16a34a' },
  { name: 'South', revenue: 310, margin: 4, status: '#dc2626' },
]

export const Colours = () => (
  <Chart<Region> data={regions} x="name">
    {/* a colour carried by the row */}
    <Bar<Region> y="revenue" label="Revenue" fill={fillBy<Region>('status')} />
    {/* a value mapped through a ramp: low = first stop, high = last */}
    <Bar<Region> y="revenue" label="Revenue" fill={shadeBy<Region>('margin', { ramp: ['#fde68a', '#b45309'] })} />
    <Tooltip />
  </Chart>
)
```

> **Zoom and streaming.** `shadeBy` maps over the rows in view, so its default domain is the extent of those rows: zoom or append data and the colours shift with the window. Pin the domain when a colour must keep its meaning: `shadeBy('margin', { domain: { min: 0, max: 30 } })`.

- `fillBy(field | (d, i) => colour)`: a datum whose colour is missing keeps the series colour.
- `shadeBy(field | (d, i) => number, { ramp?, domain? })`: the ramp defaults to the theme's value ramp (the one the heatmap uses, with its own light and dark stops) and the domain to the finite extent of the values. A missing value is a gap and keeps the series colour. On a zoomed or decimated chart the extent is that of the rows in view, so **pin `domain`** when colours must stay put as the window moves.
- **The value is data, and the ramp is a legend.** A colour is the one thing a reader who cannot see it can never recover, so a `shadeBy` chart draws a compact ramp strip above the plot (the low and high values at its ends; it is part of the server-rendered SVG and mirrors under `rtl`), the tooltip gets a `Revenue (shade)` row and the accessible table a `Revenue (shade)` column.
- Works on `<Bar>` (plain, stacked, grouped, waterfall) and `<Dot>`. Both bindings are imported, so a chart that never colours a datum does not bundle them.
- **iOS and Android.** `fillBy('field')` and `shadeBy('field', { ramp, domain })` with a **literal field name** and literal options lower: the engine's `shadeColors` colours the bars, the same function the web uses. Three things stay web-only and the compiler names each: an accessor function (`(d) => …`, a closure over a row), the ramp legend with the `(shade)` table and tooltip rows, and the theme-following default ramp (natively a shade with no `ramp` uses the light theme ramp; pass one to match across modes).

### Gaps in a line

A missing value breaks a line or an area into separate runs, which is the honest
reading of a measurement that is absent. `<Line connectNulls>` and
`<Area connectNulls>` draw one continuous stroke (or fill) through the finite points
instead. The bridge is straight between the neighbours, and the gap is still
missing data: it has no tooltip row and its table cell stays empty. It lowers to
iOS and Android as a literal.

## Axes

- **Categorical x** — pass `x={(d) => d.label}`; points are spaced evenly.
- **Continuous x** — pass `xValue={(d) => d.timestamp}`; spacing follows the
  values, which is a correctness feature: readings on Jan 1, Jan 2 and Mar 1
  drawn evenly spaced would claim the first gap equals the second.
- **Time axis** — add `xTime` when `xValue` returns epoch milliseconds to get
  calendar tick labels; override with `xFormat`. `date(pattern)` builds that
  formatter in UTC, identically on the web, iOS and Android —
  `<Axis x time format={date('MMM YYYY')} />`, tokens `YYYY` `YY` `MMMM` `MMM`
  `MM` `M` `DD` `D` `HH` `H` `mm` `ss`, `[text]` printed as written.
- **Horizontal bars** — `horizontal` flips the frame (categories on Y, bars
  growing rightward). Bar-family marks only; the left gutter sizes itself from
  the widest category label, which is the reason horizontal bars exist.
- **Pinned domains** — `yDomain` / `y2Domain` (or `<Axis y domain>` /
  `<Axis y2 domain>`); derived from the data when absent.
- **Gaps** — a `null`, `undefined`, `NaN` or infinite accessor result is a
  gap, not a zero: the bar is skipped, the line breaks, no dot is drawn, the
  value stays out of the domain, the tooltip row and the table cell are empty.
  A measurement nobody took must not read as `0`; `d.v ?? 0` says otherwise
  where that is the truth.

- **Log y scale** — `yScale="log"` (or `<Scale y="log">` / `<Axis y scale="log">`)
  draws every left-axis mark in the log view: decades on the axis (with the
  2× and 5× minors under two decades), non-positive values as gaps, bars
  growing from the axis floor. Tooltip, table and value labels keep the real
  values (the labels of grouped and stacked marks since 0.62) — the view is
  geometry, not a data edit. A right axis stays linear.
- **Grid and minor lines per axis** — `showGrid` has always meant the value-axis
  lines. `<Axis y grid={false}>` hides just those; `<Axis x grid>` adds vertical
  lines at the x ticks (on a horizontal chart, the category rows); `<Axis y minor={4}>`
  draws three thin lines between each pair of major ticks, and `<Axis x minor>` does
  the same on a numeric (`xValue`) axis. Minor lines are for linear axes: a log or
  time axis already ticks its own way and is left alone. They compose with a
  reversed axis (the lines move with the ticks) and lower to iOS and Android as
  literals.
- **Reversed value axis** — `<Axis y inverse>` (and `<Axis y2 inverse>` for the
  right axis, independently) puts the high end at the bottom, the left on a
  horizontal chart: a rank chart reads 1 at the top, a depth profile reads depth
  going down. Bars and areas hang from the top (their baseline is zero, which is
  now at the top; for areas since 0.62), the rounded ends move to the free end, the
  ticks run the other way, and it composes with log and time axes, dual axes, a zoom window, the
  crosshair, the tooltip and the hit targets. Only the mapping from a value to a
  pixel flips: **the data, the tooltip rows and the accessible table keep their
  order**. Under `rtl` the two commute: RTL mirrors x, a reversed axis flips y.
  On iOS and Android `yInverse` and `y2Inverse` lower as literals (a computed value
  warns by name).
- **Reversed x axis** — `<Axis x inverse>` reverses the DIRECTION of the x axis: the
  first category (or the smallest x) at the right. It does not move the y axis; where
  an axis sits is a separate concern. Only the picture reverses: clicks, the tooltip,
  brush ranges and `onSelect` report DATA indices, the keyboard walk stays in data
  order (the right arrow steps to the next datum, which now sits to the left), the
  accessible table keeps its order, a zoom window stays in data fractions, and the
  navigator strip keeps showing the data in data order. Under `rtl` the two cancel:
  RTL mirrors the whole plot and `inverse` reverses the direction within it, so
  RTL plus an x-inverse reads left to right again. Works on category axes, numeric and
  time (`xValue`) axes, horizontal charts (the category rows run bottom to top), and
  lowers to iOS and Android as a literal.
- **`sqrt` and `symlog` scales, and a scaled x axis** — import a scale **descriptor**:
  `<Scale y={sqrt()} />`, `<Axis y scale={symlog()} />`, and for a numeric `xValue` axis
  `<Scale x={log()} />` (`sqrt()`, `symlog({ constant })` and `log()` all work on either
  axis; `yScale="log"` stays a plain string for the value axis). They are imported bindings
  like `fillBy`, so a chart that never imports one bundles none of this code. Each draws
  every mark in a view of the data, the way the log y axis always has. The rules are fixed so a
  value is never silently moved: **log** places only values above zero, **sqrt** only values
  from zero up (a value the scale cannot place is a gap, drawn as nothing, never a NaN pixel;
  on an x axis the whole datum becomes a gap), **symlog** places everything
  (`sign(v) * log10(1 + |v| / c)`: it reads linearly near zero and logarithmically far from it;
  `c` is `symlog({ constant })`, 1 by default). Ticks are nice in the REAL values and labelled with
  them: decades with 1-2-5 minors when the span is short for log, the ordinary nice values
  (spaced by the square root, so denser near zero) for sqrt, zero and decades either side of
  it for symlog. Bars on a `sqrt` or `symlog` axis grow from the axis floor or from zero,
  zoom and the brush work in rows (so they are untouched by the scale), the tooltip, the
  table and the value labels (of grouped and stacked marks since 0.62) keep the real values,
  hits and the crosshair find a datum where
  it was drawn, and the spoken description says which scale an axis is on. A time axis stays
  linear (the scale is ignored with `xTime`). On iOS and Android the compiler recognises the
  imported descriptor with its literal `constant` (a non-literal one warns by name) and builds the
  engine's own view, so the transform and the ticks are the same code; the native spoken
  description names the scale too.
- **Time y axis** — `yTime` (or `<Scale y="time">`), the twin of `xTime`.
- **Axis titles** — `xTitle` / `yTitle` / `y2Title` (or `<Axis x title>`), each
  in a line of its own outside the tick labels, the y titles running along
  their axes.
- **Labels that do not fit** — `xLabels`: `auto` (default) slants overflowing
  category labels 45° and thins numeric ones to every k-th; `rotate` and
  `thin` force one; `all` draws every label upright and lets them collide.
  Since 0.62 the plot moves to the right where the first slanted names would begin
  outside the chart, and the names of a heatmap do what `auto` does. The horizontal
  frame thins its category rows the same way.
  Since 0.63, `auto` and `thin` look at each two neighbours: a short label no longer
  counts as room for a long one. Names take 40 percent of the chart at most, of its
  height when they are slanted and of its width beside the plot, and a longer name
  ends in `...`. Names that begin the same are cut before the word that differs too:
  `Production...7`, `https:...104/reviews...`. Where two names would still look the same,
  they take up to 60 percent, and past that the bars win. The tooltip and the accessible table keep the whole name.
- **Locale** — `locale="de-DE"` formats numbers (and, under a time axis, the
  dates) through `Intl` on every surface: `1.234,5`, `12. Mär.`. An explicit
  `format` / `xFormat` wins; `registerLocale` refines what Intl produces.

One `format` formatter applies to the y axis, the tooltip and the accessible
description — an axis that says `$3.2K` beside a tooltip that says `3204.55`
reads as a bug. `plain`, `fixed`, `percent`, `currency` and `compact` ship in
the same subpath; any `(v: number) => string` works.

## Scales, shares and small multiples

```tsx
// @check
import { Axis, Bar, Histogram, Chart, Scale } from '@pyreon/charts'

const sales = [
  { month: 'Jan', region: 'eu', units: 120, lo: 100, hi: 140 },
  { month: 'Jan', region: 'us', units: 80, lo: 70, hi: 95 },
  { month: 'Feb', region: 'eu', units: 150, lo: 130, hi: 170 },
  { month: 'Feb', region: 'us', units: 90, lo: 75, hi: 100 },
]

export const Shares = () => (
  <Chart data={sales} x="month" color="region">
    <Scale normalize />
    <Axis y title="Share of units" />
    <Bar y="units" stack />
  </Chart>
)

export const Facets = () => (
  <Chart data={sales} x="month" facet="region" facetColumns={2}>
    <Bar y="units" errorLow="lo" errorHigh="hi" />
    <Axis x title="Month" labels="rotate" />
  </Chart>
)

export const Ages = () => (
  <Chart data={sales}>
    <Histogram x="units" bins={5} label="Months" />
  </Chart>
)
```

- `<Scale y="log" | "time" x="time" normalize>` states the scales together;
  `<Axis>` carries the same switches per axis, plus `title` and (on x)
  `labels`.
- `<Bar waterfall negativeColor>` is the waterfall; `<Bar y errorLow errorHigh>`
  (and `<Line>`, `<Area>`, `<Dot>`) draw error bars from two channels.
- `<Histogram x bins label color format>` bins the `x` channel and draws one
  bar per bin; it replaces the rows the way the long-format pivot does, so it
  is the whole plot.
- `facet="region"` renders small multiples: one titled panel per distinct
  value in a `facetColumns`-wide grid, every panel sharing the y domain (a
  facet on its own scale cannot be compared to its neighbour). The marks,
  channels and switches apply to every panel; a new value adds a panel, and a
  value that persists keeps its panel across data changes.

## Pies, funnels, heatmaps and candlesticks

These are marks in the same `<Chart>`: `<Arc>` is a pie or donut, `<Stage>` a
funnel, `<Cell>` a heatmap and `<Candle>` a candlestick. One family mark per
chart; `<Tooltip>`, `<Legend>` and `<Axis y format>` apply to it as they do to
a line.

```tsx
// @check
import { Arc, Candle, Cell, Chart, GaugeChart, Legend, Stage, Tooltip } from '@pyreon/charts'

const share = [
  { browser: 'Chrome', pct: 65 },
  { browser: 'Safari', pct: 19 },
  { browser: 'Firefox', pct: 8 },
]
const steps = [
  { step: 'Visit', users: 1200 },
  { step: 'Sign up', users: 420 },
  { step: 'Buy', users: 96 },
]
const ohlc = [
  { day: 'Mon', o: 102, h: 108, l: 99, c: 106 },
  { day: 'Tue', o: 106, h: 111, l: 104, c: 105 },
]
const commits = [
  { dow: 'Mon', hour: '09', n: 4 },
  { dow: 'Mon', hour: '10', n: 7 },
  { dow: 'Tue', hour: '09', n: 2 },
]

export const Families = () => (
  <>
    <Chart data={share} title="Browser share" showTitle height={240}>
      <Arc value="pct" label="browser" innerRadius={0.6} />
      <Legend />
    </Chart>
    <Chart data={steps} height={220}>
      <Stage value="users" label="step" />
      <Tooltip />
    </Chart>
    <Chart data={ohlc} x="day" height={240}>
      <Candle open="o" high="h" low="l" close="c" />
    </Chart>
    <Chart data={commits} height={200}>
      <Cell x="hour" y="dow" value="n" />
      <Tooltip />
    </Chart>
    <GaugeChart value={0.72} max={1} showValue title="Capacity" />
  </>
)
```

`innerRadius={0}` is a pie; anything up to 1 is a donut. Duplicate `(x, y)`
heatmap observations **sum**, so raw event rows go straight in without
pre-aggregating. A gauge is one value against a range, not a row per datum, so
it is its own component, like the relation and hierarchy charts below.

## Annotations and animation

`annotations` draws reference rules and bands (the target line, the healthy
range) between the grid and the series. `animate` (on by default) plays an
entrance — bars rise, lines draw left-to-right — and turns itself off under
`prefers-reduced-motion`. A data **update** of the same shape tweens from the
previous frame to the new one (`updateAnimation`, on by default, over
`theme.updateMs` or `updateDuration`); a shape change — a row added, a series
removed — snaps, because there is no path between two different shapes that
means anything. `<PlotChart>` tweens its VALUES; every family host tweens its
DRAW LIST (two frames of the same shape interpolate command by command), so a
treemap cell glides to its new rect and a slice sweeps to its new angle
without the host knowing what a value is.

Since 0.63 what a finger, the mouse or the wheel moves (a pan, a zoom, a handle)
is shown at once: each of its drawings is one frame of a movement already. Data
that changes during a drag is shown at its end with the next move. When data
changes again before an update tween ends, the next tween goes on from the frame
on screen, so a chart with live data keeps moving, about a third of
`updateDuration` behind its data. Before, it stood still until the changes
stopped. A curve in `updateEasing` shapes a tween that starts from rest; one that
goes on from a running tween takes the default. Set `updateAnimation={false}` to
show each value at once.

Animation lives in the engine as a parameter, not in the hosts as an effect:
`renderChart` at `progress: 0.4` is a pure function returning the 40%-grown
frame, which makes every frame testable and means a native executor animates
by tweening one number.

## Accessibility

A canvas is a single opaque node to a screen reader, so every component
renders an **offscreen data table** by default (`accessibleTable={false}` to
opt out) and derives an `aria-label` from the actual data via `describeChart`.
Pass `title` to name the chart — without it the description falls back to a
bare "Chart". The words are English until you give them: see "Locales" for
`messages`, which every surface (description, table headers, keyboard
announcements, data view) and both native targets read; `description` replaces
the sentence outright.

Natively the same sentence is the canvas's accessibility label: `a11y.ts`
crosses with the engine, so VoiceOver and TalkBack read `describeChart` over
the series the canvas painted. The precedence matches the web — an explicit
`accessibilityLabel`, else the data description, else `title`, else the family
word — so a chart is never an unnamed rectangle on any target.

The table's DATA crosses too, in each platform's own form, from the same input
the description reads:

- **iOS**: the canvas carries an `AXChartDescriptor`
  (`.accessibilityChartDescriptor`), so VoiceOver offers the Audio Graph and
  its per-point data explorer.
- **Android**: one TalkBack node per visible category sits over its column
  (its row, for a horizontal chart), labelled with the table's row — "art,
  Score 91". A swipe walks the data in order and explore-by-touch finds the
  bar under the finger. The nodes take no pointer input, so taps still reach
  the chart. A zoomed chart labels its visible rows from the full data; a
  decimated or continuous-x chart, whose columns are not evenly spaced, keeps
  the description alone.

## Server-side SVG

`chartToSvg` builds the same chart as a pure SVG string — no DOM, no canvas —
so it runs in SSR, SSG, an API route, or an email pipeline. A server-rendered
`<Chart>` (or family chart — pie, treemap, sankey, …) always ships its accessible data table in the HTML; import
`@pyreon/charts/svg` in the server entry (`import '@pyreon/charts/svg'`) and it
also ships the chart's first frame as SVG, so the page shows the chart before
any script runs. Hydration adopts that SVG and the first canvas paint replaces
it. It is a server import on purpose: the serializer is about 2 KB gzipped that
no browser bundle needs. A chart with no `width` draws its server frame at
600px and scales it to the container.

The same serializer, called directly:

```ts
// @check
import { currency } from '@pyreon/charts'
import { chartToSvg } from '@pyreon/charts/svg'
import { bars } from '@pyreon/charts/engine'

const svg = chartToSvg({
  data: [3200, 4100, 3800],
  marks: [bars((d: number) => d, { label: 'Revenue' })],
  format: currency('$'),
  title: 'Monthly revenue',
})
```

Text measurement defaults to a server-safe approximation; in a browser pass
`measure: canvasMeasure(ctx, font)` when label widths must be exact. Given a
`title` and no `description`, a long description is **derived from the data**
— a chart whose only accessible text is its title tells a screen-reader user
that a graphic exists and nothing about what it shows.

## Big data

`lttb` (largest-triangle-three-buckets) and `minMaxBuckets` from
`@pyreon/charts/engine` decimate large series before charting — downsampling that preserves
the visual shape (peaks and troughs) rather than averaging them away.

## Hierarchy and relations

Every hierarchy family reads one `TreeNode` shape — `{ name, value?, children?, color? }` — so the same data drives a treemap, a sunburst and a node-link tree:

```tsx
import { TreemapChart, SunburstChart, TreeChart } from '@pyreon/charts'
import type { TreeNode } from '@pyreon/charts'

const repo: TreeNode[] = [
  { name: 'src', children: [{ name: 'core', value: 50 }, { name: 'ui', value: 20 }] },
  { name: 'docs', value: 30 },
]

<TreemapChart data={repo} height={260} onSelect={(cell) => cell && console.log(cell.path)} />
<SunburstChart data={repo} innerRatio={0.25} height={320} />
<TreeChart data={repo} tree={{ orient: 'LR' }} height={260} />
```

Relations use node/link lists: `<SankeyChart nodes links>` lays flows out by longest path with relaxed bands and stacked ribbons, and `<GraphChart nodes links graph={{ layout: 'force' }}>` runs a **seeded, deterministic** force layout (or `circular` / `none` for given coordinates). In `graph`, a larger `gravity` draws the nodes together and a larger `repulsion` pushes them apart. Without them the force layout spreads over the chart, whatever its size. Since 0.62. In 0.61 the nodes stay near the middle, so pass `repulsion: 100_000` to start with, and remove it when you upgrade. With `showLabels: true` each node has its name beside it, on the right, or (since 0.62) on the left where the right side has no room.

Every family ships `layoutX` / `renderX` / `hitX` as pure functions and an `xToSvg` for the server, plus `<BoxplotChart>` (five-number summaries from raw samples via `fiveNumber`).

## Coordinates

Beyond the cartesian grid the engine ships further coordinate systems as families of their own: `<CalendarChart start end values>` (the contribution-graph grid, strict ISO dates), `<ParallelChart axes rows>` (parallel coordinates with category or value axes and highlighted rows), `<PolarChart axes series>` (radial or concentric bars and polar lines), `<RiverChart series>` (a silhouette streamgraph), a single axis (`layoutSingleAxis`), and `<MapChart map values>` over GeoJSON registered with `registerMap`, passed inline, or projected first with `geoShapes(json)` into a `GeoShape[]` (the form that crosses to iOS and Android) — regions filled by value through the same colour ramp the heatmap uses, with `points`, `paths`, `heat` and `pies` on top and `geoToSvg` drawing the same layers on the server. With `overlayOptions={{ showLabels: true }}` each point has its name beside it, on the right, or (since 0.62) on the left where the right side has no room. Inner rings (lakes, enclaves such as Lesotho inside South Africa) are cut out of the fill and the hit test; hovering outlines the region, `selectedMode` keeps a selection, and `idProperty` / `tooltipFormatter` join values and read the feature's properties (see the map gallery). **Layers:** `options.sphere` draws the outline of the whole sphere behind the regions and fits the box to it, `options.graticule` (degrees) draws meridians and parallels behind the land; `flows={[{ from, to, value }]}` draws great-circle arcs (`flowOptions.progress` reveals each by arc length on the sphere; an arc crossing the seam is two runs); `sizeLegend` adds a key of nested circles for sized point marks; Point, MultiPoint, LineString and MultiLineString features in the map's own GeoJSON or TopoJSON become point marks and paths; `fitTo="Brazil"` zooms to named regions and `zoomOnClick` zooms to a clicked region (a click on empty ground returns to the whole map). Labels follow the zoom: a name is drawn only where it fits inside its region, so more appear as you zoom in. Rings that cross the seam half a turn from the central meridian (Russia, Fiji, the Aleutians) are cut there for the wrapping projections (Equal Earth, Natural Earth, Albers), whatever the central meridian; what is still NOT handled is a hole that straddles the seam, and clipping of a line (a flow or a path) other than splitting it into runs where it crosses. `sphere`, `graticule` and the Point/Line features lower to iOS and Android; `flows`, `sizeLegend`, `fitTo` and `zoomOnClick` are web-only for now (named warnings). **Data:** `@pyreon/charts-maps/world-110m` and `/us-states` (Puerto Rico is left out: Albers USA has no inset for it), one lazy module each, about 30 KB gzip. **Colour:** a map's default ramp is its own (not the theme's): every stop keeps at least 3:1 against the dark page and the lightest light stop 1.4:1 against white, with contrast rising with the value (a test locks the numbers), so the lowest regions never vanish into the ground. A region with no value is hatched over the neutral fill, and a map with a `visualMap` strip adds a hatched "No data" swatch beside it. **Projections:** `options.projection` takes `equirectangular`, `mercator`, `equalEarth` (Šavrič et al. 2018, equal-area), `naturalEarth1`, `albers` (equal-area conic; `parallel1`, `parallel2`, `centerLon`, `centerLat`) and `albersUsa` (the lower 48 plus Alaska and Hawaii in insets; overlay points project into the right inset). `geoProject(transform, lon, lat)` maps to pixels and `geoUnproject(transform, x, y)` maps a pointer back to lon/lat. Each projects a vertex on its own relative to the central meridian; a shape already cut at the antimeridian (as Natural Earth ships Russia and Fiji) draws whole with a central meridian of 0, but moving the central meridian puts a seam elsewhere that is NOT clipped, so a shape crossing it draws a chord. The projection arithmetic is shared with iOS and Android. **TopoJSON and map defaults:** `map` and `registerMap(name, source, { projection, nameProperty, idProperty, object })` also take TopoJSON (arcs, transform and stitching decoded with no dependency, by `topoToGeo(topology, object)`) and a `MapDefinition` (`{ data, object, projection, nameProperty, idProperty }`) that carries the choices a map was prepared for; `<MapChart options>` overrides them. **Hover emphasis, selection (`selectedMode`, `onSelectionChange`) and `tooltipFormatter` are web-only for now:** on iOS and Android the compiler warns about each by name and the map renders without them (a native map selects through `onSelectIndex`).

## Themes

One token map draws every chart. `ChartTheme` is `palette` (series colours in
draw order), `background`, `surface` (tooltip and pager cards), `text`, `label`
(ticks and legend entries), `axis`, `grid`, the three semantic tokens
`positive` / `negative` / `muted`, the value `ramp`, `fontFamily`, `fontSize`,
`titleSize`, `radius` (the bar corner marks fall back to) and the two animation
lengths `enterMs` / `updateMs`. Every host, family, legend, title, tooltip and
accessible description reads from it, so a chart with no props already looks
right on both grounds:

- **The mode is the app's.** A chart draws `chartThemes.light` or
  `chartThemes.dark` for the framework-wide colour mode in scope — the one
  `<PyreonUI mode>` sets, or `<ColorModeProvider mode>` from `@pyreon/core`
  outside the UI system. With neither, it follows the page's declared
  `color-scheme`, else `prefers-color-scheme`, live. There is nothing to wire:
  a chart below `<PyreonUI mode="dark">` is dark.
- **`<ChartThemeProvider>`** styles every chart below it: `theme={{ … }}`
  merges token overrides, and `light={{ … }}` / `dark={{ … }}` override only in
  that mode (a brand whose ground or palette differs by mode). The mode is
  applied where each chart sits, so a mode set below a provider still picks its
  override. `provideChartTheme({ theme, light, dark })` does the same from the
  body of a component.
- **The `theme` prop** on any host merges over whatever is in scope.

The last four tokens exist because a colour that is not a series colour still
has to change with the ground. `positive` and `negative` are semantic — an up
or down candle, today's rule on a gantt, a highlighted parallel line — and are
never palette entries. `muted` fills a cell or region with **no data**; its job
is to recede into `background`, so it cannot be one value for both modes.
`ramp` is the low-to-high value ramp behind `<Cell>`, `<CalendarChart>`
and `<MapChart>`, and it must gain contrast against its own `background` as the
value rises — a ramp that runs light-to-dark reads correctly on a white page
and backwards on a dark one, where the highest value becomes the faintest mark.
A per-family option (`emptyColor`, `upColor`, `stops`, …) still wins over the
token.

```tsx
// @check
import { ColorModeProvider } from '@pyreon/core'
import { Bar, Chart, ChartThemeProvider, palettes } from '@pyreon/charts'

interface Row { q: string; v: number }
const rows: Row[] = [{ q: 'Q1', v: 3 }, { q: 'Q2', v: 5 }]

// In an app on the UI system, <PyreonUI mode> already provides the mode.
export const Themed = () => (
  <ColorModeProvider mode="system">
    <ChartThemeProvider theme={{ palette: palettes.okabeIto, radius: 4 }} dark={{ background: '#0b1020' }}>
      <Chart<Row> data={rows} x="q">
        <Bar y="v" />
      </Chart>
    </ChartThemeProvider>
  </ColorModeProvider>
)
```

The default palette is chosen by measurement, not taste: every colour clears
3:1 against the background (WCAG 1.4.11, light and dark), the first four
series stay distinguishable under deuteranopia and protanopia, and a series
keeps its hue when the mode flips. A test asserts all three.

`palettes` exports the named sets as data — `pyreon` (the default),
`pyreonDark`, `echarts6`, `echarts5`, `echartsDark`, `observable10`,
`tableau10`, `okabeIto` (colour-vision safe) and `tailwind` — so a palette is a
reference, not a hex list you maintain. A mark with its own `color` keeps it;
the rest cycle through `theme.palette`.

<Example file="./examples/charts/plot-theme" title="Themes — mode, palette and a live flip" />

On native the theme is a struct: `theme={chartThemes.dark}` and
`theme={{ palette: palettes.okabeIto }}` resolve at compile time, a literal
merges over the defaults, and a literal `<ColorModeProvider mode>` or
`<PyreonUI mode>` plus `<ChartThemeProvider theme light dark>` are
compile-time scopes the chart children inherit — mode, then each provider's
`theme`, then its `light` or `dark`, then the chart's own `theme`, the web's
layers in the web's order. With no mode pinned, a bare chart follows the
platform's scheme at runtime. A reactive mode (an app's own signal) cannot be
read at compile time: the charts below follow the platform scheme, and the
compiler says so by name.

## Every host, one surface

All the family components — `<GaugeChart>`, `<RadarChart>`, `<BoxplotChart>`,
`<TreemapChart>`, `<SunburstChart>`, `<TreeChart>`, `<SankeyChart>`,
`<GraphChart>`, `<RiverChart>`, `<PolarChart>`, `<GanttChart>`,
`<CalendarChart>`, `<ParallelChart>`, `<MapChart>`, `<ChordChart>`, `<SingleAxisChart>`, and the four hosts behind
`<Arc>`, `<Stage>`, `<Candle>` and `<Cell>` — share one canvas host, so they
share one prop vocabulary:

| Prop | Does |
| --- | --- |
| `title` / `subtitle` / `showTitle` | Names the chart for assistive tech and the hidden table; `showTitle` draws the block above the chart. |
| `showLegend` / `legendPosition` | A legend for families with named entries (series, slices, stages, top-level nodes) — `top` by default, or `bottom`, `left`, `right`. |
| `tooltip` | A tooltip with the family's own lines (a slice's share, a candle's OHLC, a cell's value, a node's name), following the pointer or the last touch. Off by default — a static report has no pointer. |
| `animate` / `updateAnimation` / `updateDuration` | The entrance tween on first paint (`theme.enterMs`) and the update tween on a same-shape data change (`theme.updateMs`); both off under `prefers-reduced-motion`. |
| `keyboard` | On by default: the canvas is focusable, Arrow / Home / End walk the items the accessible table lists, each is announced in a live region and ringed where the family can place a ring, Enter / Space select through the family's callbacks, Escape clears. |
| `toolbox` / `onSaveImage` | `{ saveAsImage: true }` draws a download button; the family hosts save the canvas as a PNG (the vector form is the family's `*ToSvg`), `<PlotChart>` saves an SVG or, with `'png'`, the canvas. |
| `onSelect` | On a family component, the family's rich hit (a cell, an arc, a node, a Sankey node-or-link) or `null`, web only. On `<Chart>` it is always the drawn item's INDEX, on every target. |
| `onSelectIndex` | On a family component, the engine's INDEX hit — what the native tap gesture reports, so a handler written once works on all three targets. `<Chart>` has no `onSelectIndex`: its `onSelect` already is one. |
| `theme` / `width` / `height` / `class` / `accessibleTable` | As on `<PlotChart>`. The canvas is `aria-describedby` its table; the table stops at 1,000 rows and says so in its caption. |

The same vocabulary crosses: on iOS and Android every host — `<PlotChart>`
and `<Chart>` included — draws the title block, the legend and the tooltip
natively (the tooltip on a **tap**, cleared by a tap on nothing; the plot's
lines come from the crossing `tooltipAt` / `tooltipLines` over the sliced
series, a named `tooltipFormatter` lowers, and `crosshair` — a hover concept —
stays web-only and says so). What the legend lists and what a tap says come
from one crossing module — `treemapLegend`, `sankeyTip`, `pieTip`, … and
`renderTooltip` in `chrome.ts` — that the web host calls too, so the three
targets cannot disagree about either. WHERE the legend goes is crossing too:
`legendPosition` (`top` / `bottom` / `left` / `right`) runs through
`placeLegend` in `legend.ts`, the one implementation all three targets call, so
a side legend narrows and indents the plot on a phone exactly as it does in a
browser. (Before that split the emit drew every legend at the top, at x = 0
across the full width, while the web host inset it by 8 on each side — a
divergence nothing reported.) The four hosts whose engines draw their own frame
— Gauge, Candlestick, Heatmap, Boxplot — do not read the prop and say so. `<BoxplotChart>` crosses (its
`fiveNumber` reduction runs in the generated engine) and `<RadarChart>`'s tap
reports the engine's `{ series, axis }` hit on every target. `<MapChart>`
crosses from a **precomputed `GeoShape[]`** — raw GeoJSON's `geometry` is a
`Polygon | MultiPolygon` union whose `coordinates` sit at two different array
depths, which the native struct lowering refuses to merge. Project once with
`geoShapes(json)` on the web or in a build step and pass the const; the
registry name, the raw FeatureCollection and `geoShapes()` itself stay web and
decline by name. A host with no `theme` and no provider
follows the phone's colour scheme at runtime, as it follows
`prefers-color-scheme` in a browser. `animate` crosses too: every host whose
engine takes a `progress` (all of the above except Pie, Radar, Candlestick and
Gauge, which draw fully formed everywhere) plays the same cubic ease-out
entrance over `theme.enterMs` inside `PyreonChartEntrance`, off under Reduce
Motion (iOS) and a zero animator scale (Android) — the web host's
`prefers-reduced-motion` — and `animate={false}` emits the host exactly as
before. On an engine with no entrance the prop is named as inert rather than
as a native gap. The `theme` prop follows too: a named theme or a literal
colours the title, legend and tooltip box, seeds the options palette (an
explicit `palette` in the options wins) and paints `theme.background`
behind the chart on every host, as the web canvas host does. A theme that
is not a literal (`theme={someVariable}`) cannot be read at compile time;
it is reported by name and the default applies.

Bars are rounded by default: `theme.radius` (3) rounds the corners away from
the baseline — top for a positive bar, bottom for a negative one, the far end
when `horizontal` — so a bar still reads as growing from zero. A mark's own
`borderRadius` wins; `theme={{ radius: 0 }}` restores square bars; stacked and
grouped segments keep only their mark radii.

### Big data

A dense line is decimated before it is stroked: M4 keeps the first, lowest,
highest and last point of each column. By default there are two columns per
CSS pixel, finer than a 1× display has pixels, so a noisy line keeps more of
its detail. `density="device"` keeps one column per DEVICE pixel instead, as
uPlot does: about half the points on a 1× display and a faster mount, at the
cost of a coarser noisy line. Measured against drawing every point (real
Chromium, a noisy 20k-point line), the default's error is 2.2M and
`'device'`'s 3.6M. `density` is web-only.

`maxPoints` caps what one paint draws: past it the visible slice is thinned with
LTTB on the first mark — rows stay aligned across marks, so a line and its area
never disagree — and a 100k-point series paints as a 1k-point one. Hits,
tooltips and selection report the GLOBAL index of the row actually drawn. The
engine's throughput is measured, not asserted: `bun run
--filter=@pyreon/charts bench:engine` (layout + render, 1k–100k points, treemap,
sankey, LTTB; single machine, author-run — treat magnitudes as the signal).

A mark also takes a COLUMN instead of an accessor: hand it the array the app
already holds — a `Float64Array` or a `number[]` — and value `i` belongs to row
`i`. Resolving a column is an indexed read per point rather than a function call
per row, and when every mark is a column `<PlotChart>` needs no `data` at all:
the chart has one row per index of the longest column. A non-finite value, or an
index past a column's end, is a gap.

```tsx
const prices = new Float64Array(1_000_000) // filled by the app

<PlotChart marks={[line(prices)]} maxPoints={1000} />
```

Row callbacks (`x`, `by`, tooltips) still run, receiving `undefined` and the
index. A plain `number[]` of exactly the chart's length is used AS the series —
no copy — when every entry is a number or `NaN`; the chart never writes into
it, so don't mutate it in place either (pass a new array to update). A typed
array, a shorter array, or one holding an infinity is copied once. See
[Benchmarks](/docs/benchmarks) for current measurements against uPlot, Chart.js
and Recharts.

Columns are a web path for now: the native lowering reads marks as
inline arrows and warns on a column, so shared multiplatform source should keep
the accessor form.

## Locales

`registerLocale(tag, pack)` registers a locale pack over `Intl`; a chart's
`locale` prop picks it up for its number and date formatting. `numberFormatter`
and `dateFormatter` are exported from `@pyreon/charts/engine` for hosts that
build specs by hand.

A pack's `messages` (`ChartMessages`) are the words of the accessible surfaces,
which are English by default: the spoken description, the accessible table's
`Category` / `(upper)` / `(lower)` / `(size)` headers and truncated caption,
the keyboard announcements (`no value`, `3 of 12`), the scale note, the data
view's close button and the gauge, candlestick and heatmap sentences. Each
field is a template with `{slots}` that may be dropped or reordered; unset
fields stay English. A chart's own `messages` prop wins over the pack field by
field, and the family hosts and the `*ToSvg` functions that derive a
description take it too. The mark kind in the sentence (`kindBars`, `kindLine`,
…), the series names a family chart gives itself (`valueLabel`, `openLabel`,
`closeLabel`, `medianLabel`, `seriesLabel`, `funnelLabel`, …), the map
legend's `noDataLabel` and the sign of a change (`percent`, `multiple`) are
fields too. With `locale`, the figures a sentence writes itself (a change of
`3,2×`, a count) use that locale's digits; family charts take `locale` as well,
for their pack's words and every number they say or draw (tooltips, the gauge's
value, axes, ticks, the visualMap strip), on the web and natively (the platform
number formatter). Every `*ToSvg` export takes `locale` too, and the
descriptions the family exports derive are messages (`funnelDescription`,
`treemapDescription`, … `singleAxisDescription`, each slot already in the
locale's digits).

```tsx
import { Bar, Chart, registerLocale } from '@pyreon/charts'

registerLocale('cs-CZ', {
  messages: {
    overview: '{title}. {series} v {count} kategoriích od {first} do {last}.',
    oneSeries: '1 řada',
    manySeries: 'řady: {n}',
    trend: '{label}: {direction}{change} z {first} na {last}, rozsah {low}{lowAt} až {high}{highAt}.',
    rising: 'roste',
    falling: 'klesá',
    flat: 'beze změny',
    at: ' ({category})',
    category: 'Kategorie',
  },
})

const rows = [{ day: 'po', n: 3 }, { day: 'út', n: 5 }]
export const Sales = () => (
  <Chart data={rows} x="day" title="Prodej po dnech" locale="cs-CZ">
    <Bar y="n" label="Prodej" />
  </Chart>
)
// aria-label: 'Prodej po dnech. 1 řada v 2 kategoriích od po do út. Prodej: roste 67% z 3 na 5, rozsah 3 (po) až 5 (út).'
```

Natively the pack registry does not exist, so pass the words as the `messages`
prop (a constant or an expression): it lowers to the engine's `ChartMessages`
struct and VoiceOver / TalkBack, the data view and an untitled family chart's
name read it.

## Interaction

Each interaction is opt-in, and so is its code: a static chart in a report pays
for none of it.

What a chart listens to is decided when it mounts. A signal that switches one of
these on later changes nothing: `<Tooltip>`, `<Zoom>`, `keyboard`,
`accessibleTable`, and the `dataZoom` and `brush` tools of a `<Toolbox>`. The
other tools can come later, and so can `crosshair` beside a `<Tooltip>`. A
`dataView` that comes later needs a chart with its accessible table, `keyboard`
or a `<Tooltip>`.

- `<Tooltip crosshair? />` — the hover tooltip, and the crosshair line.
- `<Zoom />` — wheel-zoom and drag-pan (ECharts' inside dataZoom). Its props add the rest: `navigator` (a strip under the plot with the first series over ALL rows and the window as a draggable band with resize handles), `presets={[{ label: '1m', count: 30 }, { label: 'All', count: 0 }]}` (the Highcharts range selector), `brush={(range) => …}` (shift-drag a band) and `link`.
- `<Toolbox saveAsImage? restore? magicType? dataZoom? dataView? brush? />` — the tool strip.
- `keyboard` on `<Chart>` — focus the canvas and walk the data with Left / Right / Home / End; the focused datum gets a dashed ring and is announced through a live region (the whole row: every series' value). Up / Down step through the series, so a reader can follow one line across the chart — `Revenue: 3,200 at Mar, 3 of 12` — and step past the last back to the whole row. Enter / Space fire `onSelect`, Escape clears. The spoken summary states how much each series moved (`rising 45%`, `rising 3.2×`), not only which way.
- `updateAnimation` (default on) — a data change of the same shape tweens to the new frame instead of snapping; `updateDuration` sets the length; `prefers-reduced-motion` disables it.
- **Touch** — every handler is a pointer handler: a finger drags, pans and brushes as a mouse does, two fingers pinch-zoom the window around their midpoint, and a tap shows the tooltip. A zoomable chart sets `touch-action: none`; a static one leaves the page free to scroll over it.
- `<Legend position />` — `top` (default), `bottom`, `left` or `right`; a side legend narrows the plot.
- `<Axis y domain />` — pin the y domain.
- `<Zoom link={createChartLink()} />` — pass the same link to several charts and their zoom window and crosshair datum stay in sync (ECharts `connect`).

```tsx
const link = createChartLink()
<Chart data={price} x="t" keyboard>
  <Line y="close" />
  <Tooltip crosshair />
  <Zoom navigator link={link} presets={[{ label: '1m', count: 30 }, { label: 'All', count: 0 }]} />
</Chart>
<Chart data={price} x="t">
  <Bar y="volume" />
  <Tooltip crosshair />
  <Zoom link={link} />
</Chart>
```

### Rounded bars

`borderRadius` on a bar-family mark (ECharts' `itemStyle.borderRadius`): a number rounds all four corners, `[topLeft, topRight, bottomRight, bottomLeft]` rounds them individually — `[6, 6, 0, 0]` is the column look that keeps the bar flat on the axis.

```tsx
<Chart data={rows} x="k">
  <Bar y="v" borderRadius={[6, 6, 0, 0]} />
</Chart>
```

The radius travels in the draw list as `corners` on the rect command, clamped by the engine to half the bar's shorter side — so a bar animating up from zero rounds proportionally, and the web canvas, the SSR SVG and the SwiftUI/Compose canvases all draw the same four arcs.

### Gradient fills

`gradient` on a bar-family or `area` mark (ECharts' `LinearGradient` item and area style). You give the stops; the engine resolves the two points against the plot box, so one ramp spans the chart instead of repeating inside every bar.

```tsx
<Chart data={rows} x="k">
  <Area y="v" gradient={{ stops: [{ offset: 0, color: '#2563eb' }, { offset: 1, color: 'rgba(37,99,235,0)' }] }} />
</Chart>
```

`direction: 'horizontal'` ramps left → right instead of top → bottom. Every gradient-bearing command still carries its solid `color`, so a backend that cannot paint one — or an SVG serialized command-by-command without a `<defs>` — falls back to the colour rather than to nothing.

### Events and actions

ECharts' `on(...)` / `dispatchAction` in Pyreon shapes: every event is a prop, every action is a call on a handle whose signals ARE the chart's state.

- `selectedMode="single" | "multiple"` — a click (or Enter on the keyboard focus) pins the datum; pinned datums keep a heavy outline and report through `onSelectChange` with GLOBAL indices. `onSelect` still fires for the pick.
- `onHighlight` — the hovered datum's GLOBAL index, -1 on leave (ECharts `mouseover` / `mouseout`), whoever moved it: pointer, keyboard, link or dispatch. With it (or `selectedMode` / `handle`) the hovered column draws a faint band and its bars/points an outline — `emphasis={false}` keeps the crosshair alone.
- `onLegendChange` — the hidden series (mark indices) after a legend click (`legendselectchanged`); `onZoom` — the window after any zoom gesture (`datazoom`).
- `handle={createChartHandle()}` — `dispatch({ type })` with `highlight` / `downplay` / `select` / `unselect` / `toggleSelect` / `legendSelect` / `legendUnselect` / `legendToggle` / `dataZoom` / `restore`; read `handle.selected()`, `handle.hidden()`, `handle.zoom()`, `handle.hover()` reactively. A handle is a link too: pass it as `link` to siblings to connect them.

```tsx
const chart = createChartHandle()
<Chart data={rows} x="k" handle={chart} selectedMode="multiple" onSelectChange={(s) => console.log(s)}>
  <Bar y="v" />
</Chart>
<button onClick={() => chart.dispatch({ type: 'select', index: 2 })}>Pin March</button>
<button onClick={() => chart.dispatch({ type: 'dataZoom', start: 0.25, end: 0.75 })}>Middle half</button>
<button onClick={() => chart.dispatch({ type: 'restore' })}>Reset</button>
```

On native the events/actions props warn by name and the chart renders without them (`onSelect` taps cross today; the handle is the next tier).

## Gantt

`<GanttChart tasks>` lays one row per task on a calendar-aligned time axis — the tick unit (day / week / month / quarter / year) is picked from the span — with lane headers per `group`, darker `progress` insets, milestone diamonds, dependency elbows and a dashed `today` marker. Since 0.63, a task name longer than its column (35 percent of the width, `gantt={{ labelFraction }}`) is shortened in the same way; the tooltip and the accessible table keep it whole. `layoutGantt` / `renderGantt` / `hitGanttIndex` (from `@pyreon/charts/engine`) and `ganttToSvg` (from `@pyreon/charts/svg`) are the pure halves.

```tsx
<GanttChart
  tasks={[
    { id: 'design', name: 'Design', start: '2024-03-01', end: '2024-03-10', progress: 0.5, group: 'Phase 1' },
    { id: 'build', name: 'Build', start: '2024-03-08', end: '2024-03-24', dependencies: ['design'], group: 'Phase 1' },
    { id: 'launch', name: 'Launch', start: '2024-03-25', milestone: true, dependencies: ['build'], group: 'Phase 2' },
  ]}
  gantt={{ today: '2024-03-16' }}
  height={240}
/>
```

## Sonification

`sonifyValues(values, { duration, minHz, maxHz, link })` (from `@pyreon/charts/engine`) plays a series as pitch over time: one oscillator steps through the values, gaps are silence, `onStep(index)` fires per datum, and a `ChartLink` moves every linked chart's crosshair with the sound. Start it from a click — browsers keep audio suspended until a user gesture.

```tsx
const sound = sonifyValues(closes, { duration: 3000, link })
<button onClick={() => void sound.play()}>Play</button>
```

## Native

The engine's geometry is **generated into Swift and Kotlin twins**
(`PyreonChartEngine.swift` / `.kt` in the native runtimes) from the same
TypeScript sources, drift-locked byte-for-byte in CI and compile-proven with
the real toolchains. The flat draw-list design is what makes this possible:
a native canvas executes the same commands the web canvas does. Every chart
component lowers to a native `PyreonChartCanvas` over that draw list: `<Chart>`
with its marks, and every family component (`<MapChart>` from a precomputed
`GeoShape[]` — the map registry, raw GeoJSON and `geoShapes()` stay web). Theme
tokens resolve at compile time. What stays on the web is named at compile time
(see below): `<Histogram>`'s row reshape, `locale`, `facet`, `density`, column
inputs, and the event / handle props (`onSelect` taps do cross). See the
[multiplatform capability matrix](/docs/multiplatform) for device status.

## How the engine is verified

- **Engine geometry** is pure and runs in the node suite (scales, layout, marks, stacks, arcs, formatting, a11y, decimation — ~98% there).
- **Every canvas host** runs in real Chromium: its own family suite (geometry, click, reactive repaint) plus one shared sweep that drives all 20 family hosts through the same paths — the accessible surface, tooltip hit / miss / leave, click and keyboard selection through both callbacks, PNG export. Browser coverage over the host files is a gate with measured floors; the node run excludes exactly those files, and the two lists are kept in sync so a host is never measured nowhere.
- **Draw-list goldens** — one SVG per family for a fixed dataset, committed and compared byte-for-byte. The SVG is the draw list the canvases paint, and it is deterministic across platforms where a pixel baseline is not.
- **The shipped compiler**: the app-showcase e2e hovers, clicks and keyboards the plot-engine chart on a real page under `@pyreon/vite-plugin` — the hosts' own suites run under vitest's JSX transform, and template-path bugs live in the difference.
- **Native**: the generated Swift/Kotlin engines are drift-locked and compiled by the real toolchains per PR; device assertions ride the tasks showcase.
The scale switches cross with the engine: `yScale`, `yTime`, `stackNormalize`,
the axis titles and `xLabels` lower as literals on both targets (`<Scale>` and
`<Axis title labels scale time>` desugar to them), the waterfall mark lowers,
and the slanted labels paint through the native canvases' own rotation.
Error bars cross too: `errorLow` / `errorHigh` map over the same rows the
values do (the bubble radius channel's shape) into the engine's `errLow` /
`errHigh`. What stays on the web is named at compile time rather than dropped:
`<Histogram>` (the row reshape; `binValues` itself crosses), `locale` (Intl)
and `facet` (a DOM panel grid).

## Migrating from 0.51

In 0.51, `@pyreon/charts` was a wrapper around the ECharts library:
`<Chart options>`, `useChart`, and the `/manual`, `/vite` and `/webview`
entries. 0.52 replaces it with this engine and removes the wrapper, along with
the `echarts` peer dependency and the tslib Vite alias it needed. An ECharts
option has no mechanical translation to marks, so there is no codemod;
`pyreon check` lists every import still on the wrapper.

Each series becomes a mark, each component a child:

| 0.51 (ECharts option) | 0.52 |
| --- | --- |
| `xAxis: { type: 'category', data }` + `series: [{ data }]` | rows: `<Chart data={rows} x="month">`, each series a field of the row |
| `{ type: 'bar' }`, `stack: 'total'` | `<Bar y="revenue" />`, `<Bar y="revenue" stack />` |
| `{ type: 'line' }`, `smooth: true`, `areaStyle: {}` | `<Line y>`, `<Line y curve={smooth}>`, `<Area y>` |
| `{ type: 'scatter' }` | `<Dot y>`, with `r` for bubbles |
| `{ type: 'pie', radius: ['40%', '70%'] }` | `<Arc value label innerRadius={0.57}>` |
| `{ type: 'funnel' }`, `'heatmap'`, `'candlestick'` | `<Stage>`, `<Cell>`, `<Candle>` |
| `'gauge'`, `'radar'`, `'sankey'`, `'treemap'`, `'graph'`, … | the family components: `<GaugeChart>`, `<RadarChart>`, `<SankeyChart>`, `<TreemapChart>`, `<GraphChart>`, … |
| `tooltip`, `legend`, `dataZoom`, `toolbox` | `<Tooltip />`, `<Legend />`, `<Zoom />`, `<Toolbox />` |
| `yAxis.axisLabel.formatter` | `<Axis y format={currency('EUR')} />` — one formatter feeds the axis, tooltip and table |
| `markLine` / `markPoint` | `<Rule>` / `<Label>` |
| `visualMap` | `visualMap({ domain })` on `<Cell>`, `<CalendarChart>`, `<MapChart>` |
| `useChart(() => option)` + `chart.instance()` | `<Chart>` reads signals directly; `createChartHandle()` for imperative actions |
| `<ChartWebView>` on iOS / Android | `<Chart>` itself: it draws natively |
| `chartsViteAlias()` in `vite.config.ts` | delete it |

<BenchCallout id="charts" />

<ComingFrom id="charts" />

<InlineSell id="table" />

<CrossSell id="charts" />
