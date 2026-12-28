/**
 * What the body of a request adds to its cache key.
 *
 * Two searches that send different bodies to one path are two requests, so the
 * body belongs in the key. A key also travels: into devtools, a persisted cache
 * and the HTML of a page that the server rendered. So the key holds a digest of
 * the body, never the body.
 *
 * `@pyreon/lathe` emits a copy of this file into generated clients, and the
 * native runtimes port `digestText`. `body-key-vectors.json` holds the examples
 * that all of them must answer alike.
 */

import { encodeForm, encodeMultipart, type FormFieldEncoding, type FormFields, type MultipartFields } from './body'

/** The body options of a request — at most one of them is set. */
export interface KeyedBody {
  json?: unknown
  form?: FormFields | undefined
  multipart?: MultipartFields | undefined
  body?: BodyInit | null | undefined
}

/** The JSON encoder of each client that has its own: a key is made of the text that the client sends. */
export const jsonEncoders = /* @__PURE__ */ new WeakMap<object, (value: unknown) => string>()

/** The words that SHA-256 starts with and adds in its rounds: the square and cube roots of the first primes. */
let constants: { start: number[]; rounds: number[] } | undefined

function shaConstants(): { start: number[]; rounds: number[] } {
  const primes: number[] = []
  for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p !== 0)) primes.push(n)
  const word = (root: number): number => (root * 2 ** 32) | 0

  return { start: primes.slice(0, 8).map((p) => word(p ** (1 / 2))), rounds: primes.map((p) => word(p ** (1 / 3))) }
}

const rotate = (word: number, by: number): number => (word >>> by) | (word << (32 - by))

/**
 * The first 128 bits of the SHA-256 of `text`, as 32 hex digits.
 *
 * Not a shorter hash: a query client can be shared by all visitors of a server
 * (`shareAcrossRequests`), and there nobody may find a body that gets the
 * stored answer of another one. Not Web Crypto: a key is needed at once.
 */
export function digestText(text: string): string {
  constants ??= shaConstants()
  const bytes = new TextEncoder().encode(text)
  // One bit, zeros, and the length in bits, up to a whole block of 16 words.
  const words = new Int32Array((((bytes.length + 8) >> 6) + 1) * 16)
  for (let i = 0; i < bytes.length; i++) words[i >> 2]! |= bytes[i]! << (24 - (i % 4) * 8)
  words[bytes.length >> 2]! |= 0x80 << (24 - (bytes.length % 4) * 8)
  words[words.length - 2] = bytes.length / 2 ** 29
  words[words.length - 1] = bytes.length << 3

  const hash = [...constants.start]
  const w = new Int32Array(64)
  for (let block = 0; block < words.length; block += 16) {
    let [a, b, c, d, e, f, g, h] = hash as [number, number, number, number, number, number, number, number]
    for (let i = 0; i < 64; i++) {
      if (i < 16) w[i] = words[block + i]!
      else {
        const x = w[i - 15]!
        const y = w[i - 2]!
        w[i] =
          w[i - 16]! + (rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3)) + w[i - 7]! + (rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10))
      }
      const t = h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + constants.rounds[i]! + w[i]!
      const u = (rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))
      h = g
      g = f
      f = e
      e = (d + t) | 0
      d = c
      c = b
      b = a
      a = (t + u) | 0
    }
    for (const [i, word] of [a, b, c, d, e, f, g, h].entries()) hash[i] = (hash[i]! + word) | 0
  }

  return hash
    .slice(0, 4)
    .map((word) => (word >>> 0).toString(16).padStart(8, '0'))
    .join('')
}

/**
 * `value` with the keys of every plain object sorted, so `{ a, b }` and
 * `{ b, a }` are one body. Anything else (a class instance, an object with
 * `toJSON`) stays as it is: only the encoder knows what it writes for it.
 */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value === null || typeof value !== 'object') return value
  const proto: unknown = Object.getPrototypeOf(value)
  if ((proto !== Object.prototype && proto !== null) || 'toJSON' in value) return value
  const record = value as Record<string, unknown>

  // `fromEntries` defines each key; an assignment to `__proto__` would drop it.
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, sortKeys(record[key])]),
  )
}

/** The text of a multipart body, or `null` when a part is a file. */
function multipartText(fields: MultipartFields): string | null {
  const parts = [...encodeMultipart(fields)]
  if (parts.some(([, value]) => typeof value !== 'string')) return null

  return JSON.stringify(parts.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
}

/** The text that is sent for `body` in a stable order, or `null` when it is no text. */
function bodyText(
  body: KeyedBody,
  formEncoding: Readonly<Record<string, FormFieldEncoding>> | undefined,
  stringifyJson: (value: unknown) => string,
): string | null {
  if (body.json !== undefined) return `json:${stringifyJson(sortKeys(body.json))}`
  if (body.form !== undefined) {
    const form = encodeForm(body.form, formEncoding)
    form.sort()

    return `form:${form}`
  }
  if (body.multipart !== undefined) {
    const text = multipartText(body.multipart)

    return text === null ? null : `multipart:${text}`
  }

  return typeof body.body === 'string' ? `body:${body.body}` : null
}

/**
 * The digest that stands for a request's body in its cache key: `undefined`
 * for a request without one, `null` for a body that cannot be compared (a file,
 * a stream, bytes, or a value that the encoder refuses).
 */
export function bodyDigest(
  body: KeyedBody,
  formEncoding?: Readonly<Record<string, FormFieldEncoding>> | undefined,
  stringifyJson: (value: unknown) => string = JSON.stringify,
): string | null | undefined {
  if (body.json === undefined && body.form === undefined && body.multipart === undefined && body.body == null) return undefined
  try {
    const text = bodyText(body, formEncoding, stringifyJson)

    return text === null ? null : digestText(text)
  } catch {
    // The request encodes the same value and rejects with the encoder's error,
    // which says more than a key that throws would.
    return null
  }
}
