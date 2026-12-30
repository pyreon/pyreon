/**
 * `a === b` where the kind of a value is known only when the program runs (`cell === 'total'` of a `string | number`,
 * `cells.includes(1)`, `switch (cell)`). Swift has no `==` for `Any?`, and Kotlin's compares a whole number with a
 * fractional one by their classes, so both ask `pyreonSame` of the runtime.
 */

import { madeIdentifier } from './binding'
import { inferType, type InferenceCtx } from './infer-type'
import { isNarrowablePath } from './optional-narrowing'
import { unparenExpr } from './render-slots'
import { isAny } from './type-unify'
import type { ExprIR } from './types'

const isNil = (e: ExprIR): boolean => e.kind === 'literal' && e.value === null

/** Whether `e` is `===` or `!==` with a value of several kinds. A test for `null` or `undefined` is the native one. */
export function comparesAny(e: Extract<ExprIR, { kind: 'comparison' }>, ctx: InferenceCtx): boolean {
  if ((e.op !== '==' && e.op !== '!=') || isNil(unparenExpr(e.left)) || isNil(unparenExpr(e.right))) return false

  return isAny(inferType(e.left, ctx)) || isAny(inferType(e.right, ctx))
}

const SEARCHES: ReadonlyMap<string, string> = new Map([
  ['includes', 'some'],
  ['indexOf', 'findIndex'],
  ['lastIndexOf', 'findLastIndex'],
])

/** `cells.includes(x)` and `cells.indexOf(x)` on a list of several kinds, as the search by a comparison that they are. */
export function searchOfAny(e: Extract<ExprIR, { kind: 'call' }>, ctx: InferenceCtx): ExprIR | null {
  const value = e.args[0]
  if (e.callee.kind !== 'member' || value === undefined || e.args.length !== 1) return null
  const search = SEARCHES.get(e.callee.property)
  if (search === undefined || !(value.kind === 'literal' || isNarrowablePath(value, ctx.propsParamName, ctx))) return null
  const list = inferType(e.callee.object, ctx)
  if (list.kind !== 'array' || !isAny(list.element)) return null
  const element = 'pyreonElement'

  return {
    ...e,
    callee: { ...e.callee, property: search },
    args: [{ kind: 'arrow', params: [element], body: { kind: 'comparison', op: '==', left: madeIdentifier(element), right: value } }],
  }
}

/** A `Set` or the keys of a `Map` of several kinds, which iOS has no type for: its keys are hashed, and `Any?` is not. */
export const keyOfSeveralKindsWarning = (collection: 'Map' | 'Set'): string =>
  `The ${collection === 'Map' ? 'keys of a `Map` or `Record`' : 'values of a `Set`'} here are of several kinds (\`string | number\`), which does not build on iOS: a key has one type there. Use strings, \`String(id)\`.`
