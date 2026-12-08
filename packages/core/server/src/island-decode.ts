/**
 * The decoding half of the island prop codec (`island-codec.ts` has the
 * format and the encoder). Its own module because the browser decodes the
 * props of every island it hydrates, but encodes only when an island renders
 * another `island()` on the client: an islands-only page loads this module
 * with the islands runtime and the encoder only with the island that needs it
 * (`@pyreon/zero` groups the two apart).
 */

export const TAG = '__pyreon_t'
export const VALUE = 'v'

/**
 * Copy a DATA key onto a plain object as an own property. Island props are
 * user data (and the fragment endpoint decodes CLIENT-controlled props on the
 * server), so a key can be `"__proto__"`: `out[key] = value` would run the
 * accessor and make `value` the object's PROTOTYPE — the key vanished from the
 * wire on encode and its fields surfaced as inherited props on decode.
 */
export function setOwn(out: Record<string, unknown>, key: string, value: unknown): void {
  if (key === '__proto__') {
    Object.defineProperty(out, key, { value, enumerable: true, writable: true, configurable: true })
  } else {
    out[key] = value
  }
}

/**
 * Decode a JSON-parsed value emitted by `encodeIslandProps`. Tags it
 * doesn't recognise pass through verbatim — forward-compatible: an
 * older `client.ts` will see a future-encoded type as a plain object
 * rather than crashing.
 */
export function decodeIslandProps(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(decodeIslandProps)

  const obj = value as Record<string, unknown>
  const tag = obj[TAG]
  if (typeof tag === 'string') return decodeTagged(tag, obj[VALUE], value)

  return decodeEntries(obj)
}

/** A tagged value; anything malformed (or an unknown tag) is left verbatim. */
function decodeTagged(tag: string, v: unknown, value: unknown): unknown {
  switch (tag) {
    case 'd':
      return typeof v === 'string' ? new Date(v) : value
    case 'B':
      return typeof v === 'string' ? BigInt(v) : value
    case 'r':
      return decodeRegExp(v, value)
    case 'm':
      return Array.isArray(v) ? decodeMap(v) : value
    case 's':
      return Array.isArray(v) ? new Set(v.map(decodeIslandProps)) : value
    case 'e':
      // Escape — the wrapped value is itself a plain object that
      // happens to have `__pyreon_t` as one of its keys. Decode
      // recursively (in case nested values are themselves tagged).
      return v && typeof v === 'object' && !Array.isArray(v) ? decodeEntries(v as Record<string, unknown>) : value
    default:
      // Unknown tag — leave verbatim. Forward-compatible.
      return value
  }
}

function decodeRegExp(v: unknown, value: unknown): unknown {
  if (!v || typeof v !== 'object') return value
  const r = v as { source?: unknown; flags?: unknown }
  if (typeof r.source !== 'string' || typeof r.flags !== 'string') return value
  try {
    return new RegExp(r.source, r.flags)
  } catch {
    return value // bogus regex source → leave verbatim
  }
}

function decodeMap(entries: unknown[]): Map<unknown, unknown> {
  const m = new Map()
  for (const entry of entries) {
    if (Array.isArray(entry) && entry.length === 2) {
      m.set(decodeIslandProps(entry[0]), decodeIslandProps(entry[1]))
    }
  }

  return m
}

function decodeEntries(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, val] of Object.entries(obj)) {
    setOwn(out, k, decodeIslandProps(val))
  }

  return out
}
