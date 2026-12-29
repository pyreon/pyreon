/**
 * What the body of a request adds to its cache key.
 *
 * Two searches that send different bodies to one path are two requests, so the
 * body is in the key, beside `params` and `query`.
 *
 * `@pyreon/lathe` emits a copy of this file into generated clients.
 * `body-key-vectors.json` holds the examples that both must answer alike.
 */

import { buildBody } from './body'
import type { RequestOptions } from './types'

/** The JSON encoder of each client that has its own: a key is made of the text that the client sends. */
export const jsonEncoders = /* @__PURE__ */ new WeakMap<object, (value: unknown) => string>()

/**
 * The body as it stands in the scope of a cache key: nothing for a request
 * without one, `null` for a body that cannot be compared (a file, a stream,
 * bytes, or a value that the encoder refuses).
 *
 * It is made of what is SENT, not of the value itself. So a `Date`, a `Map` or a
 * class counts as what the server gets of it, a store in the body is read here,
 * where a query follows it, and a later change of the object leaves the key alone.
 */
export function bodyScope(
  options: RequestOptions,
  stringifyJson: ((value: unknown) => string) | undefined,
): Record<string, unknown> | null | undefined {
  try {
    const sent = buildBody(options, new Headers(), stringifyJson)
    if (options.multipart) {
      const fields = [...(sent as FormData)]

      return fields.every(([, value]) => typeof value === 'string') ? { multipart: fields } : null
    }
    if (typeof sent !== 'string') return sent ? null : undefined
    if (options.json === undefined) return { [options.form ? 'form' : 'body']: sent }

    // Text where parsing or comparing would lose something: the digits of an own codec, and a field named
    // `__proto__`, which the query client drops when it compares keys.
    return stringifyJson || sent.includes('"__proto__"') ? { jsonText: sent } : { json: JSON.parse(sent) }
  } catch {
    // The request encodes the same value and rejects with the encoder's error,
    // which says more than a key that throws would.
    return null
  }
}
