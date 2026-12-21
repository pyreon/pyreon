/**
 * Where each reference of a name is bound, for a request lookup (an `@pyreon/http` endpoint is a MODULE binding, imported
 * or declared at the top level; a lookup must not reach past a closer binding of the same name).
 *
 * A reference is `module` (bound at the top level, imported, or not bound in the file), `function` (bound by the
 * top-level function that encloses it — a component's parameters and body declarations, which `parse.ts` resolves through
 * its `const` aliases), or `nested` (bound in any scope inside that function: a nested arrow's parameter, a block's
 * `const`, a `for` variable, a `catch` parameter). Computed per name, once per file, on demand.
 */
type AnyNode = { readonly type: string; readonly start?: number; readonly end?: number; readonly [key: string]: unknown }

export type ReferenceLevel = 'module' | 'function' | 'nested'

export interface Reference {
  readonly start: number
  readonly level: ReferenceLevel
}

interface Scope {
  readonly names: Set<string>
  /** 0: the program; 1: a function whose nearest enclosing scope is the program; 2+: anything inside one. */
  readonly depth: number
  readonly parent: Scope | undefined
}

const FUNCTION_TYPES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])
/** TypeScript nodes that wrap a VALUE expression; every other `TS*` node is a type and holds no reference. */
const TS_VALUE_WRAPPERS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion', 'TSInstantiationExpression'])
const SKIPPED_KEYS = new Set(['type', 'start', 'end', 'range', 'loc', 'typeAnnotation', 'returnType', 'typeParameters', 'typeArguments', 'superTypeArguments'])

/** The names a binding pattern declares (`a`, `{ a, b: c }`, `[d, ...e]`, `f = 1`). */
function bindPattern(p: AnyNode | null | undefined, out: Set<string>): void {
  if (p == null) return
  if (p.type === 'Identifier') out.add(p.name as string)
  else if (p.type === 'ObjectPattern') {
    for (const prop of (p.properties as AnyNode[]) ?? []) bindPattern(prop.type === 'RestElement' ? (prop.argument as AnyNode) : (prop.value as AnyNode), out)
  } else if (p.type === 'ArrayPattern') for (const el of (p.elements as (AnyNode | null)[]) ?? []) bindPattern(el, out)
  else if (p.type === 'AssignmentPattern') bindPattern(p.left as AnyNode, out)
  else if (p.type === 'RestElement') bindPattern(p.argument as AnyNode, out)
  else if (p.type === 'TSParameterProperty') bindPattern(p.parameter as AnyNode, out)
}

/** The declarations a statement list makes in its own scope (`let`/`const`/`var`, functions, classes, imports). */
function hoist(statements: readonly AnyNode[], out: Set<string>): void {
  for (const raw of statements) {
    const s = (raw.type === 'ExportNamedDeclaration' || raw.type === 'ExportDefaultDeclaration') && raw.declaration != null ? (raw.declaration as AnyNode) : raw
    if (s.type === 'VariableDeclaration') for (const d of (s.declarations as AnyNode[]) ?? []) bindPattern(d.id as AnyNode, out)
    else if ((s.type === 'FunctionDeclaration' || s.type === 'ClassDeclaration') && s.id != null) out.add((s.id as AnyNode).name as string)
    else if (s.type === 'ImportDeclaration' && s.importKind !== 'type') {
      for (const sp of (s.specifiers as AnyNode[]) ?? []) if (sp.importKind !== 'type') out.add((sp.local as AnyNode).name as string)
    }
  }
}

function levelOf(name: string, scope: Scope): ReferenceLevel {
  for (let s: Scope | undefined = scope; s !== undefined; s = s.parent) {
    if (!s.names.has(name)) continue

    return s.depth === 0 ? 'module' : s.depth === 1 ? 'function' : 'nested'
  }

  return 'module'
}

/** One walk: the name asked about and the references found. */
interface Walk {
  readonly name: string
  readonly out: Reference[]
}

const child = (parent: Scope): Scope => ({ names: new Set(), depth: parent.depth === 0 ? 1 : parent.depth + 1, parent })
const list = (v: unknown): AnyNode[] => (Array.isArray(v) ? (v as AnyNode[]) : [])

function visitFunction(w: Walk, fn: AnyNode, scope: Scope): void {
  const own = child(scope)
  if (fn.type === 'FunctionExpression' && fn.id != null) own.names.add((fn.id as AnyNode).name as string)
  for (const param of list(fn.params)) bindPattern(param, own.names)
  const body = fn.body as AnyNode | undefined
  const block = body?.type === 'BlockStatement' ? list(body.body) : undefined
  if (block !== undefined) hoist(block, own.names)
  for (const param of list(fn.params)) visitPattern(w, param, own)
  if (block !== undefined) for (const st of block) visit(w, st, own)
  else visit(w, body, own)
}

/** A pattern's defaults and computed keys are references; its names are not. */
function visitPattern(w: Walk, p: AnyNode | null | undefined, scope: Scope): void {
  if (p == null) return
  if (p.type === 'AssignmentPattern') {
    visitPattern(w, p.left as AnyNode, scope)
    visit(w, p.right as AnyNode, scope)
  } else if (p.type === 'ObjectPattern') {
    for (const prop of list(p.properties)) {
      if (prop.type === 'RestElement') visitPattern(w, prop.argument as AnyNode, scope)
      else {
        if (prop.computed === true) visit(w, prop.key as AnyNode, scope)
        visitPattern(w, prop.value as AnyNode, scope)
      }
    }
  } else if (p.type === 'ArrayPattern') for (const el of list(p.elements)) visitPattern(w, el, scope)
  else if (p.type === 'RestElement') visitPattern(w, p.argument as AnyNode, scope)
  else if (p.type === 'TSParameterProperty') visitPattern(w, p.parameter as AnyNode, scope)
}

function visitChildren(w: Walk, node: AnyNode, scope: Scope): void {
  for (const key of Object.keys(node)) {
    if (SKIPPED_KEYS.has(key)) continue
    const value = node[key]
    for (const v of Array.isArray(value) ? value : [value]) {
      if (v !== null && typeof v === 'object' && typeof (v as AnyNode).type === 'string') visit(w, v as AnyNode, scope)
    }
  }
}

function visitBlock(w: Walk, node: AnyNode, scope: Scope): void {
  const own = child(scope)
  hoist(list(node.body), own.names)
  for (const st of list(node.body)) visit(w, st, own)
}

function visitFor(w: Walk, node: AnyNode, scope: Scope): void {
  const own = child(scope)
  const head = (node.type === 'ForStatement' ? node.init : node.left) as AnyNode | null
  if (head?.type === 'VariableDeclaration') for (const d of list(head.declarations)) bindPattern(d.id as AnyNode, own.names)
  visitChildren(w, node, own)
}

type Visitor = (w: Walk, node: AnyNode, scope: Scope) => void

const keyed = (node: AnyNode, w: Walk, scope: Scope): void => {
  if (node.computed === true) visit(w, node.key as AnyNode, scope)
  visit(w, node.value as AnyNode, scope)
}

/** Node types whose children are not all references (or that open a scope). Every other node: all children. */
const VISITORS: Record<string, Visitor> = {
  Identifier: (w, node, scope) => {
    if (node.name === w.name && typeof node.start === 'number') w.out.push({ start: node.start, level: levelOf(w.name, scope) })
  },
  BlockStatement: visitBlock,
  StaticBlock: visitBlock,
  ForStatement: visitFor,
  ForInStatement: visitFor,
  ForOfStatement: visitFor,
  CatchClause: (w, node, scope) => {
    const own = child(scope)
    bindPattern(node.param as AnyNode, own.names)
    visit(w, node.body as AnyNode, own)
  },
  VariableDeclarator: (w, node, scope) => {
    visitPattern(w, node.id as AnyNode, scope)
    visit(w, node.init as AnyNode, scope)
  },
  MemberExpression: (w, node, scope) => {
    visit(w, node.object as AnyNode, scope)
    if (node.computed === true) visit(w, node.property as AnyNode, scope)
  },
  Property: (w, node, scope) => keyed(node, w, scope),
  MethodDefinition: (w, node, scope) => keyed(node, w, scope),
  PropertyDefinition: (w, node, scope) => keyed(node, w, scope),
  ClassDeclaration: (w, node, scope) => {
    visit(w, node.superClass as AnyNode, scope)
    visit(w, node.body as AnyNode, scope)
  },
  LabeledStatement: (w, node, scope) => visit(w, node.body as AnyNode, scope),
  ExportNamedDeclaration: (w, node, scope) => visit(w, node.declaration as AnyNode, scope),
  BreakStatement: () => {},
  ContinueStatement: () => {},
  ImportDeclaration: () => {},
  ExportAllDeclaration: () => {},
}

VISITORS.ClassExpression = VISITORS.ClassDeclaration!

function visit(w: Walk, node: AnyNode | null | undefined, scope: Scope): void {
  if (node == null) return
  const t = node.type
  if (FUNCTION_TYPES.has(t)) return visitFunction(w, node, scope)
  if (t.startsWith('TS')) {
    if (TS_VALUE_WRAPPERS.has(t)) visit(w, node.expression as AnyNode, scope)

    return
  }
  const visitor = VISITORS[t]
  if (visitor !== undefined) visitor(w, node, scope)
  else visitChildren(w, node, scope)
}

/** Every reference of `name` in `program`, with where it is bound. */
export function referencesOf(program: AnyNode, name: string): Reference[] {
  const w: Walk = { name, out: [] }
  const root: Scope = { names: new Set(), depth: 0, parent: undefined }
  hoist(list(program.body), root.names)
  for (const st of list(program.body)) visit(w, st, root)

  return w.out
}
