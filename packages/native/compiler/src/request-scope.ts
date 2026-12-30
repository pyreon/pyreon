/**
 * Where each reference of a name is bound, for a request lookup (an `@pyreon/http` endpoint is a MODULE binding, imported
 * or declared at the top level; a lookup must not reach past a closer binding of the same name).
 *
 * A reference is `module` (bound at the top level, imported, or not bound in the file), `function` (bound by the
 * top-level function that encloses it — a component's parameters and body declarations, which `parse.ts` resolves through
 * its `const` aliases), or `nested` (bound in any scope inside that function: a nested arrow's parameter, a block's
 * `const`, a `for` variable, a `catch` parameter). Computed per name, once per file, on demand.
 *
 * The same walk answers what a function reads from around it (`walkFree`, `declarationsAround`): a route guard runs
 * outside the component that writes it, so it must not close over one.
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

/** A function in any spelling: a declaration, an expression, an arrow. */
export const isFunctionNode = (node: AnyNode): boolean => FUNCTION_TYPES.has(node.type)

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

/** The names a binding pattern declares. */
export function namesBoundBy(p: AnyNode | null | undefined): Set<string> {
  const out = new Set<string>()
  bindPattern(p, out)

  return out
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

/** One walk over a tree, scope by scope. */
interface Walk {
  /** An identifier that reads or writes a variable. `bound`: a scope of the walked tree declares it. */
  readonly reference: (node: AnyNode, bound: boolean, scope: Scope) => void
  /** Called for every node before its children; `false` leaves them out. */
  readonly enter?: (node: AnyNode) => boolean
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
    let at: Scope | undefined = scope
    while (at !== undefined && !at.names.has(node.name as string)) at = at.parent
    w.reference(node, at !== undefined, scope)
  },
  BlockStatement: visitBlock,
  StaticBlock: visitBlock,
  // One scope for every case, as in JS.
  SwitchStatement: (w, node, scope) => {
    visit(w, node.discriminant as AnyNode, scope)
    const own = child(scope)
    for (const c of list(node.cases)) hoist(list(c.consequent), own.names)
    for (const c of list(node.cases)) visitChildren(w, c, own)
  },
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
  if (node == null || w.enter?.(node) === false) return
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
  const out: Reference[] = []
  const reference: Walk['reference'] = (node, _bound, scope) => {
    if (node.name === name && typeof node.start === 'number') out.push({ start: node.start, level: levelOf(name, scope) })
  }
  const root: Scope = { names: new Set(), depth: 0, parent: undefined }
  hoist(list(program.body), root.names)
  for (const st of list(program.body)) visit({ reference }, st, root)

  return out
}

/**
 * Walk `root` and report each variable it uses and does not declare itself: what it reads from around it. `enter` sees
 * every node first, and leaves out the children of one it answers `false` for.
 */
export function walkFree(root: AnyNode, free: (name: string) => void, enter?: (node: AnyNode) => boolean): void {
  const reference: Walk['reference'] = (node, bound) => {
    if (!bound) free(node.name as string)
  }
  visit({ reference, ...(enter !== undefined ? { enter } : {}) }, root, { names: new Set(), depth: 1, parent: undefined })
}

/** The variables `root` uses and does not declare itself. */
export function freeNames(root: AnyNode): Set<string> {
  const out = new Set<string>()
  walkFree(root, (name) => out.add(name))

  return out
}

/** The names a statement list declares, each with the node that gives it its value. An import declares nothing here. */
export function declarationsOf(statements: readonly AnyNode[]): Map<string, AnyNode> {
  const out = new Map<string, AnyNode>()
  for (const raw of statements) {
    if (raw.type === 'ImportDeclaration') continue
    const s = raw.type === 'ExportNamedDeclaration' && raw.declaration != null ? (raw.declaration as AnyNode) : raw
    for (const d of s.type === 'VariableDeclaration' ? list(s.declarations) : [s]) {
      const names = new Set<string>()
      if (d.type === 'VariableDeclarator') bindPattern(d.id as AnyNode, names)
      else hoist([d], names)
      for (const name of names) out.set(name, d)
    }
  }

  return out
}

/** What declares a name: the node that gives it its value, or, for a `parameter`, the function that takes it. */
export interface Declared {
  readonly node: AnyNode
  readonly parameter: boolean
}

/** The statements `at` declares names with in its own scope, and the names it declares without a statement. */
function scopeOf(at: AnyNode): { readonly statements: readonly AnyNode[]; readonly taken: readonly (AnyNode | null | undefined)[] } {
  if (FUNCTION_TYPES.has(at.type)) {
    const body = at.body as AnyNode | null

    return { statements: body?.type === 'BlockStatement' ? list(body.body) : [], taken: list(at.params) }
  }
  if (at.type === 'BlockStatement' || at.type === 'StaticBlock') return { statements: list(at.body), taken: [] }
  if (at.type === 'SwitchStatement') return { statements: list(at.cases).flatMap((c) => list(c.consequent)), taken: [] }
  if (at.type === 'CatchClause') return { statements: [], taken: [at.param as AnyNode | null] }
  const head = (at.type === 'ForStatement' ? at.init : /^For(?:In|Of)Statement$/.test(at.type) ? at.left : undefined) as AnyNode | null | undefined

  return { statements: head?.type === 'VariableDeclaration' ? [head] : [], taken: [] }
}

/** The names `at` declares in its own scope. */
function declaredBy(at: AnyNode): Map<string, Declared> {
  const { statements, taken } = scopeOf(at)
  const params = new Set<string>()
  for (const param of taken) bindPattern(param, params)
  const out = new Map([...params].map((name): [string, Declared] => [name, { node: at, parameter: true }]))
  for (const [name, declaration] of declarationsOf(statements)) out.set(name, { node: declaration, parameter: false })

  return out
}

/** A part of a module that declares names of its own. */
export interface NameScope {
  readonly at: AnyNode
  readonly names: ReadonlyMap<string, Declared>
  readonly around: NameScope | undefined
}

/** Every scope inside a module, in the order of its source; undefined when a part of it has no place in the source. */
export function scopesOf(program: AnyNode): readonly NameScope[] | undefined {
  const scopes: NameScope[] = []
  let placed = true
  const enter = (at: AnyNode): boolean => {
    placed &&= typeof at.start === 'number'
    const names = placed ? declaredBy(at) : undefined
    if (names === undefined || names.size === 0) return placed
    let around = scopes.at(-1)
    while (around !== undefined && !isInside(at, around.at)) around = around.around
    scopes.push({ at, names, around })

    return true
  }
  for (const st of list(program.body)) walkFree(st, () => {}, enter)

  return placed ? scopes : undefined
}

const isInside = (node: AnyNode, at: AnyNode): boolean => at !== node && at.start! <= node.start! && at.end! >= node.end!

/** Where a name is declared in the scopes around `node`. */
export function declaredIn(scopes: readonly NameScope[], name: string, node: AnyNode): Declared | undefined {
  return scopeWith(scopes, name, node)?.names.get(name)
}

/** The nearest scope around `node` that declares `name`. */
export function scopeWith(scopes: readonly NameScope[], name: string, node: AnyNode): NameScope | undefined {
  // The last scope that starts before the node: each one around the node is that one, or around it.
  let from = 0
  for (let to = scopes.length; from < to; ) {
    const middle = (from + to) >> 1
    if (scopes[middle]!.at.start! <= node.start!) from = middle + 1
    else to = middle
  }
  for (let scope = scopes[from - 1]; scope !== undefined; scope = scope.around) {
    if (scope.names.has(name) && isInside(node, scope.at)) return scope
  }

  return undefined
}

/** The names the code around `node` declares, inside the module: what a function written at `node` closes over beside it. */
export function declarationsAround(program: AnyNode, node: AnyNode): Map<string, Declared> {
  const out = new Map<string, Declared>()
  const start = node.start ?? -1
  const end = node.end ?? -1
  const enter = (at: AnyNode): boolean => {
    if (at === node || (typeof at.start === 'number' && (at.start > start || (at.end ?? 0) < end))) return false
    for (const [name, declared] of declaredBy(at)) out.set(name, declared)

    return true
  }
  if (start >= 0) for (const st of list(program.body)) walkFree(st, () => {}, enter)

  return out
}
