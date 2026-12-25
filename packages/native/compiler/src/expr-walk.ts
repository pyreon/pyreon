import type { ExprIR } from './types'

/**
 * Pre-order walk over every ExprIR node reachable from `e` (descending
 * into JSX attrs + children, arrow bodies, call args, object fields,
 * etc.). `visit` runs on each node before its children, so a nested
 * reduce inside a reducer body is still reached. Exhaustive over the
 * ExprIR union, checked by the compiler (`never` in the default branch) and
 * by `expr-walk-complete.test.ts`. An arrow's statement body (`stmts`) is
 * not walked: callers that need it walk statements themselves.
 */
export function forEachExpr(e: ExprIR, visit: (n: ExprIR) => void): void {
  visit(e)
  switch (e.kind) {
    case 'literal':
    case 'identifier':
      return
    case 'call':
      forEachExpr(e.callee, visit)
      for (const a of e.args) forEachExpr(a, visit)
      return
    case 'member':
      forEachExpr(e.object, visit)
      return
    case 'index':
      forEachExpr(e.object, visit)
      forEachExpr(e.index, visit)
      return
    case 'binary':
    case 'comparison':
    case 'logical':
      forEachExpr(e.left, visit)
      forEachExpr(e.right, visit)
      return
    case 'unary':
    case 'update':
      forEachExpr(e.argument, visit)
      return
    case 'ternary':
      forEachExpr(e.cond, visit)
      forEachExpr(e.then, visit)
      forEachExpr(e.otherwise, visit)

      return
    case 'arrow':
      forEachExpr(e.body, visit)
      return
    // A plugin's own expression: its argument slots are ordinary expressions (a reducer's arrow, a source read).
    case 'ext-expr':
      for (const a of e.args) forEachExpr(a, visit)
      return
    case 'jsx-element':
      for (const a of e.attrs) {
        if (a.kind === 'attr') forEachExpr(a.value, visit)
        else if (a.kind === 'event') forEachExpr(a.handler, visit)
        else forEachExpr(a.argument, visit)
      }
      for (const ch of e.children) if (ch.kind === 'expr') forEachExpr(ch.expr, visit)
      return
    case 'jsx-fragment':
      for (const ch of e.children) if (ch.kind === 'expr') forEachExpr(ch.expr, visit)
      return
    case 'array':
      for (const el of e.elements) forEachExpr(el, visit)
      return
    case 'object':
      for (const f of e.fields) forEachExpr(f.value, visit)
      if (e.spreads) for (const s of e.spreads) forEachExpr(s, visit)
      return
    case 'paren':
      forEachExpr(e.inner, visit)
      return
    case 'spread':
      forEachExpr(e.argument, visit)
      return
    case 'template':
      for (const x of e.exprs) forEachExpr(x, visit)
      return
    case 'await':
      forEachExpr(e.expr, visit)
      return
    case 'json-parse':
    case 'json-stringify':
      forEachExpr(e.arg, visit)
      return
    case 'new-collection':
      if (e.seed !== undefined) forEachExpr(e.seed, visit)
      for (const [k, v] of e.entries ?? []) {
        forEachExpr(k, visit)
        forEachExpr(v, visit)
      }
      if (e.pairsFrom !== undefined) {
        forEachExpr(e.pairsFrom.source, visit)
        forEachExpr(e.pairsFrom.key, visit)
        forEachExpr(e.pairsFrom.value, visit)
      }
      if (e.copyOf !== undefined) forEachExpr(e.copyOf, visit)

      return
    default: {
      // A new ExprIR kind must be walked here: this fails to compile until it is.
      const unwalked: never = e
      throw new Error(`[Pyreon] forEachExpr: unwalked expression kind ${(unwalked as { kind: string }).kind}`)
    }
  }
}

/** Whether `e` reads the binding `name` (a closure parameter of the same name is another binding). */
export function mentions(e: unknown, name: string): boolean {
  if (Array.isArray(e)) return e.some((x) => mentions(x, name))
  if (e === null || typeof e !== 'object') return false
  const n = e as ExprIR
  if (n.kind === 'identifier') return n.name === name
  if (n.kind === 'arrow' && n.params.includes(name)) return false

  return Object.entries(n).some(([k, v]) => k !== 'kind' && mentions(v, name))
}
