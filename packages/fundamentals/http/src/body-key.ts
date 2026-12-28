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

/**
 * 128 bits of `text` as 32 hex digits (cyrb128, over UTF-16 units). It tells
 * bodies apart; it is not a cryptographic hash and does not hide a short text.
 */
export function digestText(text: string): string {
  let a = 1779033703
  let b = 3144134277
  let c = 1013904242
  let d = 2773480762
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i)
    a = b ^ Math.imul(a ^ unit, 597399067)
    b = c ^ Math.imul(b ^ unit, 2869860233)
    c = d ^ Math.imul(c ^ unit, 951274213)
    d = a ^ Math.imul(d ^ unit, 2716044179)
  }
  a = Math.imul(c ^ (a >>> 18), 597399067)
  b = Math.imul(d ^ (b >>> 22), 2869860233)
  c = Math.imul(a ^ (c >>> 17), 951274213)
  d = Math.imul(b ^ (d >>> 19), 2716044179)
  a ^= b ^ c ^ d

  return [a, b ^ a, c ^ a, d ^ a].map((lane) => (lane >>> 0).toString(16).padStart(8, '0')).join('')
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
