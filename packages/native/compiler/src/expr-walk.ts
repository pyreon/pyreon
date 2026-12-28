import type { ExprIR } from './types'

/**
 * Pre-order walk over every ExprIR node reachable from `e` (descending
 * into JSX attrs + children, arrow bodies, call args, object fields,
 * etc.). `visit` runs on each node before its children, so a nested
 * reduce inside a reducer body is still reached. An arrow's statement body
 * (`stmts`) is not walked: callers that need it walk statements themselves.
 */
export function forEachExpr(e: ExprIR, visit: (n: ExprIR) => void): void {
  const walk = (n: ExprIR): void => {
    visit(n)
    forEachChildExpr(n, walk)
  }
  walk(e)
}

/**
 * The expressions directly inside `e`, in the order the web evaluates them. Exhaustive over the ExprIR union, checked by
 * the compiler (`never` in the default branch) and by `expr-walk-complete.test.ts`.
 */
export function forEachChildExpr(e: ExprIR, visit: (child: ExprIR) => void): void {
  switch (e.kind) {
    case 'literal':
    case 'identifier':
      return
    case 'call':
      visit(e.callee)
      for (const a of e.args) visit(a)
      return
    case 'member':
      visit(e.object)
      return
    case 'index':
      visit(e.object)
      visit(e.index)
      return
    case 'binary':
    case 'comparison':
    case 'logical':
      visit(e.left)
      visit(e.right)
      return
    case 'unary':
      visit(e.argument)
      return
    case 'update':
      visit(e.argument)
      if (e.value !== undefined) visit(e.value)
      return
    case 'ternary':
      visit(e.cond)
      visit(e.then)
      visit(e.otherwise)

      return
    case 'arrow':
      visit(e.body)
      return
    // A plugin's own expression: its argument slots are ordinary expressions (a reducer's arrow, a source read).
    case 'ext-expr':
      for (const a of e.args) visit(a)
      return
    case 'jsx-element':
      for (const a of e.attrs) {
        if (a.kind === 'attr') visit(a.value)
        else if (a.kind === 'event') visit(a.handler)
        else visit(a.argument)
      }
      for (const ch of e.children) if (ch.kind === 'expr') visit(ch.expr)
      return
    case 'jsx-fragment':
      for (const ch of e.children) if (ch.kind === 'expr') visit(ch.expr)
      return
    case 'array':
      for (const el of e.elements) visit(el)
      return
    case 'object':
      for (const f of e.fields) visit(f.value)
      if (e.spreads) for (const s of e.spreads) visit(s)
      return
    case 'paren':
      visit(e.inner)
      return
    case 'spread':
      visit(e.argument)
      return
    case 'template':
      for (const x of e.exprs) visit(x)
      return
    case 'await':
      visit(e.expr)
      return
    case 'json-parse':
    case 'json-stringify':
      visit(e.arg)
      return
    case 'new-collection':
      if (e.seed !== undefined) visit(e.seed)
      for (const [k, v] of e.entries ?? []) {
        visit(k)
        visit(v)
      }
      if (e.pairsFrom !== undefined) {
        visit(e.pairsFrom.source)
        visit(e.pairsFrom.key)
        visit(e.pairsFrom.value)
      }
      if (e.copyOf !== undefined) visit(e.copyOf)

      return
    default: {
      // A new ExprIR kind must be walked here: this fails to compile until it is.
      const unwalked: never = e
      throw new Error(`[Pyreon] forEachChildExpr: unwalked expression kind ${(unwalked as { kind: string }).kind}`)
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
