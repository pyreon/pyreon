// A function that may give `undefined` can end without a `return` on the web. A native function with a result returns one
// on every path.

import { alwaysReturns } from './block-accessor-lift'
import { typeIsOptional } from './infer-type'
import type { FunctionLists } from './promise-lowering'
import type { DeclIR, ExprIR, StatementIR } from './types'

/** Every bare `return` in `body` returns `undefined`, and so does a path that falls off its end. */
export function returnNilOnEveryPath(body: StatementIR[]): void {
  const undef = (): ExprIR => ({ kind: 'literal', value: null, undefined: true })
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (node === null || typeof node !== 'object') return
    const n = node as { kind?: string; expr?: unknown }
    if (n.kind === 'arrow') return
    if (n.kind === 'return' && n.expr === undefined) n.expr = undef()
    for (const v of Object.values(node)) walk(v)
  }
  walk(body)
  if (!alwaysReturns(body)) body.push({ kind: 'return', expr: undef() })
}

/** Complete the body of every function whose result may be `undefined`: `function find(id): Row | undefined { if (…) return row }`. */
export function returnMissingNils(file: FunctionLists): void {
  const decls: readonly DeclIR[] = [...file.helperFns, ...file.members, ...file.components.flatMap((c) => c.decls)]
  for (const d of decls) if (d.kind === 'function' && typeIsOptional(d.returnType)) returnNilOnEveryPath(d.body)
}
