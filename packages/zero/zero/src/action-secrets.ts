// The secrets of one posted form, by VALUE. The names are read once, in one pass
// over what was posted (`collectSecrets`). Everything after that compares
// texts: an issue's message (`quoteTest`), the data of `fail()`
// (`action-answer.ts`), the development warnings. So the work grows with the
// size of the post, never with the length of a path in it.
import { looksLikeSecret, nameParts } from './secret-names'

/** The value of one secret field: what was typed, or the name of a file. */
interface PostedSecret {
  readonly text: string
  readonly file: boolean
  /** Named in the action's `secrets`; else its name reads like a secret. */
  readonly declared: boolean
  /** Development only: the name of the field, for a warning. */
  readonly name: string
}

/** What {@link collectSecrets} found in one post. */
export interface PostedSecrets {
  readonly found: readonly PostedSecret[]
  /**
   * The declared ones under {@link SHORT} characters, by the last part of the
   * name they were posted under. A `1` is in most answers, so they only count
   * under that key.
   */
  readonly short: ReadonlyMap<string, ReadonlySet<string>>
  /** Every text of the post, a secret or not. */
  readonly posted: ReadonlySet<string>
}

/**
 * A shorter secret is no evidence by itself: one digit is in every other
 * sentence. Declared, it counts under its own key ({@link PostedSecrets.short});
 * known only by its name, it is not compared.
 */
const SHORT = 4

/** Where a value stands, from the inside out. Its text is only made for a warning. */
export interface Place {
  readonly key: string
  readonly up: Place | undefined
}

/** `rows[0][account][pin]` is `rows.account.pin`: the last parts of the path, without positions. */
export function placeName(place: Place | undefined): string {
  const keys: string[] = []
  for (let at = place; at !== undefined && keys.length < 10; at = at.up) keys.unshift(...nameParts(at.key.slice(0, 200)))

  return keys.join('.')
}

/** Reads each name once per parent: a list of a thousand rows has a few names. */
export function nameReader(): (parent: string, key: string) => boolean {
  const known = new Map<string, boolean>()

  return (parent, key) => {
    const name = `${parent}.${key}`
    let isSecret = known.get(name)
    if (isSecret === undefined) known.set(name, (isSecret = looksLikeSecret(name)))

    return isSecret
  }
}

/** A value a form can hold as text. */
export function textOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value

  return typeof value === 'number' ? String(value) : undefined
}

/** What is left to see of the declared names after the path went through `parts`; an empty list is a name seen whole. */
function seeParts(left: string[][], parts: readonly string[]): string[][] {
  let next = left
  for (const part of parts) {
    if (next.length === 0) return next
    next = next.filter((names) => names.length === 0 || names[0] === part).map((names) => names.slice(1))
  }

  return next
}

/**
 * The secrets in `fields` (the entries of a form, or of a JSON body), declared
 * in `secrets` or named like one, and all that is nested under them. One pass:
 * a name is read once per parent, a value is looked at once.
 */
export function collectSecrets(secrets: readonly string[], fields: Iterable<readonly [string, unknown]>): PostedSecrets {
  interface Open {
    readonly value: object
    /** The declared names this path has started: the parts still to see. */
    readonly left: string[][]
    /** The key it stands under: `card.number` reads like a secret, `number` does not. */
    readonly parent: string
    readonly named: boolean
    readonly place: Place | undefined
  }
  const found: PostedSecret[] = []
  const short = new Map<string, Set<string>>()
  const posted = new Set<string>()
  const readsLikeSecret = nameReader()
  const open: Open[] = []

  const see = (value: unknown, at: Omit<Open, 'value'>): void => {
    const file = value instanceof File
    const text = file ? value.name : textOf(value)
    if (text === undefined) {
      if (typeof value === 'object' && value !== null) open.push({ value, ...at })

      return
    }
    const trimmed = text.trim()
    if (trimmed === '') return
    if (!file) posted.add(trimmed)
    const declared = at.left.some((names) => names.length === 0)
    if (!declared && !at.named) return
    if (trimmed.length < SHORT) {
      if (declared) short.set(at.parent, (short.get(at.parent) ?? new Set()).add(trimmed))

      return
    }
    found.push({ text, file, declared, name: process.env.NODE_ENV === 'production' ? '' : placeName(at.place) })
  }
  const enter = (entries: Iterable<readonly [string, unknown]>, at: Omit<Open, 'value'>): void => {
    for (const [key, value] of entries) {
      const parts = nameParts(key)
      see(value, {
        left: seeParts(at.left, parts),
        parent: parts.at(-1) ?? at.parent,
        named: at.named || readsLikeSecret(at.parent, key),
        place: { key, up: at.place },
      })
    }
  }

  enter(fields, { left: secrets.map((name) => name.split('.')), parent: '', named: false, place: undefined })
  for (let next = open.pop(); next !== undefined; next = open.pop()) {
    const { value, ...at } = next
    // A position is no name: the items stand where the list stands.
    if (Array.isArray(value)) for (const item of value) see(item, at)
    else enter(Object.entries(value), at)
  }

  return { found, short, posted }
}

/** The shortest piece of a secret, as typed, that counts as quoting it. */
const PIECE = 4

/**
 * The same for a secret reduced to its letters and digits. Longer, because a
 * sentence without its spaces shares four characters by chance far more often
 * ("At least 12" holds `T12`); a reduced secret of {@link LETTERS_WHOLE} to
 * five characters counts whole, and a shorter one says nothing.
 */
const LETTERS_PIECE = 6
const LETTERS_WHOLE = 3

/**
 * A third of a long secret is the piece to look for: a passphrase of four words
 * shares four letters with most sentences. Few sizes, because a message is read
 * through once per size.
 */
const PIECE_SIZES = [16, 12, 8, 6]

function pieceOf(length: number, least: number): number {
  return PIECE_SIZES.find((size) => size > least && size * 3 <= length) ?? least
}

/**
 * Most secret text one submission is compared with, in UTF-16 code units over
 * all its secret fields. Past it nothing is compared: every message counts as
 * quoting a secret, so a huge value costs wording, never a leak or CPU time.
 */
export const SECRET_COMPARE_LIMIT = 16 * 1024

/**
 * Most secret files one submission is compared with. A message is read
 * through once per length of a file name, and a post can hold thousands of
 * names. Past it every message counts as quoting a secret, like above.
 */
export const SECRET_FILE_LIMIT = 20

/** Longest message that is compared, in UTF-16 code units. A longer one counts as quoting a secret. */
export const MESSAGE_COMPARE_LIMIT = 4 * 1024

/** Most comparisons for one answer. Past it every text counts as quoting a secret. */
const COMPARISONS_LIMIT = 2_000_000

/** Says that something is wrong with a field, and nothing about what was typed. */
export const NEUTRAL_MESSAGE = 'Invalid value'

/**
 * Upper case, which (unlike lower case) does not depend on the letters around;
 * composed, because macOS sends the letters of a file name decomposed.
 */
function foldCase(text: string): string {
  return text.normalize('NFC').toUpperCase()
}

/**
 * Only the letters and digits, so a value that was regrouped or normalized is
 * still the same: `123 456` and `123456`, an IBAN in groups of four, `é` as one
 * or two characters, full-width digits.
 */
export function lettersAndDigits(text: string): string {
  return foldCase(text.normalize('NFKD')).replace(/[^\p{L}\p{N}]+/gu, '')
}

const JSON_ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' }
const HTML_NAMES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

function withoutJsonEscapes(text: string): string {
  return text.replace(/\\(?:u([0-9a-f]{4})|(.))/gis, (_all, hex: string | undefined, char: string) =>
    hex === undefined ? (JSON_ESCAPES[char] ?? char) : String.fromCharCode(Number.parseInt(hex, 16)),
  )
}

/** `text` with its numeric and basic named character references read. */
export function withoutHtmlEscapes(text: string): string {
  return text.replace(
    /&(?:#x([0-9a-f]{1,4})|#(\d{1,5})|(amp|lt|gt|quot|apos|nbsp));/gi,
    (_all, hex: string | undefined, decimal: string | undefined, name: string) => {
      if (hex !== undefined) return String.fromCharCode(Number.parseInt(hex, 16))

      return decimal === undefined ? HTML_NAMES[name.toLowerCase()]! : String.fromCharCode(Number(decimal))
    },
  )
}

/** `text` as it may read once JSON or HTML escaping is undone. */
export function spellingsOf(text: string): string[] {
  if (!/[\\&]/.test(text)) return [text]
  const plain = withoutHtmlEscapes(text)

  return [...new Set([text, plain, withoutJsonEscapes(text), withoutJsonEscapes(plain)])]
}

/** Texts to look for, by length: a message is read through once per length. */
type Needles = Map<number, Set<string>>

function addNeedle(needles: Needles, text: string): void {
  if (text === '') return
  const same = needles.get(text.length)
  if (same) same.add(text)
  else needles.set(text.length, new Set([text]))
}

/** Every piece of `size` characters of `text`; a shorter text whole. */
function addPieces(needles: Needles, text: string, size: number): void {
  if (text.length < size) addNeedle(needles, text)
  for (let i = 0; i + size <= text.length; i++) addNeedle(needles, text.slice(i, i + size))
}

function holds(needles: Needles, text: string): boolean {
  for (const [size, texts] of needles) {
    for (let i = 0; i + size <= text.length; i++) if (texts.has(text.slice(i, i + size))) return true
  }

  return false
}

function shortNeedles(texts: Iterable<string> = []): Needles {
  const needles: Needles = new Map()
  for (const text of texts) addNeedle(needles, foldCase(text))

  return needles
}

/**
 * A test for one answer: does an issue's message or param quote a posted
 * secret? It is compared twice:
 *
 * 1. as typed, but for letter case and JSON or HTML escaping: {@link PIECE} or
 *    more characters of a secret in a row count (a library may cut the value
 *    short), more of a long one ({@link pieceOf}). A file counts by its whole
 *    name, and a shorter secret whole, in an issue about its own `key`.
 * 2. by letters and digits only ({@link lettersAndDigits}), for a value that
 *    was regrouped or normalized: {@link LETTERS_PIECE} or more in a row.
 *
 * A sentence that shares four characters with the secret by chance counts too.
 * A safety net for library messages: a check must not put the typed value into
 * its message.
 */
export function quoteTest({ found, short }: PostedSecrets): (text: string, key?: string) => boolean {
  const size = found.reduce((sum, { text }) => sum + text.length, 0)
  if (size > SECRET_COMPARE_LIMIT || found.filter(({ file }) => file).length > SECRET_FILE_LIMIT) return () => true
  const typed: Needles = new Map()
  const reduced: Needles = new Map()
  for (const { text, file } of found) {
    const folded = foldCase(text)
    if (file) {
      addNeedle(typed, folded)
      continue
    }
    addPieces(typed, folded, pieceOf(folded.length, PIECE))
    const letters = lettersAndDigits(text)
    if (letters.length >= LETTERS_WHOLE) addPieces(reduced, letters, pieceOf(letters.length, LETTERS_PIECE))
  }
  if (typed.size === 0 && short.size === 0) return () => false
  let left = COMPARISONS_LIMIT

  return (text, key = '') => {
    if (text.length > MESSAGE_COMPARE_LIMIT) return true
    const own = shortNeedles(short.get(key))
    left -= text.length * (typed.size + reduced.size + own.size)

    return (
      left < 0 ||
      spellingsOf(text).some((spelling) => {
        const folded = foldCase(spelling)

        return holds(typed, folded) || holds(own, folded) || holds(reduced, lettersAndDigits(spelling))
      })
    )
  }
}

/**
 * Development only: the undeclared fields, at most 20, whose WHOLE value one of
 * `texts` holds. For the warning, which must not be wrong about a fixed
 * sentence. So only a value of four or more letters and digits counts, at least
 * one of them a digit: a sentence may hold a typed word ("Invalid token") by
 * chance.
 */
export function quotedFields({ found }: PostedSecrets, texts: readonly string[]): string[] {
  const read = texts.flatMap((text) => spellingsOf(text.slice(0, MESSAGE_COMPARE_LIMIT)).map(lettersAndDigits))
  const quoted = found
    .filter(({ declared, name }) => !declared && name !== '')
    .slice(0, 20)
    .filter(({ text }) => {
      const letters = lettersAndDigits(text)

      return letters.length >= 4 && /\p{N}/u.test(letters) && read.some((sentence) => sentence.includes(letters))
    })

  return [...new Set(quoted.map(({ name }) => name))]
}

/** Development only: the warnings already given. Cleared at 1000, so names built from data cannot grow it. */
const warned = new Set<string>()

/** Development only: warns once per action, field and kind of mistake. */
export function warnSecretOnce(kind: 'data' | 'echo' | 'field' | 'message', id: string, name: string, message: string): void {
  const key = `${kind} ${id} ${name}`
  if (warned.has(key)) return
  if (warned.size >= 1000) warned.clear()
  warned.add(key)
  // oxlint-disable-next-line no-console
  if (process.env.NODE_ENV !== 'production') console.warn(message)
}
