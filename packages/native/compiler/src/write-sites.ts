// THE list of in-place writes a statement or an expression makes. Two decisions read it and must never disagree:
// which locals are emitted mutable (a Swift `var`, `parse.ts`) and which writes are proven to reach the only copy of
// what they change (`value-alias.ts`). When the `var` decision saw a write that the ownership check did not (an
// `o.n++` inside an initialiser, an argument, a ternary or an expression-bodied closure), the write compiled and
// changed a struct copy silently.

import type { ExprIR, StatementIR } from './types'

/** Array methods that change the receiver in place. */
export const MUTATING_METHODS = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'copyWithin'])

/**
 * `Map` / `Set` methods that change the receiver in place (both are value types on Swift). The names are
 * common (`count.set(v)` is a signal write), so such a write is a `collection` write: a consumer counts it only on a
 * receiver it knows is a `Map` or a `Set`.
 */
export const COLLECTION_METHODS = new Set(['set', 'add', 'delete', 'clear'])

/**
 * One in-place write: `target = value` (a statement), `target++` / `target--` (anywhere), or a mutating array method
 * on `target` (anywhere, `target` being the receiver).
 */
export type WriteSite =
  | { readonly kind: 'assign'; readonly target: ExprIR; readonly op: string; readonly value: ExprIR }
  | { readonly kind: 'update'; readonly target: ExprIR }
  | {
      readonly kind: 'mutator'
      readonly target: ExprIR
      readonly method: string
      readonly args: readonly ExprIR[]
      /** The call itself. */
      readonly call: Extract<ExprIR, { kind: 'call' }>
      /** A `Map` / `Set` method name: a write only on a receiver known to be one. */
      readonly collection?: true
    }

const NESTED_STATEMENT_KEYS = new Set(['then', 'elseBody', 'body', 'cases', 'catchBody', 'finallyBody'])

/**
 * The writes of the statement's OWN expressions (not its nested statement lists, not the bodies of closures in it):
 * a statement-level assignment, and every update or mutating call anywhere in its expressions.
 */
export function statementWrites(s: StatementIR): WriteSite[] {
  const out: WriteSite[] = []
  if (s.kind === 'assign') out.push({ kind: 'assign', target: s.target, op: s.op, value: s.value })
  for (const [k, v] of Object.entries(s)) {
    if (k === 'kind' || NESTED_STATEMENT_KEYS.has(k) || (s.kind === 'assign' && k === 'target')) continue
    collect(v, out)
  }
  if (s.kind === 'assign') collectIndexes(s.target, out)
  // A case test (`case o.n++:`) is the switch's own expression; the case bodies are nested statement lists.
  if (s.kind === 'switch') for (const c of s.cases) collect(c.tests, out)

  return out
}

/** The writes of an expression, not counting the bodies of closures inside it (each closure is its own body). */
export function expressionWrites(e: ExprIR): WriteSite[] {
  const out: WriteSite[] = []
  collect(e, out)

  return out
}

function collect(n: unknown, out: WriteSite[]): void {
  if (Array.isArray(n)) {
    for (const x of n) collect(x, out)
    return
  }
  if (n === null || typeof n !== 'object') return
  const node = n as ExprIR
  if (node.kind === 'arrow') return
  if (node.kind === 'update') {
    out.push(node.value === undefined ? { kind: 'update', target: node.argument } : { kind: 'assign', target: node.argument, op: node.op, value: node.value })
    collectIndexes(node.argument, out)
    if (node.value !== undefined) collect(node.value, out)

    return
  }
  if (node.kind === 'call' && node.callee.kind === 'member' && typeof node.callee.property === 'string') {
    const method = node.callee.property
    const site = { kind: 'mutator', target: node.callee.object, method, args: node.args, call: node } as const
    if (MUTATING_METHODS.has(method)) out.push(site)
    else if (COLLECTION_METHODS.has(method)) out.push({ ...site, collection: true })
  }
  for (const [k, v] of Object.entries(node)) if (k !== 'kind') collect(v, out)
}

/** Writes inside the index expressions of a written target (`xs[i++] = v`). */
function collectIndexes(target: ExprIR, out: WriteSite[]): void {
  let x = target
  for (;;) {
    if (x.kind === 'index') {
      collect(x.index, out)
      x = x.object
    } else if (x.kind === 'member') x = x.object
    else if (x.kind === 'paren') x = x.inner
    else if (x.kind === 'unary' && x.op === 'non-null') x = x.argument
    else return
  }
}

/** The root of an access chain, through members, indexes, parentheses and non-null `!` (`xs[0]!.n` → `xs`). */
export function chainRoot(target: ExprIR): ExprIR {
  let t = target
  for (;;) {
    if (t.kind === 'index' || t.kind === 'member') t = t.object
    else if (t.kind === 'paren') t = t.inner
    else if (t.kind === 'unary' && t.op === 'non-null') t = t.argument
    else return t
  }
}

/**
 * What a write needs of the local it is rooted at: `rebind` (the binding itself changes: `x = v`, `x++`, `xs[i] = v`,
 * `xs.push(v)`; a Swift array is a value) or `property` (a part of the value changes: `o.n = v`, `o.items.push(v)`,
 * `xs[0].n++`). Undefined when the write is not rooted at a plain name.
 */
export function writtenRoot(w: WriteSite): { name: string; how: 'rebind' | 'property' } | undefined {
  const root = chainRoot(w.target)
  if (root.kind !== 'identifier') return undefined
  let t = w.target
  while (t.kind === 'paren' || (t.kind === 'unary' && t.op === 'non-null')) t = t.kind === 'paren' ? t.inner : t.argument
  if (t.kind === 'identifier') return { name: root.name, how: 'rebind' }
  // An element written in place (`xs[i] = v`, `xs[i]++`, `xs[i].push(v)` through indexes only) rebinds the array.
  return { name: root.name, how: throughProperty(t) ? 'property' : 'rebind' }
}

/** Whether an access chain takes a property step anywhere (`o.n`, `xs[0].n`), not only indexes (`xs[0][1]`). */
function throughProperty(e: ExprIR): boolean {
  if (e.kind === 'member') return true
  if (e.kind === 'index') return throughProperty(e.object)
  if (e.kind === 'paren') return throughProperty(e.inner)
  if (e.kind === 'unary' && e.op === 'non-null') return throughProperty(e.argument)

  return false
}

/**
 * Each `push` / `unshift` whose RESULT is used (`const n = xs.push(x)`, `String(xs.push(x))`, a ternary branch): JS
 * returns the new length, Swift's `append` returns nothing and Kotlin's `add` returns `true`. A call that is a whole
 * statement, or the body of an expression-bodied closure (`forEach((v) => out.push(v))`), discards it.
 */
export function pushValueUses(stmts: readonly StatementIR[]): ExprIR[] {
  const out: ExprIR[] = []
  const visit = (n: unknown, discarded: boolean): void => {
    if (Array.isArray(n)) {
      for (const x of n) visit(x, false)
      return
    }
    if (n === null || typeof n !== 'object') return
    const node = n as ExprIR
    if (node.kind === 'arrow') {
      if (node.stmts !== undefined) walk(node.stmts)
      visit(node.body, true)

      return
    }
    if (node.kind === 'paren') {
      visit(node.inner, discarded)
      return
    }
    const isPush = node.kind === 'call' && node.callee.kind === 'member' && (node.callee.property === 'push' || node.callee.property === 'unshift')
    if (isPush && !discarded) out.push(node)
    for (const [k, v] of Object.entries(node)) if (k !== 'kind') visit(v, false)
  }
  const walk = (list: readonly StatementIR[]): void => {
    for (const s of list) {
      for (const [k, v] of Object.entries(s)) {
        if (k === 'kind' || NESTED_STATEMENT_KEYS.has(k)) continue
        visit(v, s.kind === 'expr' && k === 'expr')
      }
      for (const [k, v] of Object.entries(s)) if (NESTED_STATEMENT_KEYS.has(k) && Array.isArray(v)) walkNested(k, v)
    }
  }
  const walkNested = (k: string, v: unknown[]): void => {
    if (k !== 'cases') {
      walk(v as StatementIR[])
      return
    }
    for (const c of v as { tests?: unknown; body: StatementIR[] }[]) {
      visit(c.tests, false)
      walk(c.body)
    }
  }
  walk(stmts)

  return out
}

/** Every write in the statements, their nested blocks and every closure inside them (block or expression bodied). */
export function allWrites(stmts: readonly StatementIR[]): WriteSite[] {
  const out: WriteSite[] = []
  const closures = (n: unknown): void => {
    if (Array.isArray(n)) {
      for (const x of n) closures(x)
      return
    }
    if (n === null || typeof n !== 'object') return
    const node = n as ExprIR
    if (node.kind === 'arrow') {
      if (node.stmts !== undefined) walk(node.stmts)
      out.push(...expressionWrites(node.body))
    }
    for (const [k, v] of Object.entries(node)) if (k !== 'kind') closures(v)
  }
  const walk = (list: readonly StatementIR[]): void => {
    for (const s of list) {
      out.push(...statementWrites(s))
      for (const [k, v] of Object.entries(s)) {
        if (k === 'kind') continue
        if (k === 'cases' && Array.isArray(v)) {
          for (const c of v as { tests?: unknown; body: StatementIR[] }[]) {
            closures(c.tests)
            walk(c.body)
          }
        } else if (NESTED_STATEMENT_KEYS.has(k) && Array.isArray(v)) walk(v as StatementIR[])
        else closures(v)
      }
    }
  }
  walk(stmts)

  return out
}
