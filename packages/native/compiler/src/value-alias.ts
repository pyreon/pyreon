// A local that is written through a property AND copied before that write (N3 of the #5128 review).
//
// `const o = { n: 0 }; o.n = x` lowers to a Swift `var o` (a struct VALUE) and a Kotlin `val o` (a data class, a
// REFERENCE). On the web `o` is one object: `const p = o; o.n = 5; return p.n` reads 5. Swift copied the struct into
// `p` before the write, so it reads 0; Kotlin reads 5. The same happens for a copy put in an array or an object, passed
// as an argument, or captured by a closure. Nothing said so, so the struct-value lowering is named wherever the copy
// could be stale: a bare read of the local (not `o.n`) that comes BEFORE a write through it, sits in the same loop as
// one (the next iteration writes after it), or is inside a closure, or any read when the write is inside a closure
// (either may run later than it reads).

import { childStatementLists } from './throw-lowering'
import type { ExprIR, StatementIR } from './types'

type LetStatement = Extract<StatementIR, { kind: 'let' }>
type Site = { seq: number; loops: readonly number[]; inClosure: boolean }

const MUTATING_METHODS = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill'])

/** The warnings for `stmts` (a function body): one per local written through a property after a copy of it. */
export function aliasedValueLocalWarnings(stmts: readonly StatementIR[]): string[] {
  const lets = new Map<string, LetStatement | null>()
  collectLets(stmts, lets)
  const writes = new Map<string, Site[]>()
  const uses = new Map<string, Site[]>()
  let seq = 0
  let loopSeq = 0
  const loops: number[] = []
  const add = (map: Map<string, Site[]>, name: string, inClosure: boolean): void => {
    if (lets.get(name) == null) return
    map.set(name, [...(map.get(name) ?? []), { seq, loops: [...loops], inClosure }])
  }
  const walk = (list: readonly StatementIR[], inClosure: boolean): void => {
    for (const s of list) {
      seq++
      const written = writtenThroughProperty(s)
      if (written !== undefined) add(writes, written, inClosure)
      readBare(s, (name, closure) => add(uses, name, inClosure || closure), (body) => walk(body, true))
      const isLoop = s.kind === 'for-of' || s.kind === 'for-range' || s.kind === 'while' || s.kind === 'do-while'
      if (isLoop) loops.push(++loopSeq)
      for (const child of childStatementLists(s)) walk(child, inClosure)
      if (isLoop) loops.pop()
    }
  }
  walk(stmts, false)
  const out: string[] = []
  for (const [name, ws] of writes) {
    const stale = (uses.get(name) ?? []).some(
      (u) => u.inClosure || ws.some((w) => w.inClosure || u.seq < w.seq || u.loops.some((l) => w.loops.includes(l))),
    )
    if (stale) out.push(aliasedValueLocalWarning(name))
  }

  return out
}

export function aliasedValueLocalWarning(name: string): string {
  return (
    `The local \`${name}\` is written through a property (\`${name}.x = …\`) after a copy of it was taken (another ` +
    `binding, an array or object element, an argument, or a closure). On the web both are one object, so the copy sees ` +
    `the write; natively \`${name}\` is a struct VALUE on iOS, so the Swift copy keeps the old value (Kotlin's data ` +
    `class is shared, as on the web). Write the property before taking the copy, or build the final value in one literal.`
  )
}

/** Every `let` declared in the body by name; a name declared twice maps to null (not judged). */
function collectLets(list: readonly StatementIR[], out: Map<string, LetStatement | null>): void {
  for (const s of list) {
    if (s.kind === 'let') out.set(s.name, out.has(s.name) ? null : s)
    for (const child of childStatementLists(s)) collectLets(child, out)
  }
}

/** The local a statement writes through a property: `o.n = …`, `o.n++`, `o.items.push(…)`. */
function writtenThroughProperty(s: StatementIR): string | undefined {
  // A PROPERTY write: an element write (`xs[i] = v`) is an array's, whose copies Swift and Kotlin already treat as
  // their own collections do, and is not this struct-value case.
  if (s.kind === 'assign' && s.target.kind === 'member') return rootName(s.target)
  if (s.kind !== 'expr') return undefined
  const e = s.expr
  if (e.kind === 'update' && e.argument.kind === 'member') return rootName(e.argument)
  if (e.kind === 'call' && e.callee.kind === 'member' && typeof e.callee.property === 'string' && MUTATING_METHODS.has(e.callee.property)) {
    const receiver = e.callee.object

    return receiver.kind === 'identifier' ? undefined : rootName(receiver)
  }

  return undefined
}

function rootName(e: ExprIR): string | undefined {
  let root = e
  while (root.kind === 'member' || root.kind === 'index' || root.kind === 'paren') root = root.kind === 'paren' ? root.inner : root.object

  return root.kind === 'identifier' ? root.name : undefined
}

const NESTED_STATEMENT_KEYS = new Set(['then', 'elseBody', 'body', 'cases', 'catchBody', 'finallyBody'])

/**
 * Calls `use` for each BARE read of a name in the statement's own expressions (not `o.n`, whose root is read through
 * a property), and `closureBody` for each block-bodied closure's statements.
 */
function readBare(s: StatementIR, use: (name: string, inClosure: boolean) => void, closureBody: (body: readonly StatementIR[]) => void): void {
  const visit = (n: unknown, inClosure: boolean): void => {
    if (Array.isArray(n)) {
      for (const x of n) visit(x, inClosure)
      return
    }
    if (n === null || typeof n !== 'object') return
    const node = n as { kind?: string } & Record<string, unknown>
    if (node.kind === 'identifier' && typeof node.name === 'string') {
      use(node.name, inClosure)
      return
    }
    if (node.kind === 'member' || node.kind === 'index') {
      const object = node.object as ExprIR
      if (object.kind !== 'identifier') visit(object, inClosure)
      if (node.kind === 'index') visit(node.index, inClosure)

      return
    }
    if (node.kind === 'arrow') {
      const arrow = node as unknown as Extract<ExprIR, { kind: 'arrow' }>
      if (arrow.stmts !== undefined && arrow.stmts.length > 0) closureBody(arrow.stmts)
      visit(arrow.body, true)

      return
    }
    for (const [k, v] of Object.entries(node)) if (k !== 'kind') visit(v, inClosure)
  }
  for (const [k, v] of Object.entries(s)) {
    if (s.kind === 'let' && k === 'name') continue
    if (!NESTED_STATEMENT_KEYS.has(k)) visit(v, false)
  }
}
