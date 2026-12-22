// A value that is ALWAYS absent: the result of a helper whose every return is `null` / `undefined` (#5152, #5253).
//
// Natively such a helper returns an optional of no value (Swift `Never?`, Kotlin `Nothing?`), typed with the nils its
// returns can give. Every read that does not ask WHICH nil it is lowers as for any absent value (`??`, `== null`,
// truthiness, `!`, an optional parameter or prop, a JSX child, a `join` element). A read that asks (its text, `===` a
// nil literal, `typeof`) is answered from the static kinds when there is one: an `undefined`-only helper prints
// "undefined" and is `=== undefined`. When the helper can return both, native has one nil and cannot say which the web
// held, so such a read is a compile error naming the helper and the read, never a value that differs (#5310).
import type { NilKind } from './nil-kind'
import type { ExprIR, TypeIR } from './types'
import { describeAccess } from './value-alias'

/** The kind of nil a value of type `t` always is, or undefined when it can hold a value. */
export function nilOnlyKind(t: TypeIR): NilKind | undefined {
  if (t.kind === 'undefined') return 'undefined'
  if (t.kind === 'null') return 'null'
  if (t.kind !== 'union' || t.branches.length === 0) return undefined
  if (!t.branches.every((b) => b.kind === 'null' || b.kind === 'undefined')) return undefined
  const undef = t.branches.some((b) => b.kind === 'undefined')
  const nul = t.branches.some((b) => b.kind === 'null')

  return undef && nul ? 'either' : undef ? 'undefined' : 'null'
}

/** Record that `t` is the return type of the nil-only helper `name`, so a refused read can name it. */
export function markNilOnlyHelperType(t: TypeIR, name: string): void {
  if (t.kind === 'union') t.nilHelper = name
}

/**
 * Throws when `expr` (of type `t`) holds a nil that may be `null` or `undefined` and `read` asks which. `read` says what
 * the source does with it (`its text`, `=== null`, `typeof`).
 */
export function refuseEitherNilRead(expr: ExprIR, t: TypeIR, read: string): void {
  if (nilOnlyKind(t) !== 'either') return
  const x = expr.kind === 'paren' ? expr.inner : expr
  const helper =
    (t.kind === 'union' ? t.nilHelper : undefined) ??
    (x.kind === 'call' && x.callee.kind === 'identifier' ? x.callee.name : undefined)
  const what =
    helper !== undefined
      ? `\`${describeAccess(expr)}\` (the result of \`${helper}\`, which returns both \`null\` and \`undefined\`)`
      : `\`${describeAccess(expr)}\` (always \`null\` or \`undefined\`, either one)`
  throw new Error(
    `[Pyreon] ${what} is read as ${read}, which on the web depends on WHICH nil it is. Natively there is one nil, so this read cannot give the web's answer on iOS or Android (#5310). ` +
      `Return one kind of nil from ${helper !== undefined ? `\`${helper}\`` : 'it'} (only \`null\`, or only \`undefined\`), or read it without asking which (\`?? fallback\`, \`== null\`, a truthiness test).`,
  )
}

/**
 * For a strict comparison of an always-nil value against a nil literal (`maybe(1) === null`): whether the web's answer
 * is the same as `== nil` (the kinds match) — the emit then flips the operator so the call still runs and the answer
 * is the web's. Undefined when the comparison is not of this shape. Throws for a value that can be either nil.
 */
export function strictNilComparison(
  e: { op: string; strict?: true; left: ExprIR; right: ExprIR },
  infer: (x: ExprIR) => TypeIR,
): { value: ExprIR; sameKind: boolean } | undefined {
  if (e.strict !== true || (e.op !== '==' && e.op !== '!=')) return undefined
  const lit = (x: ExprIR): 'null' | 'undefined' | undefined => {
    while (x.kind === 'paren') x = x.inner
    return x.kind === 'literal' && x.value === null
      ? x.undefined === true
        ? 'undefined'
        : 'null'
      : undefined
  }
  const pair =
    lit(e.right) !== undefined
      ? ([e.left, lit(e.right)!] as const)
      : lit(e.left) !== undefined
        ? ([e.right, lit(e.left)!] as const)
        : undefined
  if (pair === undefined) return undefined
  const [value, literal] = pair
  const t = infer(value)
  const kind = nilOnlyKind(t)
  if (kind === undefined) return undefined
  refuseEitherNilRead(value, t, `\`${e.op === '==' ? '===' : '!=='} ${literal}\``)

  return { value, sameKind: kind === literal }
}

/**
 * `maybe(1) == null` / `!= null` (loose) over an always-nil value: always `== nil` (`sameKind`). Undefined for any
 * other shape. A strict comparison goes through {@link strictNilComparison} first.
 */
export function looseNilComparison(
  e: { op: string; strict?: true; left: ExprIR; right: ExprIR },
  infer: (x: ExprIR) => TypeIR,
): { value: ExprIR; sameKind: boolean } | undefined {
  if (e.strict === true || (e.op !== '==' && e.op !== '!=')) return undefined
  const isNil = (x: ExprIR): boolean => {
    while (x.kind === 'paren') x = x.inner
    return x.kind === 'literal' && x.value === null
  }
  const value = isNil(e.right) ? e.left : isNil(e.left) ? e.right : undefined
  if (value === undefined || nilOnlyKind(infer(value)) === undefined) return undefined

  return { value, sameKind: true }
}
