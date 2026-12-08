/**
 * `formatDuration`: unit numbers (`Intl.NumberFormat` unit style) joined by an
 * `Intl.ListFormat` unit list wherever that text equals `Intl.DurationFormat`'s
 * for the locale and style (checked once per formatter), `Intl.DurationFormat`
 * where CLDR defines the two differently, and the composed text when the runtime
 * has no `Intl.DurationFormat`.
 */
import type { KindDef } from './formatter'
import { clearTable, construct, createTable, guarded, resolve } from './cache'
import { badLocale, fallbackOf, fallbackText } from './number'
import { describe, programmerError, quote, warnInvalid } from './warn'
import type { Duration, DurationInput, DurationOptions, DurationStyle } from './types'

const STYLES = ['long', 'short', 'narrow', 'digital'] as const

interface DurationFormatLike {
  format(duration: Duration): string
}

type DurationFormatCtor = new (locale: string | undefined, options?: object) => DurationFormatLike

const UNITS = ['years', 'months', 'weeks', 'days', 'hours', 'minutes', 'seconds', 'milliseconds'] as const
const UNIT_NAMES = ['year', 'month', 'week', 'day', 'hour', 'minute', 'second', 'millisecond'] as const

/** Everything needed to format one (locale, options) shape. Built once, cached. */
interface DurationPack {
  readonly locale: string
  readonly style: DurationStyle
  readonly largest: number
  readonly fractionalDigits: number | undefined
  /** Index into {@link UNIT_NAMES} of the finest unit shown, or `undefined` for the default (seconds, milliseconds only below one second). */
  readonly smallest: number | undefined
  /** `Intl.DurationFormat`, or `undefined` when the runtime has none (checked when the pack is built). */
  readonly native: DurationFormatLike | undefined
  readonly units: (Intl.NumberFormat | undefined)[]
  list: Intl.ListFormat | undefined
  digits: Intl.NumberFormat | undefined
  /**
   * Whether unit numbers joined by a list give exactly the native text for this locale and style, decided once by
   * {@link probeComposed}. `Intl.DurationFormat.format` costs tens of microseconds per call in V8, the composed text
   * about one; where CLDR defines the two differently (Arabic, Hindi) the native text is kept.
   */
  composed: boolean | undefined
  /** Per unit, the text of the integers below {@link UNIT_TEXT_LIMIT}, exactly as `Intl.NumberFormat` produced it. */
  readonly unitText: (string[] | undefined)[]
  /**
   * The unit list's separators by item count (index n holds the n - 1 separators of an n-item list), or `null` when
   * the locale's list text depends on the items themselves, where every list goes through `Intl.ListFormat`.
   */
  separators: (string[] | undefined)[] | null | undefined
  /** Digital style: the two-digit and the plain text of small integers (see {@link digitsText}). */
  paddedText: string[] | undefined
  plainText: string[] | undefined
}

/** Unit texts are kept for integers below this: hours, minutes, seconds and milliseconds of a duration all are. */
const UNIT_TEXT_LIMIT = 1000

function nativeCtor(): DurationFormatCtor | undefined {
  const c: unknown = Reflect.get(Intl, 'DurationFormat')
  return typeof c === 'function' ? (c as DurationFormatCtor) : undefined
}

function badOptions(error: unknown): Error {
  return programmerError(
    'formatDuration',
    `${error instanceof Error ? error.message : String(error)}. Options: style 'long' | 'short' | 'narrow' | 'digital', largest a positive integer, smallest a unit name.`,
  )
}

const durationTable = /* @__PURE__ */ createTable<DurationPack>(/* @__PURE__ */ guarded((locale, _variant, options) => {
  const o: DurationOptions =
    options === undefined ? {} : typeof options === 'string' ? { style: options as DurationStyle } : options
  const style = o.style ?? 'short'
  if (!(STYLES as readonly string[]).includes(style)) {
    throw programmerError('formatDuration', `unknown style ${quote(style)}. Use 'long', 'short', 'narrow' or 'digital'.`)
  }
  if (o.largest !== undefined && !(Number.isInteger(o.largest) && o.largest >= 1)) {
    throw programmerError('formatDuration', `largest must be a positive integer (the number of units to show), got ${describe(o.largest)}.`)
  }
  let smallest: number | undefined
  if (o.smallest !== undefined) {
    smallest = (UNIT_NAMES as readonly string[]).indexOf(o.smallest)
    if (smallest < 0) {
      throw programmerError('formatDuration', `unknown smallest unit ${quote(o.smallest)}. Use ${UNIT_NAMES.map((u) => `'${u}'`).join(', ')}.`)
    }
  }
  if (o.fractionalDigits !== undefined && !(Number.isInteger(o.fractionalDigits) && o.fractionalDigits >= 0 && o.fractionalDigits <= 9)) {
    throw programmerError('formatDuration', `fractionalDigits must be an integer from 0 to 9, got ${describe(o.fractionalDigits)}.`)
  }
  // The digital style is written here (one convention in every runtime); only the word styles use Intl.DurationFormat.
  const Ctor = style === 'digital' ? undefined : nativeCtor()
  const native =
    Ctor === undefined
      ? undefined
      : construct(
          (l, opts) => new Ctor(l, opts),
          locale,
          { style, ...(o.fractionalDigits === undefined ? {} : { fractionalDigits: o.fractionalDigits }) },
          badOptions,
          badLocale('formatDuration'),
        )

  return {
    locale,
    style,
    largest: o.largest ?? 8,
    fractionalDigits: o.fractionalDigits,
    smallest,
    native,
    units: [undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined],
    list: undefined,
    digits: undefined,
    composed: undefined,
    unitText: [undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined],
    separators: undefined,
    paddedText: undefined,
    plainText: undefined,
  }
}))

function numberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  return construct((l, o) => new Intl.NumberFormat(l, o), locale, options, badOptions, badLocale('formatDuration'))
}

function unitFormat(pack: DurationPack, index: number): Intl.NumberFormat {
  return (pack.units[index] ??= numberFormat(pack.locale, {
    style: 'unit',
    unit: UNIT_NAMES[index] as string,
    unitDisplay: pack.style === 'digital' ? 'short' : pack.style,
  }))
}

const MS = { day: 86400000, hour: 3600000, minute: 60000, second: 1000 }

/**
 * Normalize the input into the eight fields (all the same sign, absolute
 * values here and the sign returned separately), or `undefined` when invalid.
 * A number of milliseconds is broken down into days/hours/minutes/seconds/ms.
 */
function fieldsOf(value: Duration | number, out: number[]): -1 | 1 | undefined {
  let sign: -1 | 1 = 1
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return undefined
    let ms = Math.abs(value)
    sign = value < 0 ? -1 : 1
    out[3] = Math.floor(ms / MS.day)
    ms -= out[3] * MS.day
    out[4] = Math.floor(ms / MS.hour)
    ms -= out[4] * MS.hour
    out[5] = Math.floor(ms / MS.minute)
    ms -= out[5] * MS.minute
    out[6] = Math.floor(ms / MS.second)
    out[7] = ms - out[6] * MS.second

    return sign
  }
  if (typeof value !== 'object' || value === null) return undefined
  let seen = false
  for (let i = 0; i < 8; i++) {
    const v = value[UNITS[i] as keyof Duration]
    if (v === undefined) continue
    if (typeof v !== 'number' || !Number.isFinite(v)) return undefined
    if (v !== 0) {
      const s = v < 0 ? -1 : 1
      if (seen && s !== sign) return undefined
      sign = s
      seen = true
    }
    out[i] = Math.abs(v)
  }

  return sign
}

const UNIT_MS = [31557600000, 2629800000, 604800000, 86400000, 3600000, 60000, 1000, 1] as const
/** Units of one field in the next larger field, for carrying; `0` = never carried (weeks and days have no neat parent). */
const CARRY_LIMIT = [0, 12, 0, 0, 24, 60, 60, 1000] as const
/** Fractions of a field flow down: years -> months, months -> days, weeks -> days, days -> hours, ... */
const FRACTION_TO = [1, 3, 3, 4, 5, 6, 7] as const
const FRACTION_FACTOR = [12, 30.4375, 7, 24, 60, 60, 1000] as const

/** Balance a fractional field down into smaller units (1.5 h is 1 h 30 min), so every field but the last is whole. */
function balanceFractions(f: number[]): void {
  for (let i = 0; i < 7; i++) {
    const v = f[i] as number
    const whole = Math.floor(v)
    if (whole === v) continue
    f[i] = whole
    f[FRACTION_TO[i] as number] = (f[FRACTION_TO[i] as number] as number) + (v - whole) * (FRACTION_FACTOR[i] as number)
  }
}

/** Round the fields to the unit at `s` (half up), then carry upward (59 min 59.6 s with smallest minute is 1 hr). */
function roundTo(f: number[], s: number, roundMs: number, numberInput: boolean): void {
  let rest = 0
  for (let j = s + 1; j < 8; j++) {
    rest += (f[j] as number) * (UNIT_MS[j] as number)
    f[j] = 0
  }
  let bumped = false
  if (s === 7) {
    f[7] = Math.round((f[7] as number) / roundMs) * roundMs
    bumped = (f[7] as number) >= 1000
  } else if (rest * 2 >= (UNIT_MS[s] as number)) {
    f[s] = (f[s] as number) + 1
    bumped = true
  }
  // Only a round-up carries: a field given as `{ minutes: 90 }` stays as given.
  if (!bumped) return
  for (let j = s; j >= 1; j--) {
    const limit = CARRY_LIMIT[j] as number
    const v = f[j] as number
    if (limit === 0 || v < limit) continue
    // Hours roll into days and months into years only where that unit is already part of the value.
    if ((j === 4 || j === 1) && !numberInput && f[j - 1] === 0) continue
    f[j - 1] = (f[j - 1] as number) + Math.floor(v / limit)
    f[j] = v % limit
  }
}

/** The digital text: `h:mm:ss` (minutes unpadded below one hour: `1:05`), a fraction only when milliseconds were asked for. */
function formatDigital(pack: DurationPack, f: number[], sign: -1 | 1, showMs: boolean): string | undefined {
  // weeks and days fold into hours; months and years have no fixed length.
  if (f[0] !== 0 || f[1] !== 0) return undefined
  const hours = (f[2] as number) * 168 + (f[3] as number) * 24 + (f[4] as number)
  const minutes = f[5] as number
  let out = hours > 0 ? `${digitsText(pack, hours, false)}:${digitsText(pack, minutes, true)}` : digitsText(pack, minutes, false)
  out += `:${digitsText(pack, f[6] as number, true)}`
  if (showMs) {
    const digits = pack.fractionalDigits
    let frac = String(f[7]).padStart(3, '0')
    if (digits === undefined) frac = frac.replace(/0+$/, '')
    else frac = frac.slice(0, digits).padEnd(digits, '0')
    if (frac !== '') out += `.${frac}`
  }

  return `${sign === -1 ? '-' : ''}${out}`
}

/**
 * A number of the digital style in the locale's digits, two digits wide when `padded`. The text of the integers below
 * {@link UNIT_TEXT_LIMIT} is kept per pack, exactly as `Intl.NumberFormat` produced it: minutes and seconds always
 * are, and hours almost always.
 */
function digitsText(pack: DurationPack, value: number, padded: boolean): string {
  const format = padded
    ? (pack.digits ??= numberFormat(pack.locale, { minimumIntegerDigits: 2, useGrouping: false }))
    : unitlessInt(pack)
  if (!(value >= 0 && value < UNIT_TEXT_LIMIT && Number.isInteger(value))) return format.format(value)
  const texts = padded ? (pack.paddedText ??= []) : (pack.plainText ??= [])

  return (texts[value] ??= format.format(value))
}

function unitlessInt(pack: DurationPack): Intl.NumberFormat {
  return (pack.units[0] ??= numberFormat(pack.locale, { useGrouping: false }))
}

/** Test hook. */
export function _clearDurationTable(): void {
  clearTable(durationTable)
}

/** The fields of a non-nullish input and its sign, or `undefined` (with a dev warning). */
function durationFields(value: Duration | number, f: number[]): -1 | 1 | undefined {
  const sign = fieldsOf(value, f)
  if (sign === undefined && process.env.NODE_ENV !== 'production') {
    warnInvalid('formatDuration', value, 'a Duration object (finite numbers sharing one sign) or a finite number of milliseconds')
  }

  return sign
}

/**
 * Format the fields. Fractions balance down, then the value is rounded to the finest unit shown (default: seconds,
 * and milliseconds only when the whole duration is under one second) with carries, then the `largest` units are kept.
 */
function durationRender(pack: DurationPack, f: number[], sign: -1 | 1, value: Duration | number, fb: string): string {
  balanceFractions(f)
  let total = 0
  for (let i = 0; i < 8; i++) total += (f[i] as number) * (UNIT_MS[i] as number)
  const digital = pack.style === 'digital'
  const wantsMs = pack.smallest === 7 || (digital && pack.fractionalDigits !== undefined && pack.smallest === undefined)
  const s = pack.smallest ?? (wantsMs || (!digital && total > 0 && total < 1000) ? 7 : 6)
  const digits = pack.fractionalDigits
  roundTo(f, s, s === 7 && digital && digits !== undefined && digits < 3 ? 10 ** (3 - digits) : 1, typeof value === 'number')
  if (!f.every(Number.isFinite)) {
    if (process.env.NODE_ENV !== 'production') warnInvalid('formatDuration', value, 'a duration small enough to represent in milliseconds')

    return fb
  }
  if (digital) {
    const text = formatDigital(pack, f, sign, s === 7)
    if (text === undefined) {
      if (process.env.NODE_ENV !== 'production') warnInvalid('formatDuration', value, "a duration without years or months for style 'digital' (they have no fixed length)")

      return fb
    }

    return text
  }
  const first = truncateTo(f, pack.largest)
  if (first === -1) return unitFormat(pack, s).format(0)

  return formatUnits(pack, f, sign, first)
}

export function durationIn(locale: string, value: DurationInput, options: DurationOptions | DurationStyle | undefined): string {
  if (value == null) return fallbackOf(options)
  const f: number[] = [0, 0, 0, 0, 0, 0, 0, 0]
  const sign = durationFields(value, f)
  if (sign === undefined) return fallbackOf(options)

  return durationRender(resolve(durationTable, locale, '', options), f, sign, value, fallbackOf(options))
}

/** Spec of `durationFormatter`: an options object, or a style name. */
export function durationSpec(options: DurationOptions | DurationStyle | undefined): DurationOptions {
  if (typeof options === 'string') return { style: options }

  return options ?? {}
}

export const durationKind: KindDef<'duration'> = {
  create(spec, locale) {
    const fb = fallbackText(spec.fallback)
    let at = ''
    let pack: DurationPack | undefined

    return {
      call: (value) => {
        const l = locale()
        if (value == null) return fb
        const f: number[] = [0, 0, 0, 0, 0, 0, 0, 0]
        const sign = durationFields(value, f)
        if (sign === undefined) return fb
        if (pack === undefined || l !== at) {
          pack = resolve(durationTable, l, '', spec)
          at = l
        }

        return durationRender(pack, f, sign, value, fb)
      },
    }
  },
}

/** Zero every field after the `largest` most significant non-zero ones; the index of the first non-zero field, or `-1`. */
function truncateTo(f: number[], largest: number): number {
  let shown = 0
  let first = -1
  for (let i = 0; i < 8; i++) {
    if (f[i] === 0) continue
    if (shown >= largest) {
      f[i] = 0
      continue
    }
    if (first === -1) first = i
    shown++
  }

  return first
}

/** One unit's text: `Intl.NumberFormat`'s, kept for the small non-negative integers every duration is made of. */
function unitTextOf(pack: DurationPack, index: number, value: number): string {
  if (value >= 0 && value < UNIT_TEXT_LIMIT && Number.isInteger(value)) {
    const texts = (pack.unitText[index] ??= [])

    return (texts[value] ??= unitFormat(pack, index).format(value))
  }

  return unitFormat(pack, index).format(value)
}

function listOf(pack: DurationPack): Intl.ListFormat {
  return (pack.list ??= construct(
    (l, o) => new Intl.ListFormat(l, o),
    pack.locale,
    { type: 'unit', style: pack.style },
    badOptions,
    badLocale('formatDuration'),
  ))
}

/** Items that begin with a digit, a Latin letter and a Hebrew letter: a list whose separators change with them is not reused. */
const SEPARATOR_PROBES = [['1a', '2b', '3c'], ['a1', 'b2', 'c3'], ['\u05D0', '\u05D1', '\u05D2']] as const

function separatorsOf(list: Intl.ListFormat, items: readonly string[]): string[] {
  return list.formatToParts(items).filter((p) => p.type === 'literal').map((p) => p.value)
}

/**
 * The separators of an `n`-item unit list, read once from `Intl.ListFormat.formatToParts`. `null` for the whole pack
 * when the separators depend on the items (Hebrew's conjunction changes with what follows it).
 */
function separatorsFor(pack: DurationPack, n: number): string[] | null {
  if (pack.separators === undefined) {
    const list = listOf(pack)
    const first = separatorsOf(list, SEPARATOR_PROBES[0]).join('\u0000')
    const independent = SEPARATOR_PROBES.every((items) => separatorsOf(list, items).join('\u0000') === first)
    pack.separators = independent ? [] : null
  }
  if (pack.separators === null) return null

  return (pack.separators[n] ??= separatorsOf(listOf(pack), Array.from({ length: n }, (_, i) => `\u0000${i}`)))
}

/** The unit-style text built from unit numbers joined by a unit list. */
function composeUnits(pack: DurationPack, f: readonly number[], sign: -1 | 1, first: number): string {
  const parts: string[] = []
  for (let i = 0; i < 8; i++) {
    if (f[i] === 0) continue
    parts.push(unitTextOf(pack, i, i === first ? sign * (f[i] as number) : (f[i] as number)))
  }
  const separators = parts.length < 2 ? [] : separatorsFor(pack, parts.length)
  if (separators === null || separators.length !== parts.length - 1) return listOf(pack).format(parts)
  let text = parts[0] ?? ''
  for (let i = 1; i < parts.length; i++) text += (separators[i - 1] as string) + (parts[i] as string)

  return text
}

/** A sample integer for every plural category of the locale, so the probe meets every unit pattern CLDR has. */
function pluralSamples(locale: string): number[] {
  const rules = new Intl.PluralRules(locale)
  const seen = new Map<string, number>()
  for (let n = 0; n < 200 && seen.size < 6; n++) {
    const category = rules.select(n)
    if (!seen.has(category)) seen.set(category, n)
  }

  return [...seen.values(), 7, 8, 11, 23, 59, 101]
}

/**
 * Decide once per pack whether the composed text equals the native one: every unit with a sample of every plural
 * category, and lists of one to four units, both signs. One differing text keeps the native formatter for the pack.
 */
function probeComposed(pack: DurationPack, native: DurationFormatLike): boolean {
  if (pack.fractionalDigits !== undefined) return false
  const f = [0, 0, 0, 0, 0, 0, 0, 0]
  const same = (sign: -1 | 1): boolean => {
    const d: Record<string, number> = {}
    let first = -1
    for (let i = 0; i < 8; i++) {
      if (f[i] === 0) continue
      if (first < 0) first = i
      d[UNITS[i] as string] = sign * (f[i] as number)
    }

    return native.format(d) === composeUnits(pack, f, sign, first)
  }
  // The plural rules of the locale the formatters resolved to: an empty or unsupported tag falls back to the default.
  for (const n of pluralSamples(listOf(pack).resolvedOptions().locale)) {
    if (n === 0) continue
    for (let i = 0; i < 8; i++) {
      f.fill(0)
      f[i] = n
      if (!same(1) || !same(-1)) return false
    }
  }
  for (const set of [[4, 5], [4, 5, 6], [3, 4, 5, 6], [5, 6, 7], [0, 1, 3], [6, 7]]) {
    f.fill(0)
    set.forEach((unit, k) => (f[unit] = [1, 2, 5, 21][k] as number))
    if (!same(1) || !same(-1)) return false
  }

  return true
}

/** The unit-style text: the composed text where it equals `Intl.DurationFormat`'s, else the native formatter. */
function formatUnits(pack: DurationPack, f: number[], sign: -1 | 1, first: number): string {
  if (pack.native !== undefined) {
    pack.composed ??= probeComposed(pack, pack.native)
    if (!pack.composed) {
      const d: Record<string, number> = {}
      for (let i = 0; i < 8; i++) if (f[i] !== 0) d[UNITS[i] as string] = sign * (f[i] as number)

      try {
        return pack.native.format(d)
      } catch {
        // Intl.DurationFormat refuses fields beyond its range (2^32 units): the composed text has no such limit.
      }
    }
  }

  return composeUnits(pack, f, sign, first)
}
