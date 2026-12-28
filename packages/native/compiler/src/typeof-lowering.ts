// `typeof x` — the web's type word, read from x's static type (#5253).
//
// Natively a value's type is fixed at compile time, so the word is too, except that an optional is absent or present
// at run time: `string | undefined` is "undefined" or "string". A value whose type the compiler does not know has no
// word (named by the emitters). A value that is always absent says which nil from its static kind ("undefined", or
// "object" for `null`, as the web says); one that may be either nil cannot (nil-only.ts, #5310).
import { refuseEitherNilRead } from './nil-only'
import { absentSpelling } from './optional-text'
import type { ExprIR, TypeIR } from './types'

/** What `typeof` gives for a value of type `t`: one word, or a word when present and another when absent. */
export type TypeofWords = {
  readonly present: string | undefined
  readonly absent: string | undefined
}

const PRESENT: Partial<Record<TypeIR['kind'], string>> = {
  string: 'string',
  number: 'number',
  boolean: 'boolean',
  function: 'function',
  array: 'object',
  map: 'object',
  set: 'object',
  object: 'object',
}

/**
 * The `typeof` words for `expr` of type `t` (normalized: a numeric alias already resolved), or undefined when the
 * compiler cannot say. `isEnum` reports a string-literal union alias, which is a string on the web. Throws for a value
 * that may be either nil.
 */
export function typeofWords(expr: ExprIR, t: TypeIR, isEnum: boolean): TypeofWords | undefined {
  refuseEitherNilRead(expr, t, '`typeof`')
  // An optional's absent word follows its text (`absentSpelling`): "object" where it prints `null`.
  const spelling = absentSpelling(t)
  const absent = spelling === null ? undefined : spelling === 'null' ? 'object' : 'undefined'
  const branches =
    t.kind === 'union'
      ? t.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')
      : t.kind === 'null' || t.kind === 'undefined'
        ? []
        : [t]
  if (branches.length === 0) return { present: undefined, absent }
  const words = new Set(
    branches.map((b) => (isEnum && b.kind === 'typeRef' ? 'string' : PRESENT[b.kind])),
  )
  if (words.size !== 1 || words.has(undefined)) return undefined

  return { present: [...words][0], absent }
}

/** Whether evaluating `e` can have an effect (a call, an assignment), so a static `typeof` word must still run it. */
export function typeofOperandHasEffects(e: ExprIR): boolean {
  if (e.kind === 'paren') return typeofOperandHasEffects(e.inner)
  if (e.kind === 'identifier' || e.kind === 'literal') return false
  if (e.kind === 'member') return typeofOperandHasEffects(e.object)

  return true
}

/** The emitted `typeof` for `operand` (already emitted) on `target`; `effects` keeps a static word's operand evaluated. */
export function typeofCode(
  words: TypeofWords,
  operand: string,
  effects: boolean,
  target: 'swift' | 'kotlin',
): string {
  const single =
    words.absent === undefined
      ? words.present
      : words.present === undefined
        ? words.absent
        : undefined
  if (single !== undefined) {
    if (!effects) return `"${single}"`

    return target === 'swift'
      ? `{ _ = ${operand}; return "${single}" }()`
      : `run { ${operand}; "${single}" }`
  }

  return target === 'swift'
    ? `(${operand} == nil ? "${words.absent!}" : "${words.present!}")`
    : `(if (${operand} == null) "${words.absent!}" else "${words.present!}")`
}

/** The warning for a `typeof` whose operand's type the compiler cannot tell (it emits `""`). */
export function typeofUnknownWarning(described: string): string {
  return `\`typeof ${described}\`: the compiler cannot tell this value's type, so native has no word for it and the emit is "" — give it a declared type, or test it another way (\`=== undefined\`, \`Array.isArray\`).`
}
