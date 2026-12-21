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
  switch (p.type) {
    case 'Identifier':
      out.add(p.name as string)
      return
    case 'ObjectPattern':
      for (const prop of (p.properties as AnyNode[]) ?? []) bindPattern(prop.type === 'RestElement' ? (prop.argument as AnyNode) : (prop.value as AnyNode), out)
      return
    case 'ArrayPattern':
      for (const el of (p.elements as (AnyNode | null)[]) ?? []) bindPattern(el, out)
      return
    case 'AssignmentPattern':
      bindPattern(p.left as AnyNode, out)
      return
    case 'RestElement':
      bindPattern(p.argument as AnyNode, out)
      return
    case 'TSParameterProperty':
      bindPattern(p.parameter as AnyNode, out)
      return
    default:
      return
  }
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

/** Every reference of `name` in `program`, with where it is bound. */
export function referencesOf(program: AnyNode, name: string): Reference[] {
  const out: Reference[] = []
  const child = (parent: Scope): Scope => ({ names: new Set(), depth: parent.depth === 0 ? 1 : parent.depth + 1, parent })
  const visitFunction = (fn: AnyNode, scope: Scope): void => {
    const own = child(scope)
    if (fn.type === 'FunctionExpression' && fn.id != null) own.names.add((fn.id as AnyNode).name as string)
    for (const param of (fn.params as AnyNode[]) ?? []) bindPattern(param, own.names)
    const body = fn.body as AnyNode | undefined
    if (body?.type === 'BlockStatement') hoist((body.body as AnyNode[]) ?? [], own.names)
    for (const param of (fn.params as AnyNode[]) ?? []) visitPattern(param, own)
    if (body?.type === 'BlockStatement') for (const st of (body.body as AnyNode[]) ?? []) visit(st, own)
    else if (body !== undefined) visit(body, own)
  }
  // A pattern's defaults and computed keys are references; its names are not.
  const visitPattern = (p: AnyNode | null | undefined, scope: Scope): void => {
    if (p == null) return
    if (p.type === 'AssignmentPattern') {
      visitPattern(p.left as AnyNode, scope)
      visit(p.right as AnyNode, scope)
    } else if (p.type === 'ObjectPattern') {
      for (const prop of (p.properties as AnyNode[]) ?? []) {
        if (prop.type === 'RestElement') visitPattern(prop.argument as AnyNode, scope)
        else {
          if (prop.computed === true) visit(prop.key as AnyNode, scope)
          visitPattern(prop.value as AnyNode, scope)
        }
      }
    } else if (p.type === 'ArrayPattern') for (const el of (p.elements as (AnyNode | null)[]) ?? []) visitPattern(el, scope)
    else if (p.type === 'RestElement') visitPattern(p.argument as AnyNode, scope)
    else if (p.type === 'TSParameterProperty') visitPattern(p.parameter as AnyNode, scope)
  }
  const visitChildren = (node: AnyNode, scope: Scope): void => {
    for (const key of Object.keys(node)) {
      if (SKIPPED_KEYS.has(key)) continue
      const value = node[key]
      if (Array.isArray(value)) for (const v of value) visitAny(v, scope)
      else visitAny(value, scope)
    }
  }
  const visitAny = (value: unknown, scope: Scope): void => {
    if (value !== null && typeof value === 'object' && typeof (value as AnyNode).type === 'string') visit(value as AnyNode, scope)
  }
  function visit(node: AnyNode | null | undefined, scope: Scope): void {
    if (node == null) return
    const t = node.type
    if (FUNCTION_TYPES.has(t)) return visitFunction(node, scope)
    if (t.startsWith('TS')) {
      if (TS_VALUE_WRAPPERS.has(t)) visit(node.expression as AnyNode, scope)
      return
    }
    switch (t) {
      case 'Identifier':
        if (node.name === name && typeof node.start === 'number') out.push({ start: node.start, level: levelOf(name, scope) })
        return
      case 'BlockStatement':
      case 'StaticBlock': {
        const own = child(scope)
        hoist((node.body as AnyNode[]) ?? [], own.names)
        for (const st of (node.body as AnyNode[]) ?? []) visit(st, own)
        return
      }
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement': {
        const own = child(scope)
        const head = (t === 'ForStatement' ? node.init : node.left) as AnyNode | null
        if (head?.type === 'VariableDeclaration') for (const d of (head.declarations as AnyNode[]) ?? []) bindPattern(d.id as AnyNode, own.names)
        visitChildren(node, own)
        return
      }
      case 'CatchClause': {
        const own = child(scope)
        bindPattern(node.param as AnyNode, own.names)
        visit(node.body as AnyNode, own)
        return
      }
      case 'VariableDeclarator':
        visitPattern(node.id as AnyNode, scope)
        visit(node.init as AnyNode, scope)
        return
      case 'MemberExpression':
        visit(node.object as AnyNode, scope)
        if (node.computed === true) visit(node.property as AnyNode, scope)
        return
      case 'Property':
      case 'MethodDefinition':
      case 'PropertyDefinition':
        if (node.computed === true) visit(node.key as AnyNode, scope)
        visit(node.value as AnyNode, scope)
        return
      case 'ClassDeclaration':
      case 'ClassExpression':
        visit(node.superClass as AnyNode, scope)
        visit(node.body as AnyNode, scope)
        return
      case 'LabeledStatement':
        visit(node.body as AnyNode, scope)
        return
      case 'BreakStatement':
      case 'ContinueStatement':
      case 'ImportDeclaration':
      case 'ExportAllDeclaration':
        return
      case 'ExportNamedDeclaration':
        visit(node.declaration as AnyNode, scope)
        return
      default:
        visitChildren(node, scope)
    }
  }
  const root: Scope = { names: new Set(), depth: 0, parent: undefined }
  hoist((program.body as AnyNode[]) ?? [], root.names)
  for (const st of (program.body as AnyNode[]) ?? []) visit(st, root)

  return out
}
