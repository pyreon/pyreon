/**
 * The formatter cache: one bounded table per formatter kind, keyed
 * locale → variant → slot, with three lookup tiers inside a slot:
 *
 *  1. no options            → `slot.def`, the locale's default formatter
 *  2. a string preset       → `slot.named`, a per-slot `Map<string, F>`
 *  3. an options object     → `slot.seen` (identity, a ring of the last few
 *                             objects: hoisted / `const` option objects),
 *                             then `slot.keyed` (a structural key
 *                             built without `JSON.stringify`, for inline
 *                             literals), then construct.
 *
 * `Intl.*Format` construction costs microseconds; a cached `format()` call is
 * the only real work on the hot path. A lookup allocates nothing for tiers 1
 * and 2 and for an identity hit; an inline literal allocates its key string.
 *
 * Every table is bounded (leak class C): locales FIFO, variants FIFO, presets
 * FIFO, structural keys FIFO, and the identity ring holds at most
 * `IDENTITY_RING` option objects per slot, overwritten oldest first.
 *
 * `variant` is the second axis a formatter depends on besides the locale: the
 * time zone for dates, the currency for currency, the unit for units, `''`
 * elsewhere.
 */

/** Bound on cached locales per table. A locale can be request data, so it is bounded. */
export const LOCALE_CAP = 64
/** Bound on variants (zones / currencies / units) per locale. */
export const VARIANT_CAP = 64
/** Bound on preset names and on structural option keys per slot. */
export const OPTIONS_CAP = 64

export interface Slot<F> {
  def: F | undefined
  named: Map<string, F> | undefined
  /** The last {@link IDENTITY_RING} option objects seen, and what each resolved to: hoisted objects hit here by `===`. */
  seen: (object | undefined)[] | undefined
  made: (F | undefined)[] | undefined
  /** Next ring position to overwrite. */
  next: number
  keyed: Map<string, F> | undefined
}

/**
 * How many option objects a slot recognises by identity. A ring of strong references, overwritten oldest first, so
 * it is bounded by construction; a WeakMap would cost an insert (and garbage-collector work) for every inline literal,
 * an object that is never seen again.
 */
export const IDENTITY_RING = 4

/** Builds one formatter. A static function (not a per-call closure). */
export type Builder<F> = (locale: string, variant: string, options: object | string | undefined) => F

export interface Table<F> {
  readonly byLocale: Map<string, Map<string, Slot<F>>>
  readonly build: Builder<F>
}

export function createTable<F>(build: Builder<F>): Table<F> {
  return { byLocale: new Map(), build }
}

function evictOldest<K>(map: Map<K, unknown>): void {
  map.delete(map.keys().next().value as K)
}

function slotFor<F>(table: Table<F>, locale: string, variant: string): Slot<F> {
  let variants = table.byLocale.get(locale)
  if (variants === undefined) {
    if (table.byLocale.size >= LOCALE_CAP) evictOldest(table.byLocale)
    variants = new Map()
    table.byLocale.set(locale, variants)
  }
  let slot = variants.get(variant)
  if (slot === undefined) {
    if (variants.size >= VARIANT_CAP) evictOldest(variants)
    slot = { def: undefined, named: undefined, seen: undefined, made: undefined, next: 0, keyed: undefined }
    variants.set(variant, slot)
  }

  return slot
}

const SEP_KEY = '\u0001'
const SEP_ENTRY = '\u0002'

/** An option value as key text; never throws (an object without `toString` is not a string). */
function keyText(v: unknown): string {
  try {
    return String(v)
  } catch {
    return Object.prototype.toString.call(v)
  }
}

/**
 * The structural key of an options object: own enumerable keys in insertion
 * order, `undefined` values skipped, the extras that never reach `Intl`
 * (`locale`, `fallback`) skipped. `{ a: 1, b: 2 }` and `{ b: 2, a: 1 }` get
 * different keys, which costs at most one extra cached formatter.
 */
export function structuralKey(options: object): string {
  let key = ''
  for (const k in options) {
    if (k === 'locale' || k === 'fallback') continue
    const v: unknown = (options as Record<string, unknown>)[k]
    if (v === undefined) continue
    key += k + SEP_KEY + keyText(v) + SEP_ENTRY
  }

  return key
}

/**
 * Wrap a builder that reads option values itself (not only through `Intl`): a wrong-typed option (a symbol, an object where a number
 * belongs) is reported as a `[Pyreon]` error that names the cause, never as the raw error. Builders that hand every option to
 * `construct` need no wrapper, so a number-only import does not pay for it.
 */
export function guarded<F>(build: Builder<F>): Builder<F> {
  return (locale, variant, options) => {
    try {
      return build(locale, variant, options)
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('[Pyreon]')) throw error
      const detail = error instanceof Error ? error.message : 'an option has the wrong type'
      throw new Error(`[Pyreon] bad formatter options: ${detail}. Check the option types.`, { cause: error })
    }
  }
}

/** The formatter of a preset name, kept per slot (bounded by `OPTIONS_CAP`, oldest out first). */
function resolveNamed<F>(table: Table<F>, slot: Slot<F>, locale: string, variant: string, name: string): F {
  const named = slot.named ?? (slot.named = new Map())
  const hit = named.get(name)
  if (hit !== undefined) return hit
  const made = table.build(locale, variant, name)
  if (named.size >= OPTIONS_CAP) evictOldest(named)
  named.set(name, made)

  return made
}

/** Resolve the cached formatter for `(locale, variant, options)`, constructing it on a miss. */
export function resolve<F>(
  table: Table<F>,
  locale: string,
  variant: string,
  options: object | string | undefined,
): F {
  if (options !== undefined && options !== null && typeof options !== 'string' && typeof options !== 'object') {
    throw new Error(`[Pyreon] options must be an object or a preset name, got ${typeof options}.`)
  }
  const slot = slotFor(table, locale, variant)
  // `null` options (from untyped callers) mean "none", like `undefined`.
  if (options === undefined || options === null) {
    return slot.def ?? (slot.def = table.build(locale, variant, undefined))
  }
  if (typeof options === 'string') return resolveNamed(table, slot, locale, variant, options)
  const seen = slot.seen ?? (slot.seen = [undefined, undefined, undefined, undefined])
  const ring = slot.made ?? (slot.made = [undefined, undefined, undefined, undefined])
  for (let i = 0; i < IDENTITY_RING; i++) if (seen[i] === options) return ring[i] as F
  const key = structuralKey(options)
  let made: F | undefined
  if (key === '') made = slot.def ?? (slot.def = table.build(locale, variant, undefined))
  else {
    const keyed = slot.keyed ?? (slot.keyed = new Map())
    made = keyed.get(key)
    if (made === undefined) {
      made = table.build(locale, variant, options)
      if (keyed.size >= OPTIONS_CAP) evictOldest(keyed)
      keyed.set(key, made)
    }
  }
  seen[slot.next] = options
  ring[slot.next] = made
  slot.next = (slot.next + 1) % IDENTITY_RING

  return made
}

/** Counts of what a table holds (tests and diagnostics). */
export function tableStats(table: Table<unknown>): {
  locales: number
  variants: number
  named: number
  keyed: number
} {
  let variants = 0
  let named = 0
  let keyed = 0
  for (const v of table.byLocale.values()) {
    variants += v.size
    for (const s of v.values()) {
      named += s.named?.size ?? 0
      keyed += s.keyed?.size ?? 0
    }
  }

  return { locales: table.byLocale.size, variants, named, keyed }
}

/** Empty a table. */
export function clearTable(table: Table<unknown>): void {
  table.byLocale.clear()
}

/**
 * Construct an `Intl` object. A locale `Intl` rejects (`'en_US'`, `'x'`)
 * falls back to the runtime default with a dev warning, because the locale may
 * be request data; any other `RangeError` is a bad option and is thrown by the
 * caller's `onBadOptions`.
 */
export function construct<T>(
  make: (locale: string | undefined, options: object) => T,
  locale: string,
  options: object,
  onBadOptions: (error: unknown) => Error,
  onBadLocale: (locale: string) => void,
): T {
  try {
    return make(locale === '' ? undefined : locale, options)
  } catch (error) {
    if (locale !== '') {
      let fallback: T
      try {
        fallback = make(undefined, options)
      } catch {
        throw onBadOptions(error)
      }
      onBadLocale(locale)

      return fallback
    }
    throw onBadOptions(error)
  }
}
