// Scales and ticks — the arithmetic every mark sits on.

import { groupThousands, plain } from './format'
import type { Formatter } from './format'
import type { Domain, Tick, Double, Rect } from './types'

/**
 * Map a domain value onto a pixel range.
 *
 * A degenerate domain (`min === max`, i.e. a flat series or a single point) maps
 * everything to the range midpoint rather than dividing by zero. Returning NaN
 * there would poison every downstream coordinate and surface as an invisible
 * chart rather than an error.
 */
export function scaleLinear(d: Domain, r0: Double, r1: Double, v: Double): Double {
  const span = d.max - d.min
  if (span === 0.0) return (r0 + r1) / 2.0
  if (d.inverse === true) return r1 + ((v - d.min) / span) * (r0 - r1)

  return r0 + ((v - d.min) / span) * (r1 - r0)
}

/**
 * The pixel row of `v` on a plot's value-up axis: the domain's low end at the
 * plot's bottom, its high end at the top. EVERY y position the engine draws or
 * hits goes through here (and `xPx` for the horizontal one), so how an axis maps
 * a value to a pixel is decided in one place.
 */
export function yPx(d: Domain, plot: Rect, v: Double): Double {
  return scaleLinear(d, plot.y + plot.h, plot.y, v)
}

/** The pixel column of `v` on a plot's left-to-right axis: the domain's low end at the left. */
export function xPx(d: Domain, plot: Rect, v: Double): Double {
  return scaleLinear(d, plot.x, plot.x + plot.w, v)
}

/**
 * The value a bar, a stack or a stacked area starts from: zero, or the end of the axis nearer to it when zero is
 * outside the domain. Bars of a chart with only negative values hang from it.
 */
export function zeroLine(d: Domain): Double {
  // A domain set by hand can run from its high end to its low one.
  const low = Math.min(d.min, d.max)
  const high = Math.max(d.min, d.max)
  if (low > 0.0) return low

  return high < 0.0 ? high : 0.0
}

/**
 * Round a raw step up to a "nice" one — 1, 2, 5 or 10 times a power of ten.
 * The standard axis-labelling choice: those are the steps whose multiples read
 * as round numbers to a human.
 */
export function niceStep(raw: Double): Double {
  if (raw <= 0.0) return 1.0
  const mag = Math.pow(10.0, Math.floor(Math.log10(raw)))
  const norm = raw / mag
  let m = 10.0
  if (norm <= 1.0) m = 1.0
  else if (norm <= 2.0) m = 2.0
  else if (norm <= 5.0) m = 5.0

  return m * mag
}

/**
 * Extend a domain outward to land on nice step boundaries, so the axis starts
 * and ends on a round number instead of on the data's exact extremes.
 */
export function niceDomain(d: Domain, targetCount: Double): Domain {
  if (d.max === d.min) {
    // A flat series still deserves a readable axis: give it a unit of room.
    return { min: d.min - 0.5, max: d.max + 0.5 }
  }
  const step = niceStep((d.max - d.min) / targetCount)
  return {
    min: Math.floor(d.min / step) * step,
    max: Math.ceil(d.max / step) * step,
  }
}

/**
 * Is `v` a finite number? Written for the native subset: `Number.isFinite`
 * has no lowering in the engine, but a NaN is the only value not equal to
 * itself and an infinity is the only one whose self-difference is NaN — so
 * the two comparisons ARE the check, on every target.
 */
export function isFiniteNumber(v: Double): boolean {
  return v === v && v - v === 0.0 // lgtm[js/identical-operand]
}

/**
 * Ticks across a domain, positioned along a pixel range.
 *
 * `count` is a TARGET, not a guarantee — the whole point of nice steps is that
 * the step wins and the count lands near what was asked. The loop is bounded
 * independently of the step so a pathological domain cannot spin: a caller
 * passing a domain spanning 1e300 would otherwise generate ticks until it ran
 * out of memory.
 */
export function makeTicks(
  d: Domain,
  r0: Double,
  r1: Double,
  count: Double,
  format?: Formatter,
): Tick[] {
  const out: Tick[] = []
  if (count <= 0.0) return out
  // A non-finite bound has no ticks: the loop below would step NaN 1000
  // times (or Infinity zero times past `first`) and emit a thousand NaN
  // labels for a domain that was never a domain.
  if (!isFiniteNumber(d.min) || !isFiniteNumber(d.max)) return out
  const span = d.max - d.min
  if (span <= 0.0) {
    const one = format ?? groupThousands
    out.push({ value: d.min, pos: scaleLinear(d, r0, r1, d.min), label: one(d.min) })
    return out
  }
  const fixed = d.step ?? 0.0
  const step = fixed > 0.0 ? fixed : niceStep(span / count)
  // The default label groups thousands (60,000) and carries as many decimals
  // as the STEP needs: with a fixed three, a 0.0002-step axis read
  // "0, 0, 0, 0.001, …".
  const fmt = format ?? ((x: Double): string => formatTickStep(x, step))
  const first = Math.ceil(d.min / step) * step
  // With a fixed step (ECharts' interval) a bound that is not a multiple of it
  // is a tick of its own, as ECharts draws a pinned `min` / `max`.
  const eps = step * 0.000001
  if (fixed > 0.0 && first > d.min + eps) out.push({ value: d.min, pos: scaleLinear(d, r0, r1, d.min), label: fmt(d.min) })
  const maxTicks = 1000
  let i = 0
  let last = d.min
  while (i < maxTicks) {
    const v = first + step * i
    if (v > d.max + eps) break
    out.push({ value: v, pos: scaleLinear(d, r0, r1, v), label: fmt(v) })
    last = v
    i = i + 1
  }
  if (fixed > 0.0 && last < d.max - eps) out.push({ value: d.max, pos: scaleLinear(d, r0, r1, d.max), label: fmt(d.max) })

  return out
}

/**
 * Default tick label. Trims the float noise that `1.1 - 1.0` style arithmetic
 * leaves behind — a tick computed as 0.30000000000000004 must read "0.3".
 */
export function formatTick(v: Double): string {
  return plain(v)
}

/**
 * A tick label at the precision `step` needs — `formatTick` for ordinary
 * steps, the step's own decimals below 0.001 (snapped, so float noise from
 * `first + step * i` never leaks into the label), exponent notation past the
 * range a decimal string reads well in.
 */
export function formatTickStep(v: Double, step: Double): string {
  const p = stepPrecision(step)
  // Ordinary steps group thousands, as a value axis reads (60,000).
  if (p <= 3.0) return groupThousands(v)
  const snapped = roundTo(v, p)
  const mag = Math.abs(snapped)
  if (mag < step * 0.000001) return '0'
  if (mag < 0.0001) return plain(snapped)

  return `${snapped}`
}

/** The min/max of the FINITE values of a series, or a unit domain when there are none (empty, or all NaN/Infinity). */
export function extent(values: Double[]): Domain {
  let seen = false
  let lo = 0.0
  let hi = 1.0
  for (const v of values) {
    if (!isFiniteNumber(v)) continue
    if (!seen) {
      lo = v
      hi = v
      seen = true
    } else {
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
  }
  if (!seen) return { min: 0.0, max: 1.0 }

  return { min: lo, max: hi }
}

/** The decimals a step needs (ECharts' `getIntervalPrecision`, simplified to the step's own digits). */
export function stepPrecision(step: Double): Double {
  if (!(step > 0.0)) return 0.0
  const e = Math.floor(Math.log10(step))
  return e >= 0.0 ? 0.0 : -e + 1.0
}

/** `v` rounded to `digits` decimals. */
export function roundTo(v: Double, digits: Double): Double {
  const k = Math.pow(10.0, digits)
  return Math.floor(v * k + 0.5) / k
}

/**
 * The thickness of one of `k` bars sharing a band `slot`: they abut when `gap`
 * (the space between bars, a fraction of a bar) is 0, and `barWidth` (px, when
 * positive) is a ceiling on the result. Unset, a bar fills its share of the slot.
 */
export function barThickness(slot: Double, k: Double, gap: Double, barWidth?: Double): Double {
  const natural = slot / (k + (k - 1.0) * gap)
  const w = barWidth ?? 0.0

  return w > 0.0 && w < natural ? w : natural
}

/** A share, held between 0 and 1. */
export function clamp01(v: Double): Double {
  return v < 0.0 ? 0.0 : v > 1.0 ? 1.0 : v
}
