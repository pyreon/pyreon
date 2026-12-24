import { _isUnsafeKey } from '@pyreon/reactivity/internal'
import type { Serializer } from './types'

/**
 * Returned by an element codec's `deserialize` for a value that does not parse
 * as the element type. A URL is untrusted input, so one bad element makes the
 * whole array fall back to the default rather than smuggling a wrong-typed
 * value (a string in a `number[]`) into app state.
 */
export const INVALID: unique symbol = Symbol('url-state.invalid')

/** Codec for ONE array element, inferred from a sample element. */
export interface ElementCodec {
  serialize: (value: unknown) => string
  deserialize: (raw: string) => unknown
}

/**
 * Infer the element codec from an array default's FIRST element. An empty
 * default carries no element type, so elements stay strings (the historical
 * behaviour) — give the default one element, or a custom codec, to type them.
 */
export function inferElementCodec(defaultValue: unknown): ElementCodec {
  const sample = Array.isArray(defaultValue) ? defaultValue[0] : undefined
  switch (typeof sample) {
    case 'number':
      return {
        serialize: (v) => String(v),
        deserialize: (raw) => parseNumber(raw, INVALID),
      }
    case 'boolean':
      return {
        serialize: (v) => String(v),
        deserialize: (raw) => parseBoolean(raw) ?? INVALID,
      }
    default:
      return { serialize: (v) => String(v), deserialize: (raw) => raw }
  }
}

/**
 * Parse a URL value as a number, or return `fallback` for an empty,
 * whitespace-only or non-numeric value.
 *
 * - An EMPTY param (`?page=`) is absent, not zero: `+''` is 0, which silently
 *   turned a cleared input into page 0, so blank values fall back.
 * - `+raw` is the same strict ToNumber as `Number(raw)` without the
 *   global-call site, and `n === n` is the free NaN check.
 * - A short all-digit value (`?page=2`, `?id=12345` — the dominant case) is
 *   summed directly: it can be neither blank nor non-numeric, and up to 15
 *   digits it stays below 2^53, so the sum is exact and equals `+raw`. On JSC
 *   this skips the `trim()` and ToNumber and parses ~45% faster; V8 is a tie.
 *   Anything else (sign, decimal point, exponent, hex, surrounding space)
 *   takes the general path.
 */
function parseNumber<F>(raw: string, fallback: F): number | F {
  const len = raw.length
  if (len > 0 && len < 16) {
    let n = 0
    let i = 0
    for (; i < len; i++) {
      const d = raw.charCodeAt(i) - 48
      if (d < 0 || d > 9) break
      n = n * 10 + d
    }
    if (i === len) return n
  }
  if (raw.trim() === '') return fallback
  const n = +raw
  return n === n ? n : fallback
}

/** `true`/`1` → true, `false`/`0` → false, anything else → undefined. */
function parseBoolean(raw: string): boolean | undefined {
  if (raw === 'true' || raw === '1') return true
  if (raw === 'false' || raw === '0') return false
  return undefined
}

// Comma format: an element that itself contains `,` must not split into two.
// `%` is escaped first so the escape is reversible; decoding only touches the
// two sequences we produce, so a pre-existing `?tags=50%` still reads `50%`.
function escapeElement(s: string): string {
  return s.includes('%') || s.includes(',') ? s.replace(/%/g, '%25').replace(/,/g, '%2C') : s
}
function unescapeElement(s: string): string {
  return s.includes('%') ? s.replace(/%2C/gi, ',').replace(/%25/g, '%') : s
}

/** The JSON type of a value: the kinds `typeof` calls "object" told apart. */
function jsonType(value: unknown): string {
  return Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value
}

/** The deepest nesting an object from the URL may have. */
const MAX_DEPTH = 32

/**
 * Throw when `value` (parsed from the URL) is nested too deep, or has a key
 * that would reach a prototype once the app merges it into another object.
 */
function refuseUnsafe(value: unknown, depth = 0): void {
  if (typeof value !== 'object' || value === null) return
  if (depth === MAX_DEPTH) throw new RangeError(`it is nested deeper than ${MAX_DEPTH} levels`)
  for (const key of Object.keys(value)) {
    if (_isUnsafeKey(key)) throw new TypeError(`the key ${key} is not allowed`)
    refuseUnsafe((value as Record<string, unknown>)[key], depth + 1)
  }
}

/**
 * Throw unless `value` (parsed from the URL) has the shape of `sample` (the
 * default as JSON writes it), so that a caller reads what the default promises.
 * The object counterpart of {@link inferElementCodec}, with the same rules:
 *
 * - every key of the default is there, with the same JSON type, at any depth;
 * - an array's elements have the type of the default's FIRST element;
 * - what carries no type accepts anything: an empty array, `null`, and a key
 *   the default does not have (an optional field), which is kept.
 */
function checkShape(value: unknown, sample: unknown, path: string): void {
  const want = jsonType(sample)
  const got = jsonType(value)
  if (want === 'null' ? value === undefined : got !== want) {
    // Only the dev warning of the caller shows it.
    throw process.env.NODE_ENV !== 'production'
      ? new TypeError(`${path} is ${value === undefined ? 'missing' : got}, the default has ${want}`)
      : path
  }
  const list = want === 'array'
  if (!list && want !== 'object') return
  // An array is checked by its own elements, an object by the default's keys.
  for (const key of Object.keys((list ? value : sample) as object)) {
    const part = (sample as Record<string, unknown>)[list ? '0' : key]
    if (part !== undefined) checkShape((value as Record<string, unknown>)[key], part, `${path}.${key}`)
  }
}

/**
 * Infer a serializer pair from the type of the default value. An array is in the
 * comma format here; the repeat format works per element ({@link inferElementCodec}).
 */
export function inferSerializer<T>(defaultValue: T): Serializer<T> {
  if (Array.isArray(defaultValue)) {
    const el = inferElementCodec(defaultValue)

    return {
      serialize: (v: T) => (v as unknown[]).map((e) => escapeElement(el.serialize(e))).join(','),
      deserialize: (raw: string) => {
        if (raw === '') return [] as T
        const out = raw.split(',').map((part) => el.deserialize(unescapeElement(part)))

        return out.includes(INVALID) ? defaultValue : (out as T)
      },
    }
  }

  switch (typeof defaultValue) {
    case 'number':
      return {
        serialize: (v: T) => String(v),
        deserialize: (raw: string) => parseNumber(raw, defaultValue) as T,
      }
    case 'boolean':
      return {
        serialize: (v: T) => String(v),
        // `true`/`1` and `false`/`0`; anything else is invalid → the default.
        // (Only the exact `'true'` used to be true, so `?flag=1` read `false`.)
        deserialize: (raw: string) => (parseBoolean(raw) ?? defaultValue) as T,
      }
    case 'string':
      return {
        serialize: (v: T) => v as string,
        deserialize: (raw: string) => raw as T,
      }
    case 'object': {
      // Compared with the default's JSON, not the default: a `Date` in it is a
      // string in the URL, and an `undefined` field is absent. Taken once, at
      // the first value read: a default that JSON cannot express is fine for
      // as long as nothing is read with this codec.
      let sample: unknown

      return {
        serialize: (v: T) => JSON.stringify(v),
        // A mismatch throws like malformed JSON does: the caller uses the default.
        deserialize: (raw: string) => {
          const value: unknown = JSON.parse(raw)
          refuseUnsafe(value)
          checkShape(value, (sample ??= JSON.parse(JSON.stringify(defaultValue))), 'value')

          return value as T
        },
      }
    }
    default:
      return {
        serialize: (v: T) => String(v),
        deserialize: (raw: string) => raw as T,
      }
  }
}
