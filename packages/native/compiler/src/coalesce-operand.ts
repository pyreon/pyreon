// An operand of a `??` (Swift) or `?:` (Kotlin) the compiler builds itself.
//
// JavaScript's `??` binds LOOSER than comparison and equality, and a ternary or `&&` / `||` operand comes from its own
// sub-expression, so the web groups `v !== undefined ? v.length : n > 0 ? n : 0` as `v?.length ?? (n > 0 ? n : 0)`.
// Swift's `??` and Kotlin's `?:` bind TIGHTER than comparison, `&&`, `||` and the ternary: written bare, the fallback's
// own looser operator takes the coalesced value as its left operand (`(v?.length ?? n) > 0 ? n : 0`), which compiles
// and gives another value. An operand whose top level holds such an operator is parenthesized; any other operand is
// left as it is, so the emitted code does not change where the grouping was already right.

/** Binary operators that bind looser than Swift's `??` (comparison, logical, ternary, assignment), spaced as emitted. */
const SWIFT_LOOSER = [' == ', ' != ', ' === ', ' !== ', ' < ', ' > ', ' <= ', ' >= ', ' ~= ', ' && ', ' || ', ' ? ', ' : ', ' = ']

/** Operators that bind looser than Kotlin's `?:` (named checks, comparison, equality, logical, assignment). */
const KOTLIN_LOOSER = [' == ', ' != ', ' === ', ' !== ', ' < ', ' > ', ' <= ', ' >= ', ' && ', ' || ', ' in ', ' !in ', ' is ', ' !is ', ' = ']

/** What binds looser than Kotlin's `to`, an infix function: all of those, and `?:` itself. */
const KOTLIN_LOOSER_THAN_INFIX = [...KOTLIN_LOOSER, ' ?: ']

/** Kotlin expressions that run to the end of the text: `if (c) a else b ?: d` would put the `?: d` in the else branch. */
const KOTLIN_OPEN_ENDED = /^(if|when|try)\b/

const OPEN = new Set(['(', '[', '{'])
const CLOSE = new Set([')', ']', '}'])

/**
 * Whether `code` has one of `operators` outside every bracket, closure and string literal. A string's interpolation
 * (`\(…)` in Swift, `${…}` in Kotlin) is inside the literal, so it is skipped with it.
 */
function hasTopLevelOperator(code: string, operators: readonly string[], interpolation: '\\(' | '${'): boolean {
  let depth = 0
  let i = 0
  while (i < code.length) {
    const ch = code[i]!
    if (ch === '"') {
      i = skipString(code, i, interpolation)
      continue
    }
    // A Kotlin character literal (`'('`, `'\''`); Swift has none.
    if (ch === "'" && interpolation === '${') {
      const end = code[i + 1] === '\\' ? code.indexOf("'", i + 3) : i + 2
      i = end < 0 ? code.length : end + 1
      continue
    }
    if (OPEN.has(ch)) depth++
    else if (CLOSE.has(ch)) depth--
    else if (depth === 0 && ch === ' ' && operators.some((op) => code.startsWith(op, i))) return true
    i++
  }

  return false
}

/** The index after the string literal that starts at `start` (a `"` or `"""`), interpolations included. */
function skipString(code: string, start: number, interpolation: '\\(' | '${'): number {
  const quote = code.startsWith('"""', start) ? '"""' : '"'
  let i = start + quote.length
  while (i < code.length) {
    if (code.startsWith(interpolation, i)) {
      i = skipInterpolation(code, i + interpolation.length, interpolation)
      continue
    }
    // An escape (`\"`, `\\`, Kotlin's `\$`) is one character of the literal.
    if (code[i] === '\\') {
      i += 2
      continue
    }
    if (code.startsWith(quote, i)) return i + quote.length
    i++
  }

  return i
}

/** The index after the bracket that closes an interpolation whose body starts at `start`. */
function skipInterpolation(code: string, start: number, interpolation: '\\(' | '${'): number {
  let depth = 1
  let i = start
  while (i < code.length && depth > 0) {
    const ch = code[i]!
    if (ch === '"') {
      i = skipString(code, i, interpolation)
      continue
    }
    if (OPEN.has(ch)) depth++
    else if (CLOSE.has(ch)) depth--
    i++
  }

  return i
}

/** A Swift `??` operand: parenthesized when its own top-level operator binds looser than `??`. */
export function swiftCoalesceOperand(code: string): string {
  return hasTopLevelOperator(code, SWIFT_LOOSER, '\\(') ? `(${code})` : code
}

/**
 * A Kotlin `?:` operand: parenthesized when its top-level operator binds looser than `?:`. A LEFT operand that is an
 * `if` / `when` / `try` is too: the expression runs on to take the `?:` into its last branch.
 */
export function kotlinElvisOperand(code: string, side: 'left' | 'right'): string {
  const open = side === 'left' && KOTLIN_OPEN_ENDED.test(code.trimStart())

  return open || hasTopLevelOperator(code, KOTLIN_LOOSER, '${') ? `(${code})` : code
}

/**
 * One entry of a Kotlin map. `to` is an infix function: it binds tighter than `?:`, a comparison, `&&` and `||`, so
 * `"a" to n > 1L` is `("a" to n) > 1L`, which does not build. A key or a value with such an operator at its top level is
 * parenthesized, and so is a key that is an `if` / `when` / `try`, whose last branch would take the `to` with it. A value
 * that is an `if` runs to the end of the entry by itself.
 */
export function kotlinMapPair(key: string, value: string): string {
  const looser = (code: string): boolean => hasTopLevelOperator(code, KOTLIN_LOOSER_THAN_INFIX, '${')
  const k = KOTLIN_OPEN_ENDED.test(key) || looser(key) ? `(${key})` : key
  const v = !/^if\b/.test(value) && looser(value) ? `(${value})` : value

  return `${k} to ${v}`
}
