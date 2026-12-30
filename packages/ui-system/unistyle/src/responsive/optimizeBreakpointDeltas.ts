import { canReset, type PropertyName, propertyName } from './resets'

/**
 * Mobile-first cascade optimizer.
 *
 * Given an ordered array of CSS strings (one per breakpoint, smallest first),
 * returns a parallel array where each breakpoint contains only what it changes.
 * This relies on mobile-first `@media (min-width: …)` semantics: what a smaller
 * breakpoint sets keeps applying at the larger ones, so repeating it is pure
 * byte waste.
 *
 * Example:
 *   ["color: red; padding: 0;", "color: red; padding: 1rem;"]
 *   → ["color: red; padding: 0;", "padding: 1rem;"]
 *
 * An entry is left out only if it still has its effect: it was written before,
 * and nothing that can reset it was written after it. With `background: red;
 * background-size: cover;` and then `background: blue; background-size: cover;`
 * the second `background-size` stays, because `background` resets it.
 *
 * Selector blocks (`&:hover { … }`, `@supports { … }`) are compared by their
 * exact text. Anything inside parens or quoted strings is skipped over so
 * `linear-gradient(red 0%, blue 100%)` and `content: ";"` parse correctly.
 */

interface Entry {
  /** The property of a declaration; `null` for a block. */
  prop: PropertyName | null
  /** The value of a declaration, or the entire "selector { body }". */
  text: string
}

const isSame = (a: Entry, b: Entry): boolean => a.prop === b.prop && a.text === b.text

const write = ({ prop, text }: Entry): string => (prop ? `${prop.name}: ${text};` : text)

// A `;` or a brace inside a comment must not split a declaration. Strings and
// `url(…)` are matched first and kept: `url(a/*.png)` holds no comment.
const COMMENT = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|url\([^)]*\))|\/\*[\s\S]*?(?:\*\/|$)/g

const stripComments = (css: string): string =>
  css.includes('/*') ? css.replace(COMMENT, (_, kept?: string) => kept ?? ' ') : css

/** Parse a CSS string into top-level declarations and opaque blocks. */
const parse = (css: string): Entry[] => {
  const entries: Entry[] = []
  const len = css.length

  let depth = 0
  let parenDepth = 0
  let quote = 0 // charCode of active quote (0 if none)
  let segmentStart = 0

  const pushSegment = (rawSegment: string) => {
    const trimmed = rawSegment.trim()
    /* v8 ignore next — defensive empty-segment guard */
    if (!trimmed) return
    // pushSegment is only reached for segments that ended with a top-level
    // ";" — full "selector { ... }" blocks are captured separately by the
    // brace walker, so this path always sees declarations (or malformed
    // declaration-shaped fragments).
    /* v8 ignore next — defensive trailing-semicolon strip */
    const text = trimmed.endsWith(';') ? trimmed.slice(0, -1) : trimmed
    const colonIdx = text.indexOf(':')
    /* v8 ignore next 4 — defensive malformed-declaration fallback */
    if (colonIdx <= 0) {
      // No ":" or starts with ":" → not a parseable declaration; keep raw
      entries.push({ prop: null, text: `${text};` })
      return
    }
    const prop = text.slice(0, colonIdx).trim()
    const value = text.slice(colonIdx + 1).trim()
    /* v8 ignore next 4 — defensive empty-prop-or-value fallback */
    if (!prop || !value) {
      entries.push({ prop: null, text: `${text};` })
      return
    }
    entries.push({ prop: propertyName(prop), text: value })
  }

  for (let i = 0; i < len; i++) {
    const code = css.charCodeAt(i)

    // Inside a quoted string — skip until matching quote (ignoring escapes)
    if (quote !== 0) {
      if (code === 92 /* \ */) {
        i++ // skip the next character
      } else if (code === quote) {
        quote = 0
      }
      continue
    }

    // Quote start
    if (code === 34 /* " */ || code === 39 /* ' */) {
      quote = code
      continue
    }

    // Parens — content (e.g. linear-gradient args) shouldn't be interpreted
    if (code === 40 /* ( */) {
      parenDepth++
      continue
    }
    if (code === 41 /* ) */) {
      /* v8 ignore next — defensive paren-depth guard */
      if (parenDepth > 0) parenDepth--
      continue
    }
    /* v8 ignore next — defensive paren-content skip */
    if (parenDepth > 0) continue

    if (code === 123 /* { */) {
      depth++
      continue
    }
    if (code === 125 /* } */) {
      depth--
      if (depth === 0) {
        // End of a top-level block — capture from segmentStart..i (inclusive)
        const raw = css.slice(segmentStart, i + 1).trim()
        // `raw` always contains at least the closing `}` at index i (the slice
        // spans segmentStart..i+1), so it can never trim to empty — the falsy
        // arm is a defensive guard the parser never reaches.
        /* v8 ignore next */
        if (raw) entries.push({ prop: null, text: raw })
        segmentStart = i + 1
      }
      continue
    }

    if (depth === 0 && code === 59 /* ; */) {
      pushSegment(css.slice(segmentStart, i))
      segmentStart = i + 1
    }
  }

  // Trailing segment (no terminating semicolon)
  /* v8 ignore start — defensive trailing-segment + unbalanced-braces handling; CSS input is engine-emitted and balanced */
  if (segmentStart < len) {
    const trailing = css.slice(segmentStart).trim()
    if (trailing) {
      if (depth > 0) {
        // Unbalanced braces — keep the rest as opaque so output isn't lossy
        entries.push({ prop: null, text: trailing })
      } else {
        pushSegment(trailing)
      }
    }
  }
  /* v8 ignore stop */

  return entries
}

/** Whether `later`, written after `entry`, can take away its effect. */
const undoes = (later: Entry, entry: Entry): boolean => {
  if (later.prop && entry.prop) return canReset(later.prop, entry.prop)
  // Between two cascade layers the order of the layers decides, not the order
  // of the text: the CSS of an instance (`@layer instance`) always wins.
  if (later.text.startsWith('@layer') !== entry.text.startsWith('@layer')) return false
  // Two blocks can match the same element with the same strength (`&:hover`,
  // `&:focus`), and an at-rule has the strength of a plain declaration.
  return later.prop || entry.prop ? (later.prop ? entry : later).text.startsWith('@') : true
}

/**
 * What makes `parse` and `write` change more in a text than the space after a `;`:
 * blocks, quotes, addresses, other spaces than a single one, an empty declaration,
 * a name in capitals.
 */
const UNUSUAL = /[{}"'\\\n\r\t\f]|url\(|:(?! )|\s[\s:;]|;;|^;|[A-Z][\w-]*:/

/** A text that nothing is compared with, as `parse` and `write` would leave it. */
const tidy = (css: string): string => {
  const text = stripComments(css).trim()
  if (UNUSUAL.test(text)) return parse(text).map(write).join(' ')
  const spaced = text.replace(/;(?=\S)/g, '; ')

  return !spaced || spaced.endsWith(';') ? spaced : `${spaced};`
}

/**
 * Apply the mobile-first cascade diff. The first breakpoint keeps everything;
 * the others are pruned to what they change.
 */
export const optimizeBreakpointDeltas = (cssStrings: string[]): string[] => {
  if (cssStrings.length <= 1) return cssStrings
  // Values without breakpoints, the common case: one text, and nothing to compare it with.
  if (cssStrings.findIndex(Boolean) === cssStrings.findLastIndex(Boolean)) return cssStrings.map(tidy)

  // Everything written so far, in the order it was written.
  const written: Entry[] = []

  return cssStrings.map((css) => {
    if (!css) return ''

    const entries = parse(stripComments(css))
    if (!written.length) {
      written.push(...entries)

      return entries.map(write).join(' ')
    }

    const kept: string[] = []

    // Whether the entry was written before and nothing after that undid it.
    // What comes again further down in this breakpoint undoes the entry either
    // way, so it is no reason to repeat it.
    const isInEffect = (entry: Entry, at: number): boolean => {
      for (let i = written.length - 1; i >= 0; i--) {
        const later = written[i]!
        if (isSame(later, entry)) return true
        if (undoes(later, entry) && !entries.some((e, j) => j > at && isSame(e, later))) {
          return false
        }
      }

      return false
    }

    entries.forEach((entry, i) => {
      if (isInEffect(entry, i)) return
      kept.push(write(entry))
      written.push(entry)
    })

    return kept.join(' ')
  })
}

export default optimizeBreakpointDeltas
