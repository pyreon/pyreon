// What `fail(status, data)` may tell the browser about a posted secret: nothing.
// By value, not by key: a library puts the input under names of its own
// (`input`, `received`, `data`), and a handler may return the whole form as a
// list. Server-only, one walk over the data.
import { lettersAndDigits, NEUTRAL_MESSAGE, nameReader, type Place, placeName, type PostedSecrets, spellingsOf, textOf } from './action-secrets'
import { nameParts } from './secret-names'

/** Stands for a value the browser does not get. */
const DROPPED = Symbol('dropped')

/** Texts of fewer characters are only compared whole. */
const LEAST = 4

/** The same for a regrouped or normalized value, which is compared without its spaces. */
const LEAST_LETTERS = 6

/** Most times a found start of a secret is compared further, per answer. Past it a text counts as quoting one. */
const CANDIDATES_LIMIT = 200_000

/** How deep `toJSON()` may lead from one object to the next. */
const JSON_DEPTH = 20

/** What {@link withoutSecrets} made of the data, and (development only) the places it is about. */
interface CleanedData {
  data: unknown
  /** A value was left out here. */
  dropped: string[]
  /** A text here says `Invalid value` instead of quoting a secret. */
  quoted: string[]
  /** Something had to go, and the data holds an object of a class, which was copied. */
  copiedClass: boolean
}

/** Does a text hold one of `needles`? Each character is looked at once, whatever their number. */
function finder(needles: readonly string[]): (text: string) => boolean {
  const byStart = new Map<string, string[]>()
  for (const needle of new Set(needles)) {
    const start = needle.slice(0, LEAST)
    const same = byStart.get(start)
    if (same) same.push(needle)
    else byStart.set(start, [needle])
  }
  let left = CANDIDATES_LIMIT

  return (text) => {
    if (byStart.size === 0) return false
    for (let i = 0; i + LEAST <= text.length; i++) {
      for (const needle of byStart.get(text.slice(i, i + LEAST)) ?? []) {
        if (--left < 0) return true
        if (text.startsWith(needle, i) && isApart(text, i, needle)) return true
      }
    }

    return false
  }
}

/** A typed word is not quoted by a longer one: the password `test` and the text `latest`. */
function isApart(text: string, at: number, needle: string): boolean {
  if (/[^\p{L}]/u.test(needle)) return true

  return !/\p{L}/u.test(text[at - 1] ?? '') && !/\p{L}/u.test(text[at + needle.length] ?? '')
}

/** What becomes of one text of the data. */
function textRule({ found }: PostedSecrets): (text: string) => 'drop' | 'neutral' | 'keep' {
  const texts = found.map(({ text }) => text.trim())
  // Grouping and letter case are only ignored for a value with a digit in it: a
  // word the visitor typed is a word of the page too.
  const letters = texts.map(lettersAndDigits).filter((text) => text.length >= LEAST && /\p{N}/u.test(text))
  const typed = new Set(texts)
  const reduced = new Set(letters)
  const holdsTyped = finder(texts.filter((text) => text.length >= LEAST))
  const holdsReduced = finder(letters.filter((text) => text.length >= LEAST_LETTERS))

  return (text) => {
    if (typed.size === 0) return 'keep'
    const trimmed = text.trim()
    if (typed.has(trimmed)) return 'drop'
    const isReduced = reduced.size > 0
    if (isReduced && reduced.has(lettersAndDigits(trimmed))) return 'drop'
    const quotes = spellingsOf(text).some((spelling) => holdsTyped(spelling) || (isReduced && holdsReduced(lettersAndDigits(spelling))))

    return quotes ? 'neutral' : 'keep'
  }
}

/** The empty copy to fill for a list, an object or a class instance; `undefined` for what holds nothing JSON would send. */
function emptyLike(value: object): object | undefined {
  if (Array.isArray(value)) return []
  if (ArrayBuffer.isView(value) || value instanceof Date || Object.keys(value).length === 0) return undefined

  return Object.create(Object.getPrototypeOf(value) as object | null) as object
}

/**
 * `data` (what a handler returns with `fail()`) without the posted secrets, at
 * any depth and under any key, in class instances too:
 *
 * - a text that is a secret is left out (a declared one of up to three
 *   characters only under the key it was posted under), and so is any posted
 *   text under a key that reads like a secret;
 * - a longer text that holds a secret becomes `Invalid value`.
 *
 * `errors: { password: 'Too short' }` holds no posted value, so it stays.
 * `data` itself is never changed, and comes back as it is when nothing has to
 * go. An object with a `toJSON()` is read the way JSON would read it. An object
 * of a class is copied with its public fields and methods; what reads a private
 * `#field` does not work on the copy.
 */
export function withoutSecrets(data: unknown, secrets: PostedSecrets): CleanedData {
  const result: CleanedData = { data, dropped: [], quoted: [], copiedClass: false }
  const { short } = secrets
  const ruleFor = textRule(secrets)
  const readsLikeSecret = nameReader()
  const note = (names: string[], place: Place): void => {
    if (process.env.NODE_ENV !== 'production' && names.length < 20) names.push(placeName(place))
  }

  interface At {
    /** The key it stands under. */
    readonly parent: string
    /** The last part of that name, for a short secret. Only read when there is one. */
    readonly own: string
    /** Under a key that reads like a secret. */
    readonly named: boolean
    readonly place: Place
  }

  function keptText(value: unknown, text: string, at: At): unknown {
    const rule = ruleFor(text)
    if (rule === 'drop' || short.get(at.own)?.has(text.trim()) || (at.named && secrets.posted.has(text.trim()))) {
      note(result.dropped, at.place)

      return DROPPED
    }
    if (rule === 'keep') return value
    note(result.quoted, at.place)

    return NEUTRAL_MESSAGE
  }

  /** The value at `root`, copied; `root` itself when nothing in it had to go. */
  function copy(root: unknown, start: At, depth: number): unknown {
    /** Objects already copied: the data may hold the same one twice, or itself. */
    const copies = new Map<object, object>()
    const open: { from: object; to: object; at: At }[] = []
    let changed = false
    let hasClass = false

    const kept = (value: unknown, at: At): unknown => {
      const text = textOf(value)
      const next = text === undefined ? keptObject(value, at) : keptText(value, text, at)
      if (next === DROPPED || (text !== undefined && next !== value)) changed = true

      return next
    }
    const keptObject = (value: unknown, at: At): unknown => {
      if (typeof value !== 'object' || value === null) return value
      const known = copies.get(value)
      if (known !== undefined) return known
      const json = jsonOf(value)
      if (json !== value) {
        const next = depth < JSON_DEPTH ? copy(json, at, depth + 1) : DROPPED
        if (next === json) return value
        changed = true

        return next
      }
      const to = emptyLike(value)
      if (to === undefined) return value
      if (!Array.isArray(value) && !isRecord(value)) hasClass = true
      copies.set(value, to)
      open.push({ from: value, to, at })

      return to
    }

    const first = kept(root, start)
    for (let next = open.pop(); next !== undefined; next = open.pop()) {
      const { from, to, at } = next
      if (Array.isArray(from)) {
        for (const item of from) {
          const value = kept(item, at)
          if (value !== DROPPED) (to as unknown[]).push(value)
        }
        continue
      }
      for (const [key, inner] of Object.entries(from)) {
        const named = at.named || readsLikeSecret(at.parent, key)
        const own = short.size === 0 ? '' : (nameParts(key).at(-1) ?? at.own)
        const value = kept(inner, { parent: key, own, named, place: { key, up: at.place } })
        if (value !== DROPPED) Object.defineProperty(to, key, { value, enumerable: true, configurable: true, writable: true })
      }
    }

    if (changed && hasClass) result.copiedClass = true

    return changed ? first : root
  }

  const cleaned = copy(data, { parent: '', own: '', named: false, place: { key: '', up: undefined } }, 0)
  result.data = cleaned === DROPPED ? undefined : cleaned

  return result
}

/** An object literal, or one without a prototype. */
function isRecord(value: object): boolean {
  const proto = Object.getPrototypeOf(value) as unknown

  return proto === Object.prototype || proto === null
}

/** What JSON would read of `value`: its `toJSON()`, when it has one. */
function jsonOf(value: object): unknown {
  const { toJSON } = value as { toJSON?: unknown }
  if (typeof toJSON !== 'function' || value instanceof Date) return value
  try {
    return toJSON.call(value)
  } catch {
    // Sending it fails the same way, and says so.
    return value
  }
}
