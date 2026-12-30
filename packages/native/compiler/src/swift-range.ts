/**
 * The ranges a count loop runs over on Swift. `a..<b` and `a...b` stop the app when `b` is below `a`, where the loop
 * on the web runs no turn: `for (let i = 1; i < xs.length; i++)` over an empty list, `for (let i = 1; i <= n; i++)`
 * with `n` 0, `Array.from({ length: n - 1 }, …)`. Kotlin's `until` and `..` are empty there.
 */

import type { ExprIR, TypeIR } from './types'

/** One bound: its IR, and the text the emitter wrote for it. */
export interface RangeBound {
  expr: ExprIR
  text: string
}

/** A whole number written in the source, `-1` included. */
function writtenNumber(e: ExprIR): number | undefined {
  if (e.kind === 'paren') return writtenNumber(e.inner)
  if (e.kind === 'unary' && e.op === '-') {
    const value = writtenNumber(e.argument)

    return value === undefined ? undefined : -value
  }

  return e.kind === 'literal' && typeof e.value === 'number' ? e.value : undefined
}

/**
 * The least value a bound can have, as far as it is written down: a number, or how many entries a list, text, map or
 * set has. The text tells those from a field that is called `length`, which can hold any number.
 */
function leastValue({ expr, text }: RangeBound): number | undefined {
  if (expr.kind === 'paren') return leastValue({ expr: expr.inner, text })
  const counts = expr.kind === 'member' && (expr.property === 'length' || expr.property === 'size')

  return counts && text.endsWith('.count') ? 0 : writtenNumber(expr)
}

/** Whether `.length` of a value of this type is a field the type declares (`type Track = { length: number }`), and no count of entries. */
export function declaresLength(type: TypeIR, structs: ReadonlyMap<string, ReadonlyMap<string, TypeIR>>): boolean {
  if (type.kind === 'union') return type.branches.some((branch) => declaresLength(branch, structs))
  if (type.kind === 'object') return type.fields.some((field) => field.name === 'length')

  return type.kind === 'typeRef' && structs.get(type.name)?.has('length') === true
}

/** A bound that can be written twice: naming it again runs nothing. */
function isPlain(e: ExprIR): boolean {
  return e.kind === 'identifier' || writtenNumber(e) !== undefined
}

/** What `for i in …` counts through from `from` to `to`, one by one: nothing when `to` is below `from`. */
export function swiftCountRange(from: RangeBound, to: RangeBound, inclusive: boolean): string {
  const start = writtenNumber(from.expr)
  const end = leastValue(to)
  if (start !== undefined && end !== undefined && start <= end) return `${from.text}${inclusive ? '...' : '..<'}${to.text}`
  if (inclusive) return `stride(from: ${from.text}, through: ${to.text}, by: 1)`
  if (isPlain(from.expr)) return `${from.text}..<Swift.max(${from.text}, ${to.text})`

  return `stride(from: ${from.text}, to: ${to.text}, by: 1)`
}
