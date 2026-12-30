/**
 * The key of a `<For>` row that is a value of several kinds: the row itself (`by={(cell) => cell}` over a
 * `(string | number)[]`), or a field of it (`id: string | number`). SwiftUI hashes a key and `Any?` is not `Hashable`;
 * Compose keeps one in a `Bundle` and takes no null. Both ask the runtime for the key such a value has: `\.id.pyreonKey`
 * and `pyreonKey(it.id)`.
 */

import { madeIdentifier } from './binding'
import { inferType, type InferenceCtx } from './infer-type'
import { isAny } from './type-unify'
import type { ExprIR, TypeIR } from './types'

/** Whether the rows of a list of `row`, keyed by the arrow `by` or by their `id`, have a key of several kinds. */
export function keyOfRowIsAny(row: TypeIR | undefined, by: ExprIR | undefined, ctx: InferenceCtx): boolean {
  if (row === undefined) return false
  if (by === undefined) return isAny(row) || isAny(inferType({ kind: 'member', object: ROW, property: 'id' }, withRow(ROW.name, row, ctx)))
  const param = by.kind === 'arrow' ? by.params[0] : undefined

  return by.kind === 'arrow' && param !== undefined && isAny(inferType(by.body, withRow(param, row, ctx)))
}

const ROW = madeIdentifier('pyreonRow')

const withRow = (name: string, row: TypeIR, ctx: InferenceCtx): InferenceCtx => ({ ...ctx, locals: new Map(ctx.locals).set(name, row) })
