// Plot-area layout and per-mark geometry.

import { barThickness, isFiniteNumber, makeTicks, xPx, yPx, zeroLine } from './scale'
import { logViewTicks, timeTicks } from './scale-extra'
import type { Formatter } from './format'
import type { ChartTheme } from './render'
import type { Domain, DrawCmd, MeasureText, Pt, Rect, Tick, Double } from './types'

/** How much room the axes need around the plot. */
export interface Gutters {
  left: Double
  right: Double
  top: Double
  bottom: Double
}

export interface PlotLayout {
  /** The drawable data area, inside the gutters. */
  plot: Rect
  xTicks: Tick[]
  yTicks: Tick[]
  /** Right-axis ticks; empty unless the config carries a `y2Domain`. */
  y2Ticks: Tick[]
  /**
   * The x domain the ticks were computed against.
   *
   * Returned rather than left for the caller to recompute, because a mark
   * placed against a domain that differs from the one the axis was labelled
   * with lands beside its own tick — the two must come from one source.
   */
  xDomainUsed: Domain
  /**
   * Rotation applied to the x tick labels, degrees (0 = upright). `-45` when
   * the category labels would overlap — the labels then hang down-left from
   * their ticks, and the bottom gutter was sized for the slant.
   */
  xLabelRotate: Double
  /** Draw every k-th x label (1 = all): the thinning that keeps a dense numeric axis legible. */
  xLabelEvery: number
  /** Same for the y-side labels — the horizontal frame's categories. */
  yLabelEvery: number
  /** The gutters the plot sits inside — where axis titles are placed. */
  gutters: Gutters
}

export interface LayoutConfig {
  width: Double
  height: Double
  xDomain: Domain
  yDomain: Domain
  /** Category labels for a band x-axis; empty for a numeric one. */
  categories: string[]
  fontSize: Double
  /**
   * Target tick counts; the nice-step algorithm decides the actual number.
   * `0` sizes the count from the chart's pixel size (`valueTickTarget` /
   * `autoTickCount`).
   */
  xTickCount: Double
  yTickCount: Double
  showXAxis: boolean
  showYAxis: boolean
  /** Extra right gutter the chart reserves beyond the axis, e.g. for direct labels. */
  rightReserve?: Double | undefined
  /**
   * Tick label formatting, per axis.
   *
   * The axis is the one place a chart's numbers are read literally, so the
   * default (trim the float noise and print the number) is right for counts
   * and wrong for money, percentages and anything above about ten thousand.
   * `currency`, `percent`, `compact` and `fixed` live in `./format`; any
   * `(v: number) => string` works.
   */
  yFormat?: Formatter | undefined
  xFormat?: Formatter | undefined
  /**
   * Treat the x domain as epoch milliseconds.
   *
   * The nice-number ladder that labels a numeric axis produces steps like
   * 20,000ms, whose labels nobody reads. Calendar steps are chosen from the
   * span instead, so a day of data ticks hourly and a year of it ticks monthly.
   * `xFormat` still wins when given — this only picks the DEFAULT labelling.
   */
  xTime?: boolean | undefined
  /**
   * The RIGHT y domain, for dual-axis charts. Its presence is what widens the
   * right gutter from the slim default to a measured one — the same
   * measured-not-guessed rule the left gutter follows — and what makes
   * `y2Ticks` non-empty. Ignored in the horizontal frame (single value axis).
   */
  y2Domain?: Domain | undefined
  /** Tick label formatting for the right axis. */
  y2Format?: Formatter | undefined
  /**
   * Flip the frame: categories on the Y axis, values on X.
   *
   * The left gutter is then sized by the widest CATEGORY label rather than
   * the widest value label, up to a share of the width (`NAMES_SHARE`): long
   * category names are the reason horizontal bars exist, so the gutter math is
   * the feature, not a detail.
   */
  horizontal?: boolean | undefined
  /** Axis titles; each one widens its gutter by a line. */
  xTitle?: string | undefined
  yTitle?: string | undefined
  y2Title?: string | undefined
  /**
   * The y domain is a LOG VIEW (`log10(v / yLogMin)`, see `logView`): the
   * ticks are decades between `yLogMin` and `yLogMax`, labelled with the
   * real values.
   */
  yLog?: boolean | undefined
  yLogMin?: Double | undefined
  yLogMax?: Double | undefined
  /** A scale descriptor's tick builder for the y axis (with the REAL bounds the ticks are nice in), or undefined. */
  yViewTicks?: ((real: Domain, r0: Double, r1: Double, count: Double, format: Formatter | undefined) => Tick[]) | undefined
  yViewReal?: Domain | undefined
  /** The same for a numeric x axis. */
  xViewTicks?: ((real: Domain, r0: Double, r1: Double, count: Double, format: Formatter | undefined) => Tick[]) | undefined
  xViewReal?: Domain | undefined
  /** The x axis is NUMERIC (`xValues`): a horizontal chart then ticks it down the y axis instead of labelling categories. */
  xNumeric?: boolean | undefined
  /** Label the y axis with calendar steps — the y twin of `xTime`. */
  yTime?: boolean | undefined
  /**
   * What to do when the x labels do not fit: `auto` (default) rotates
   * category labels and thins numeric ones, `rotate` / `thin` force one,
   * `all` draws every label upright and lets them overlap.
   */
  xLabels?: 'auto' | 'rotate' | 'thin' | 'all' | undefined
}

/**
 * Compute the plot rect and both tick sets.
 *
 * The y-gutter is MEASURED from the widest actual y label rather than guessed
 * from a constant, because a chart of "1.2M" needs a wider gutter than one of
 * "8" and a fixed guess is wrong in both directions — clipping the first and
 * wasting space on the second.
 *
 * This is why `measure` is an argument. Label widths are needed BEFORE the plot
 * rect exists, and the plot rect is needed before anything can be drawn, so
 * measurement cannot happen during drawing. Each backend answers it from its
 * own font metrics.
 */
/** Pixels between y ticks, and between x ticks (whose labels are wider), that the auto count aims for. */
const Y_TICK_SPACING = 40.0
const X_TICK_SPACING = 80.0

/**
 * A tick count for an axis `extent` pixels long: one tick per `spacing`
 * pixels, clamped to 2–10. Observable Plot sizes ticks the same way; a fixed
 * count is crowded on a phone and sparse on a dashboard.
 */
export function autoTickCount(extent: Double, spacing: Double): Double {
  // floor(x + 0.5), not Math.round: Kotlin's Math.round returns a Long.
  const n = Math.floor(extent / spacing + 0.5)
  return n < 2.0 ? 2.0 : n > 10.0 ? 10.0 : n
}

/**
 * The value-axis tick target for a chart of this size — the count its domain
 * is niced to AND its ticks are drawn at. The two must agree: a domain niced
 * to one step and ticked at another ends on an unlabelled bound (a 0–8 axis
 * labelled `0, 5`). Vertical charts size it from the plot height the gutters
 * leave; a horizontal chart's value axis runs along x, so it sizes from the
 * width less a typical category gutter.
 */
export function valueTickTarget(width: Double, height: Double, fontSize: Double, horizontal: boolean): Double {
  if (horizontal) return autoTickCount(width - 80.0, X_TICK_SPACING)
  return autoTickCount(height - 8.0 - (fontSize + 10.0), Y_TICK_SPACING)
}

/** Pixels between two labels of an axis, and between a label and its axis. */
const LABEL_GAP = 6.0

/** A row of names under a plot. */
export interface NameRow {
  names: string[]
  /** The place of each name as a share of `room`; empty when each name has a band of its own. */
  at: Double[]
  /** The room before the plot, the width of the plot, before names slant, and the room behind it. */
  left: Double
  room: Double
  right: Double
  /** The height of the whole chart. */
  height: Double
  fontSize: Double
  /** `auto` slants names that have too little room, `thin` leaves some out, `rotate` slants them always, `all` lets them overlap. */
  mode: string
}

/** How a row of names fits under its axis. */
export interface NameFit {
  /** Degrees: 0 upright, -45 slanted, with the end of the name at its place on the axis. */
  rotate: Double
  /** Draw every k-th name, 1 for all of them. */
  every: number
  /** The height that slanted names need more than upright ones. */
  slantH: Double
  /** The room before the plot. More than `row.left` when a slanted name would begin outside the chart. */
  left: Double
  /** The names as they are drawn, the long ones shortened. */
  names: string[]
}

/**
 * From this many names in a row on, only every `floor(count / 40)`-th is measured,
 * by ECharts' `calculateCategoryInterval` rule: 100,000 names are a `measureText`
 * call each, and that was most of a large chart's frame.
 */
const SAMPLED_FROM = 80

/** What names do that have too little room in one row, for every chart that writes names under its plot. */
export function fitNames(row: NameRow, measure: MeasureText): NameFit {
  const n = row.names.length
  // Closer than the gap between two names: no width can fit, so none is measured.
  const crowded = n > 1 && row.room <= LABEL_GAP * Number(n)
  if ((row.mode === 'rotate' && n > 0) || (row.mode === 'auto' && crowded)) return slantNames(row, measure)
  const sample = fitLine(row.names, n < SAMPLED_FROM ? 1 : floorRatio(Number(n), 40.0), WHOLE, row.fontSize, measure)
  if (row.mode === 'auto' && !standUpright(row, sample, measure)) return slantNames(row, measure)
  let every = 1
  while (row.mode === 'thin' && every < n && !standApart(row, sample, every)) every = every + 1

  return { rotate: 0.0, every, slantH: 0.0, left: row.left, names: row.names }
}

/**
 * Whether every k-th name, upright in the middle of its place, leaves a gap to
 * the next one. Each pair counts: a short name gives no room to the others,
 * because the places do not move. Of a sampled row the widest name stands for all.
 */
function standApart(row: NameRow, sample: NameLine, every: number): boolean {
  const n = row.names.length
  const step = (row.room / Number(n)) * Number(every)
  if (n >= SAMPLED_FROM) return sample.room + LABEL_GAP <= step
  let i = 0
  while (i + every < n) {
    const next = i + every
    const apart = next < row.at.length ? Math.abs(row.at[next]! - row.at[i]!) * row.room : step
    if ((sample.widths[i]! + sample.widths[next]!) / 2.0 + LABEL_GAP > apart) return false
    i = next
  }

  return true
}

/** Whether all names of bands have room upright: beside each other, and the outer two inside the chart. */
function standUpright(row: NameRow, sample: NameLine, measure: MeasureText): boolean {
  const n = row.names.length
  if (n < 2) return true
  const band = row.room / Number(n)

  return standApart(row, sample, 1) && sample.widths[0]! <= band + row.left * 2.0 && measure(row.names[n - 1]!, row.fontSize) <= band + row.right * 2.0
}

/**
 * Slanted names hang down to the left of their places. The plot moves to the
 * right until each of them begins in the chart, by half of its width at most.
 * Names that are still too close to each other are left out, and names that
 * would take more than their part of the height are shortened.
 */
function slantNames(row: NameRow, measure: MeasureText): NameFit {
  const n = row.names.length
  // Numbers are not shortened: a part of a number is another number.
  const limit = row.at.length > 0 ? WHOLE : (row.height * NAMES_SHARE) / 0.7071 - row.fontSize
  const end = row.left + row.room
  // Even slanted, a label needs about a line of horizontal room.
  const everyIn = (room: Double): number => ceilRatio(row.fontSize * 1.3 * Number(n), Math.max(1.0, room))
  let every = 0
  let next = everyIn(row.room)
  let left = row.left
  let line: NameLine = { names: row.names, widths: [], room: 0.0 }
  // A narrower plot has room for fewer names, so the names that are drawn are looked at again.
  while (next > every) {
    every = next
    left = row.left
    line = fitLine(row.names, every, limit, row.fontSize, measure)
    for (let k = 0; k < line.widths.length; k++) {
      const i = k * every
      const share = i < row.at.length ? row.at[i]! : (Number(i) + 0.5) / Number(n)
      const reach = (Math.min(line.widths[k]!, line.room) + row.fontSize / 2.0) * 0.7071
      // The place of a name moves with the plot, by less the further right it is.
      if (share < 1.0) left = Math.max(left, (reach - end * share) / (1.0 - share))
    }
    left = Math.min(left, row.left + row.room / 2.0)
    next = everyIn(end - left)
  }

  // A label slanted 45° spans (w + fontSize) * sin 45° below the axis.
  return { rotate: -45.0, every, slantH: Math.max(0.0, (line.room + row.fontSize) * 0.7071 - row.fontSize), left, names: line.names }
}

/** The part of a chart, of its width or its height, that names on one side of the plot take at most. */
export const NAMES_SHARE = 0.4

/** The room of names that are never shortened. */
const WHOLE = 1.0e9

/** Names on one side of a plot, one line for each that is drawn. */
export interface NameLine {
  /** The names as they are drawn, the long ones shortened. */
  names: string[]
  /** The width of each name that is drawn, before it is shortened. */
  widths: Double[]
  /** The length of the lines: that of the widest name, or what the names were shortened to. */
  room: Double
}

/**
 * Every k-th name, in lines of `room` pixels. A longer name is cut at its end.
 * Where two different names would look the same then, they are cut before the
 * place where they differ too, and where that is not enough, the lines are up
 * to half as long again.
 */
export function fitLine(names: string[], every: number, room: Double, fontSize: Double, measure: MeasureText): NameLine {
  const drawn: string[] = []
  const widths: Double[] = []
  let widest = 0.0
  let next = 0
  while (next < names.length) {
    const width = measure(names[next]!, fontSize)
    drawn.push(names[next]!)
    widths.push(width)
    if (width > widest) widest = width
    next = next + every
  }
  if (widest <= room) return { names, widths, room: widest }
  // How much of each name others share that look the same: nothing yet.
  let shared = drawn.map((_) => 0)
  let alike = shared
  let line = drawn
  let length = room
  let last = drawn
  // Names in groups, and groups in these, take a round each.
  for (let round = 0; round < 8; round++) {
    const before = shared
    const limit = round < 4 ? room : room * 1.5
    const short: string[] = []
    for (let i = 0; i < drawn.length; i++) {
      // A name that looked like no other one keeps its text while the lines have the same length.
      if (round % 4 > 0 && alike[i]! === 0) short.push(last[i]!)
      else short.push(widths[i]! > limit ? shortName(drawn[i]!, limit, before[i]!, fontSize, measure) : drawn[i]!)
    }
    last = short
    alike = sharedStarts(drawn, short)
    if (round < 4 || alike.length === 0) {
      line = short
      length = limit
    }
    if (alike.length === 0) break
    const found = alike
    shared = before.map((count, i) => (found[i]! > 0 ? found[i]! : count))
  }
  if (every === 1) return { names: line, widths, room: length }
  const fitted: string[] = []
  for (let i = 0; i < names.length; i++) fitted.push(i % every === 0 ? line[floorRatio(Number(i), Number(every))]! : names[i]!)

  return { names: fitted, widths, room: length }
}

/** For each name that looks like a different one: how many code units these names share at their start. Empty when there is none. */
function sharedStarts(names: string[], short: string[]): number[] {
  // The first name with each text, and at its place how much the others share with it.
  const first = new Map<string, number>()
  const shared: number[] = []
  let some = false
  for (let i = 0; i < names.length; i++) {
    const name = names[i]!
    const k = first.get(short[i]!) ?? i
    const other = names[k]!
    shared.push(0)
    if (k === i) first.set(short[i]!, i)
    if (name === other) continue
    let count = 0
    let over = name.length + 1
    while (count + 1 < over) {
      const half = floorRatio(Number(count + over), 2.0)
      if (name.slice(0, half) === other.slice(0, half)) count = half
      else over = half
    }
    shared[k] = shared[k]! > 0 ? Math.min(shared[k]!, count) : count
    some = true
  }

  return some ? short.map((text) => shared[first.get(text) ?? 0]!) : []
}

/**
 * Characters that stand on the one before them: accents, vowel signs and tone marks, the parts of a Korean syllable,
 * joiners. In pairs, where a range begins and where it has ended. A letter that is taken for one costs its place, no more.
 */
const MARKS: Double[] = [768.0, 880.0, 1155.0, 1162.0, 1425.0, 1480.0, 1552.0, 1563.0, 1611.0, 1632.0, 1648.0, 1649.0, 1750.0, 1774.0, 1840.0, 1867.0, 1958.0, 1969.0, 3457.0, 3460.0, 3530.0, 3552.0, 3633.0, 3643.0, 3655.0, 3663.0, 3761.0, 3773.0, 3784.0, 3791.0, 3953.0, 3976.0, 3981.0, 4029.0, 4141.0, 4159.0, 4448.0, 4608.0, 6068.0, 6100.0, 6155.0, 6160.0, 7616.0, 7680.0, 8204.0, 8206.0, 8400.0, 8433.0, 12330.0, 12336.0, 12441.0, 12443.0, 65024.0, 65040.0, 65056.0, 65072.0, 65438.0, 65440.0]

/** The place of a sign in its script: the scripts of India have the same ones, in blocks of 128. Anywhere else it is -1. */
function indicPlace(code: Double): Double {
  return code >= 2304.0 && code < 3456.0 ? code - Number(floorRatio(code, 128.0)) * 128.0 : -1.0
}

function isMark(code: Double): boolean {
  if (code < 768.0) return false
  const place = indicPlace(code)
  if (place >= 0.0) return place < 4.0 || (place >= 58.0 && place < 96.0) || place === 98.0 || place === 99.0 || (place >= 112.0 && place < 118.0)
  let borders = 0
  while (borders < MARKS.length && MARKS[borders]! <= code) borders = borders + 1

  return borders % 2 === 1
}

/** Whether the emoji at `at` belongs to what is before it: the color of a skin, or the second letter of a flag. */
function joinsEmoji(text: string, at: number): boolean {
  const half = text.charCodeAt(at + 1)
  if (half < 56806.0 || half > 56831.0) return half >= 57339.0
  let letters = 0
  let before = at - 2
  while (before >= 0 && text.charCodeAt(before) === 55356.0 && text.charCodeAt(before + 1) >= 56806.0 && text.charCodeAt(before + 1) <= 56831.0) {
    letters = letters + 1
    before = before - 2
  }

  return letters % 2 === 1
}

/** Whether a cut at `at` goes through what a reader sees as one character. */
function insideCharacter(text: string, at: number): boolean {
  const next = text.charCodeAt(at)
  const before = text.charCodeAt(at - 1)
  if (next < 768.0 && before < 768.0) return false
  // The second half of an emoji or of another rare character.
  if (next >= 56320.0 && next < 57344.0) return true
  // After a joiner, and after a sign that ties two consonants of India, Burma or Cambodia.
  if (before === 8205.0 || before === 4153.0 || before === 6098.0 || indicPlace(before) === 77.0) return true
  if (next === 55356.0 && at + 1 < text.length) return joinsEmoji(text, at)

  // 56128 begins the letters in the flags of England, Scotland and Wales.
  return next === 56128.0 || isMark(next)
}

/** The start of a text, at most `count` code units: an accent stays with its letter, and an emoji of several parts stays whole. */
export function startOf(text: string, count: number): string {
  let end = Math.min(count, text.length)
  while (end > 0 && end < text.length && insideCharacter(text, end)) end = end - 1

  return text.slice(0, end)
}

/**
 * `count` code units of a name with an ellipsis: its start, or two parts of it
 * when other names share the first `shared` units. The second part begins with
 * the word in which they differ.
 */
function cutName(name: string, count: number, shared: number): string {
  const third = floorRatio(Number(count), 3.0)
  let from = shared
  // The characters between the words of a name, a link or a date come before the digits and letters.
  while (from > 0 && shared - from < third && name.charCodeAt(from - 1) >= 48.0) from = from - 1
  const rest = name.slice(startOf(name, from).length)
  const part = startOf(rest, Math.min(rest.length, count - third))
  if (shared === 0 || part === '') return `${startOf(name, count)}...`

  return `${startOf(name, Math.min(from, count - part.length))}...${part}${part.length < rest.length ? '...' : ''}`
}

/** As much of a name as fits into `room` with an ellipsis; `shared` as in `cutName`. */
export function shortName(name: string, room: Double, shared: number, fontSize: Double, measure: MeasureText): string {
  let fits = 0
  let over = name.length
  while (fits + 1 < over) {
    const half = floorRatio(Number(fits + over), 2.0)
    if (measure(cutName(name, half, shared), fontSize) <= room) fits = half
    else over = half
  }

  return cutName(name, fits, shared)
}

/**
 * The labels under a plot, for every chart that has some: upright in the middle
 * of their places, or slanted, with their end there and the text down to the left.
 */
export function labelsBelow(ticks: Tick[], every: number, rotate: Double, y: Double, theme: ChartTheme): DrawCmd[] {
  const out: DrawCmd[] = []
  for (let i = 0; i < ticks.length; i++) {
    if (i % every !== 0) continue
    const tick = ticks[i]!
    const at: Pt = { x: tick.pos, y }
    if (rotate !== 0.0) out.push({ kind: 'text', text: tick.label, at, fill: theme.label, size: theme.fontSize, align: 'end', baseline: 'middle', rotate })
    else out.push({ kind: 'text', text: tick.label, at, fill: theme.label, size: theme.fontSize, align: 'middle', baseline: 'top' })
  }

  return out
}

/** For `count` names below each other: every how many of them has a line of its own in `height`. */
export function fitRows(count: number, height: Double, fontSize: Double): number {
  if (count < 1 || height <= 0.0) return 1
  const bandH = height / count
  const perLabel = fontSize + 2.0

  return bandH < perLabel ? ceilRatio(perLabel, bandH) : 1
}

export function computeLayout(cfg: LayoutConfig, measure: MeasureText): PlotLayout {
  const padTop = 8.0
  const padRight = 12.0
  const tickLen = 4.0
  // Tick density follows the chart's size (see `valueTickTarget`); decided
  // once so the gutter-sizing pass, the final pass and the domain's nicing
  // all use the same step.
  const yCount = cfg.yTickCount > 0.0 ? cfg.yTickCount : valueTickTarget(cfg.width, cfg.height, cfg.fontSize, cfg.horizontal === true)
  const titleH = cfg.fontSize + LABEL_GAP
  const isLog = cfg.yLog === true
  const hasViewY = cfg.yViewTicks !== undefined
  const hasViewX = cfg.xViewTicks !== undefined
  const logMin = cfg.yLogMin ?? 1.0
  const logMax = cfg.yLogMax ?? 10.0

  // The numeric x ticks over a pixel range: view (log / sqrt / symlog), calendar steps, or the nice ladder.
  const numericXTicks = (r0: Double, r1: Double, count: Double): Tick[] =>
    hasViewX
      ? (cfg.xViewTicks?.(cfg.xViewReal ?? cfg.xDomain, cfg.xDomain.inverse === true ? r1 : r0, cfg.xDomain.inverse === true ? r0 : r1, count, cfg.xFormat) ?? [])
      : cfg.xTime === true
        ? timeTicks(cfg.xDomain, r0, r1, count, cfg.xFormat)
        : makeTicks(cfg.xDomain, r0, r1, count, cfg.xFormat)

  // The y-side value ticks, over a pixel range. Three labellings share one
  // domain: the linear ladder, the calendar steps, and the log view's
  // decades — chosen once here so the provisional (gutter-sizing) pass and
  // the final pass cannot disagree.
  const valueTicksY = (r0: Double, r1: Double): Tick[] =>
    hasViewY
      ? (cfg.yViewTicks?.(cfg.yViewReal ?? cfg.yDomain, cfg.yDomain.inverse === true ? r1 : r0, cfg.yDomain.inverse === true ? r0 : r1, yCount, cfg.yFormat) ?? [])
      : isLog
      ? logViewTicks(logMin, logMax, cfg.yDomain.inverse === true ? r1 : r0, cfg.yDomain.inverse === true ? r0 : r1, cfg.yFormat)
      : cfg.yTime === true
        ? timeTicks(cfg.yDomain, r0, r1, yCount, cfg.yFormat)
        : makeTicks(cfg.yDomain, r0, r1, yCount, cfg.yFormat)

  const xTitleH = cfg.xTitle !== undefined && cfg.xTitle !== '' && cfg.showXAxis ? titleH : 0.0
  // The room under the plot, without the slant of names.
  const below = (cfg.showXAxis ? cfg.fontSize + LABEL_GAP + tickLen : 0.0) + xTitleH

  // Provisional y-side labels, purely to size the left gutter. Vertical
  // charts measure VALUE labels there; a horizontal chart puts CATEGORIES on
  // the y axis, so it measures those instead — long category names are the
  // reason horizontal bars exist, and a gutter sized for numbers would clip
  // every one of them.
  // A horizontal chart with a numeric x axis (and no categories) puts the numeric ticks down the y side.
  const numericY = cfg.categories.length === 0 && cfg.xNumeric === true
  const flat = cfg.horizontal === true
  const sideNames = flat && !numericY
  const sideLabels = !cfg.showYAxis
    ? []
    : sideNames
      ? cfg.categories
      : (flat ? numericXTicks(0.0, cfg.height, autoTickCount(cfg.height, Y_TICK_SPACING)) : valueTicksY(cfg.height, 0.0)).map((t) => t.label)
  // Category bands too narrow for a line of text draw every k-th label, and only those are measured.
  const yEvery = sideNames ? fitRows(cfg.categories.length, Math.max(1.0, cfg.height - padTop - below), cfg.fontSize) : 1
  const side = fitLine(sideLabels, yEvery, sideNames ? cfg.width * NAMES_SHARE : WHOLE, cfg.fontSize, measure)

  const yTitleH = cfg.yTitle !== undefined && cfg.yTitle !== '' && cfg.showYAxis ? titleH : 0.0
  const yBand = (cfg.showYAxis ? side.room + LABEL_GAP + tickLen : 0.0) + yTitleH

  // Coalesced before the guard (the Swift-narrowing idiom used throughout):
  // the sentinel domain is never read unless `hasY2` is true.
  const y2dom = cfg.y2Domain ?? { min: 0.0, max: 1.0 }
  const hasY2 = cfg.y2Domain !== undefined && cfg.horizontal !== true && cfg.showYAxis
  let widest2 = 0.0
  if (hasY2) {
    for (const label of makeTicks(y2dom, cfg.height, 0.0, yCount, cfg.y2Format).map((t) => t.label)) {
      const w = measure(label, cfg.fontSize)
      if (w > widest2) widest2 = w
    }
  }
  const y2TitleH = hasY2 && cfg.y2Title !== undefined && cfg.y2Title !== '' ? titleH : 0.0
  const left = yBand
  const right = (hasY2 ? widest2 + LABEL_GAP + tickLen : padRight) + y2TitleH + (cfg.rightReserve ?? 0.0)

  // The x labels get the room that is left. Whether they FIT decides the
  // bottom gutter — a rotated label needs its slant's height — so the
  // labels are provisionally laid out over the width the plot will have,
  // measured, and the mode is chosen before the plot rect exists.
  const provisionalW = Math.max(0.0, cfg.width - left - right)
  const xCount = cfg.xTickCount > 0.0 ? cfg.xTickCount : autoTickCount(provisionalW, X_TICK_SPACING)
  const hasNames = cfg.showXAxis && cfg.horizontal !== true
  const xNumbers = hasNames && cfg.categories.length === 0 ? numericXTicks(0.0, provisionalW, xCount) : []
  const mode = cfg.xLabels ?? 'auto'
  // Numbers are read in their order, so a number that is left out is not missed: they stay upright.
  const fit = fitNames(
    {
      names: hasNames && cfg.categories.length > 0 ? cfg.categories : xNumbers.map((t) => t.label),
      at: xNumbers.map((t) => t.pos / provisionalW),
      left,
      room: provisionalW,
      right,
      height: cfg.height,
      fontSize: cfg.fontSize,
      mode: mode === 'auto' && cfg.categories.length === 0 ? 'thin' : mode,
    },
    measure,
  )

  // An upright VALUE label is centred on its tick, so the ones at the ends
  // of the axis hang past the plot by up to half their width. The slim right
  // gutter (12px) and a left one sized for the y labels alone (0 with the y
  // axis hidden) do not hold a wide label ("300 ms", "$1.2M"), and the
  // canvas clipped it. The overhangs are measured on the provisional ticks
  // and the gutters widened to hold them, plus the label gap, so an end
  // label never touches the canvas edge. Category ticks sit mid-band; the
  // room for slanted names comes with `fit.left`.
  let edgeLeft = 0.0
  let edgeRight = 0.0
  if (cfg.showXAxis && fit.rotate === 0.0 && (cfg.horizontal === true || cfg.categories.length === 0)) {
    const edgeTicks = cfg.horizontal === true
      ? makeTicks(cfg.yDomain, 0.0, provisionalW, yCount, cfg.yFormat)
      : xNumbers
    for (const tick of edgeTicks) {
      const half = measure(tick.label, cfg.fontSize) / 2.0
      const overLeft = half - tick.pos + LABEL_GAP
      const overRight = tick.pos + half - provisionalW + LABEL_GAP
      if (half > tick.pos && overLeft > edgeLeft) edgeLeft = overLeft
      if (tick.pos + half > provisionalW && overRight > edgeRight) edgeRight = overRight
    }
  }
  const leftG = Math.max(fit.left, edgeLeft)
  const rightG = Math.max(right, edgeRight)

  const bottom = below + fit.slantH
  const gutters: Gutters = { left: leftG, right: rightG, top: padTop, bottom }

  const plot: Rect = {
    x: leftG,
    y: padTop,
    w: Math.max(0.0, cfg.width - leftG - rightG),
    h: Math.max(0.0, cfg.height - padTop - bottom),
  }

  if (flat) {
    // Flipped frame: category bands run down the y axis, the VALUE domain
    // runs along x. The value ticks reuse the y domain — that is where the
    // data lives — and the same formatter, so a chart flipped horizontal
    // keeps its "$3.2K" labels without re-wiring anything.
    // A numeric x axis (`xValues`, no categories) puts its own ticks down the y axis.
    const bandY = numericY ? numericXTicks(plot.y, plot.y + plot.h, autoTickCount(plot.h, Y_TICK_SPACING)) : bandTicksY(side.names, plot)
    const yTicks = cfg.showYAxis ? bandY : []
    const xTicks = cfg.showXAxis
      ? makeTicks(cfg.yDomain, plot.x, plot.x + plot.w, yCount, cfg.yFormat)
      : []

    return { plot, xTicks, yTicks, y2Ticks: [], xDomainUsed: cfg.xDomain, xLabelRotate: 0.0, xLabelEvery: 1, yLabelEvery: yEvery, gutters }
  }

  // y grows DOWNWARD in screen space, so the domain min maps to the plot's
  // bottom edge and the max to its top — the range is deliberately inverted.
  const yTicks = cfg.showYAxis ? valueTicksY(plot.y + plot.h, plot.y) : []

  const xTicks = cfg.showXAxis
    ? cfg.categories.length > 0
      ? bandTicks(fit.names, plot)
      : numericXTicks(plot.x, plot.x + plot.w, xCount)
    : []

  const y2Ticks = hasY2
    ? makeTicks(y2dom, plot.y + plot.h, plot.y, yCount, cfg.y2Format)
    : []

  return { plot, xTicks, yTicks, y2Ticks, xDomainUsed: cfg.xDomain, xLabelRotate: fit.rotate, xLabelEvery: fit.every, yLabelEvery: 1, gutters }
}

/** An INT quotient and the same quotient as a Double, built together. */
interface IntRatio {
  k: number
  kd: Double
}

/**
 * `floor(num / den)` as an INT and a Double, by binary decomposition over
 * powers of two — the native subset has no Double→Int assignment, and the
 * counting loop this replaced was capped (at 200 and 1000), which is how a
 * 100,000-category axis drew 500 overlapping labels instead of ~50.
 */
function intRatio(num: Double, den: Double): IntRatio {
  if (!(den > 0.0) || !(num >= den)) return { k: 0, kd: 0.0 }
  const pows: number[] = []
  const powsD: Double[] = []
  let p = 1
  let pd = 1.0
  while (pd * den <= num && pows.length < 30) {
    pows.push(p)
    powsD.push(pd)
    p = p + p
    pd = pd + pd
  }
  let k = 0
  let kd = 0.0
  const m = pows.length
  for (let q = 0; q < m; q++) {
    const j = m - 1 - q
    const nd = kd + powsD[j]!
    if (nd * den <= num) {
      k = k + pows[j]!
      kd = nd
    }
  }

  return { k, kd }
}

/** `floor(num / den)` as an INT (see `intRatio`). */
function floorRatio(num: Double, den: Double): number {
  return intRatio(num, den).k
}

/** `ceil(need / room)` as an INT, at least 1 (see `intRatio`). */
function ceilRatio(need: Double, room: Double): number {
  if (!(room > 0.0)) return 1
  const r = intRatio(need, room)
  if (r.kd * room < need) return r.k + 1

  return r.k > 0 ? r.k : 1
}

/** One tick per category, centred on its band. */
/** Band ticks down the Y axis — the horizontal frame's category labels. */
export function bandTicksY(categories: string[], plot: Rect): Tick[] {
  const n = categories.length
  const out: Tick[] = []
  if (n === 0) return out
  const bh = plot.h / n
  for (let i = 0; i < n; i++) {
    out.push({
      value: i,
      pos: plot.y + bh * (i + 0.5),
      label: categories[i]!,
    })
  }

  return out
}

export function bandTicks(categories: string[], plot: Rect): Tick[] {
  const n = categories.length
  const out: Tick[] = []
  if (n === 0) return out
  const bw = plot.w / n
  for (let i = 0; i < n; i++) {
    out.push({
      value: i,
      pos: plot.x + bw * (i + 0.5),
      label: categories[i]!,
    })
  }

  return out
}

/**
 * Bar rects across a band scale.
 *
 * `gapRatio` is the fraction of each band left as gap, so bars keep their
 * proportions at any width instead of being sized by an absolute pixel gap that
 * looks right at one size only. Clamped below 1 so a caller passing 1.0 cannot
 * produce zero-width bars.
 */
export function layoutBars(
  values: Double[],
  plot: Rect,
  yDomain: Domain,
  gapRatio: Double,
  barWidth?: Double,
): Rect[] {
  const n = values.length
  const out: Rect[] = []
  if (n === 0) return out
  const ratio = gapRatio < 0.0 ? 0.0 : gapRatio > 0.9 ? 0.9 : gapRatio
  const band = plot.w / n
  const bw = barThickness(band * (1.0 - ratio), 1.0, 0.0, barWidth)
  // Bars are measured from the axis' zero line, so a negative value draws
  // downward from it rather than up from the floor.
  const zero = zeroLine(yDomain)
  const zeroY = yPx(yDomain, plot, zero)
  for (let i = 0; i < n; i++) {
    const raw = values[i]!
    // A gap is a zero-height bar at the zero line: it draws nothing and no
    // pointer can land in it, which is what "no measurement" should look like.
    // An infinity is a gap too — scaled it is an infinite rect.
    const v = isFiniteNumber(raw) ? raw : zero
    const vy = yPx(yDomain, plot, v)
    const top = vy < zeroY ? vy : zeroY
    const h = Math.abs(zeroY - vy)
    out.push({ x: plot.x + band * i + (band - bw) / 2.0, y: top, w: bw, h })
  }

  return out
}

/**
 * Points for a line or area series on a category axis: each at its BAND
 * centre, where the category's label and a bar in the same band sit
 * (ECharts' default, `boundaryGap: true`).
 */
export function layoutSeriesPoints(values: Double[], plot: Rect, yDomain: Domain): Pt[] {
  const n = values.length
  const out: Pt[] = []
  if (n === 0) return out
  const band = plot.w / n
  for (let i = 0; i < n; i++) {
    out.push({
      x: plot.x + band * i + band / 2.0,
      y: yPx(yDomain, plot, values[i]!),
    })
  }

  return out
}

/**
 * Points spaced edge to edge: the first on the plot's left edge, the last on
 * its right (ECharts' `boundaryGap: false`, and a navigator's data shadow).
 */
export function layoutSeriesPointsEdge(values: Double[], plot: Rect, yDomain: Domain): Pt[] {
  const n = values.length
  const out: Pt[] = []
  if (n === 0) return out
  if (n === 1) {
    out.push({ x: plot.x + plot.w / 2.0, y: yPx(yDomain, plot, values[0]!) })
    return out
  }
  for (let i = 0; i < n; i++) {
    out.push({
      x: plot.x + (i / (n - 1)) * plot.w,
      y: yPx(yDomain, plot, values[i]!),
    })
  }

  return out
}

/**
 * Series points placed by their own x VALUES rather than by index.
 *
 * `layoutSeriesPoints` spaces points evenly, which is right for a categorical
 * axis and WRONG for a time series: readings on Jan 1, Jan 2 and Mar 1 drawn at
 * even spacing say the gap between the first two equals the gap to the third.
 * That is not a styling difference, it is the chart stating something false
 * about the data — the reason a time axis is a correctness feature and not a
 * cosmetic one.
 *
 * `xs` and `values` are index-aligned; a mismatch takes the shorter of the two
 * rather than reading past the end, because a caller whose accessors disagree
 * should get a short chart, not a crash or a NaN coordinate.
 */
/**
 * `layoutSeriesPoints` on the flipped frame: the value runs along x and the
 * datum sits at its BAND centre down y.
 *
 * Bands rather than the vertical version's edge-to-edge spread, because the
 * horizontal frame is a category axis by construction — `layoutBarsH` places
 * its bars on bands, and a marker that did not agree with them would float
 * between two bars.
 */
export function layoutSeriesPointsH(values: Double[], plot: Rect, vDomain: Domain): Pt[] {
  const n = values.length
  const out: Pt[] = []
  if (n === 0) return out
  const band = plot.h / n
  for (let i = 0; i < n; i++) {
    out.push({
      x: xPx(vDomain, plot, values[i]!),
      y: plot.y + band * i + band / 2.0,
    })
  }

  return out
}

export function layoutSeriesPointsAt(
  values: Double[],
  xs: Double[],
  plot: Rect,
  yDomain: Domain,
  xDomain: Domain,
): Pt[] {
  const n = Math.min(values.length, xs.length)
  const out: Pt[] = []
  for (let i = 0; i < n; i++) {
    out.push({
      x: xPx(xDomain, plot, xs[i]!),
      y: yPx(yDomain, plot, values[i]!),
    })
  }

  return out
}

/**
 * Horizontal bars — one per datum, measured RIGHTWARD from the zero line.
 * The mirror of `layoutBars` with the axes swapped: bands run down the plot,
 * values run along it, and a negative value extends left of the zero line.
 */
export function layoutBarsH(
  values: Double[],
  plot: Rect,
  vDomain: Domain,
  gapRatio: Double,
  barWidth?: Double,
): Rect[] {
  const n = values.length
  const out: Rect[] = []
  if (n === 0) return out
  const ratio = gapRatio < 0.0 ? 0.0 : gapRatio > 0.9 ? 0.9 : gapRatio
  const band = plot.h / n
  const bh = barThickness(band * (1.0 - ratio), 1.0, 0.0, barWidth)
  const zero = zeroLine(vDomain)
  const zeroX = xPx(vDomain, plot, zero)
  for (let i = 0; i < n; i++) {
    const raw = values[i]!
    const v = isFiniteNumber(raw) ? raw : zero
    const vx = xPx(vDomain, plot, v)
    const left = vx < zeroX ? vx : zeroX
    out.push({
      x: left,
      y: plot.y + band * i + (band - bh) / 2.0,
      w: Math.abs(vx - zeroX),
      h: bh,
    })
  }

  return out
}

/** Index of the bar containing a point, or -1. */
export function hitBar(bars: Rect[], px: Double, py: Double): number {
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!
    if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) return i
  }

  return -1
}

/**
 * Index of the series point nearest a given x, or -1 for an empty series.
 * Nearest-by-x rather than nearest-by-distance because that is what a tooltip
 * wants: sweeping horizontally should select the point under the cursor's
 * column regardless of how far the pointer sits from the line vertically.
 */
export function hitNearestX(points: Pt[], px: Double): number {
  if (points.length === 0) return -1
  let best = 0
  let bestD = Math.abs(points[0]!.x - px)
  for (let i = 1; i < points.length; i++) {
    const d = Math.abs(points[i]!.x - px)
    if (d < bestD) {
      bestD = d
      best = i
    }
  }

  return best
}
