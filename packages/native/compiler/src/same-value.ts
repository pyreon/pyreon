/**
 * `a === b` where the kind of a value is known only when the program runs (`cell === 'total'` of a `string | number`,
 * `cells.includes(1)`, `switch (cell)`). Swift has no `==` for `Any?`, and Kotlin's compares a whole number with a
 * fractional one by their classes, so both ask `pyreonSame` of the runtime.
 */

import { madeIdentifier } from './binding'
import { inferType, typeIsOptional, unwrapOptionalType, type InferenceCtx } from './infer-type'
import { isNarrowablePath } from './optional-narrowing'
import { unparenExpr } from './render-slots'
import { isAny } from './type-unify'
import type { ExprIR, TypeIR } from './types'

const isNil = (e: ExprIR): boolean => e.kind === 'literal' && e.value === null

/** Whether `e` is `===` or `!==` with a value of several kinds. A test for `null` or `undefined` is the native one. */
export function comparesAny(e: Extract<ExprIR, { kind: 'comparison' }>, ctx: InferenceCtx): boolean {
  if ((e.op !== '==' && e.op !== '!=') || isNil(unparenExpr(e.left)) || isNil(unparenExpr(e.right))) return false

  return isAny(inferType(e.left, ctx)) || isAny(inferType(e.right, ctx))
}

/** The names in the functions that the search is written with. */
const ELEMENT = 'pyreonElement'
const GIVEN = 'pyreonGiven'
const LIST = 'pyreonList'
const WANTED = 'pyreonWanted'

const SEARCHES: ReadonlyMap<string, string> = new Map([
  ['includes', 'some'],
  ['indexOf', 'findIndex'],
  ['lastIndexOf', 'findLastIndex'],
])

/**
 * `cells.includes(x)` and `cells.indexOf(x)` on a list of several kinds, as the search by a comparison that they are. An
 * `x` that is worked out (`n() / 2`, `name().trim()`) is so once, as on the web: the search is a function of the two.
 * Where the list may be absent (`cells?.includes(x)`), `x` is worked out only for a list that is there.
 */
export function searchOfAny(e: Extract<ExprIR, { kind: 'call' }>, ctx: InferenceCtx): ExprIR | null {
  const { callee } = e
  const value = e.args[0]
  if (callee.kind !== 'member' || value === undefined || e.args.length !== 1) return null
  const search = SEARCHES.get(callee.property)
  if (search === undefined) return null
  const type = inferType(callee.object, ctx)
  const list = unwrapOptionalType(type)
  if (list.kind !== 'array' || !isAny(list.element)) return null
  const searchIn = (object: ExprIR, wanted: ExprIR): ExprIR => ({
    ...e,
    callee: { kind: 'member', object, property: search },
    args: [{ kind: 'arrow', params: [ELEMENT], body: { kind: 'comparison', op: '==', left: madeIdentifier(ELEMENT), right: wanted } }],
  })
  const isRead = value.kind === 'literal' || isNarrowablePath(value, ctx.propsParamName, ctx)
  const valueType = inferType(value, ctx)
  const result: TypeIR = { kind: callee.property === 'includes' ? 'boolean' : 'number' }
  const searchOnce = (object: ExprIR): ExprIR =>
    isRead
      ? searchIn(object, value)
      : {
          kind: 'call',
          callee: {
            kind: 'arrow',
            params: [LIST, WANTED],
            paramTypes: [list, valueType.kind === 'unknown' ? list.element : valueType],
            returnAnnot: result,
            body: searchIn(madeIdentifier(LIST), madeIdentifier(WANTED)),
          },
          args: [object, value],
        }
  if (!typeIsOptional(type)) return searchOnce(callee.object)
  const given = madeIdentifier(GIVEN)

  return {
    kind: 'call',
    callee: {
      kind: 'arrow',
      params: [GIVEN],
      paramTypes: [type],
      returnAnnot: { kind: 'union', branches: [result, { kind: 'undefined' }] },
      body: {
        kind: 'ternary',
        cond: { kind: 'comparison', op: '!=', left: given, right: { kind: 'literal', value: null } },
        then: searchOnce(given),
        otherwise: { kind: 'literal', value: null, undefined: true },
      },
    },
    args: [callee.object],
  }
}

/** A `Set` or the keys of a `Map` of several kinds, which iOS has no type for: its keys are hashed, and `Any?` is not. */
export const keyOfSeveralKindsWarning = (collection: 'Map' | 'Set'): string =>
  `The ${collection === 'Map' ? 'keys of a `Map` or `Record`' : 'values of a `Set`'} here are of several kinds (\`string | number\`), which does not build on iOS: a key has one type there. Use strings, \`String(id)\`.`
