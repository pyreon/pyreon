// A `Map`, a `Set`, a list or an object that a component declares and one of its functions changes in place:
//
//   const seen = new Map<string, number>()
//   <Button onPress={() => { seen.set('a', 1) }}>
//
// The web runs the component once, so `seen` is one value for as long as the component is on the screen. SwiftUI and
// Compose run the body again for every change. A local of the body is a new value each time, and in Swift a function
// outside of the body does not see it. So the component KEEPS such a value: `@State` in Swift, `remember` in Kotlin.
// It is not a signal: it is read by its name, and nothing on the screen follows it.

import { assignedLets, IN_PLACE_METHODS, inPlaceLocals } from './in-place-methods'
import { unwrapTypeLayers } from './plugin-ast'
import { freshArrayCall, resolveScopes, unwrap } from './value-alias'
import { chainRoot, COLLECTION_METHODS, MUTATING_METHODS } from './write-sites'
import type { DeclIR, ExprIR, StatementIR, TypeIR } from './types'

// oxlint-disable-next-line typescript/no-explicit-any -- ESTree nodes are read structurally, as in the parser.
type AnyNode = any
type ValueDecl = Extract<DeclIR, { kind: 'value' }>
type StateDecl = Extract<DeclIR, { kind: 'signal' }>
type LetStatement = Extract<StatementIR, { kind: 'let' }>

const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'])

/** `decl` with `kept` set, when a function of the component changes it in place. `body`: the statements of the component. */
export function keptValue(decl: ValueDecl, body: readonly AnyNode[], reassigned: () => boolean): ValueDecl | undefined {
  const made = unwrap(decl.expr)
  if (!makesItsOwn(made) || !changedByFunction(decl.name, body, made.kind === 'new-collection')) return undefined

  return { ...decl, kept: reassigned() ? 'reassigned' : 'changed' }
}

/** The declaration as the state it is in Swift, with the type its value has. */
export function keptAsState(decl: DeclIR, typeOf: (name: string) => TypeIR | undefined): DeclIR {
  if (decl.kind !== 'value' || decl.kept === undefined) return decl
  const state: StateDecl = { kind: 'signal', name: decl.name, type: decl.type ?? typeOf(decl.name) ?? { kind: 'unknown' }, initial: decl.expr }

  return state
}

/**
 * The declaration in Kotlin. `value` is the emitted initialiser, `type` the declared type, `element` the type of the
 * elements when the value is a list: a list that is changed in place is a `MutableList`, which `listOf(…)` is not.
 */
export function keptInKotlin(decl: ValueDecl, name: string, value: string, type: string | undefined, element: string | undefined): string {
  const made = unwrap(decl.expr)
  const isEmptyList = made.kind === 'array' && made.elements.length === 0
  const own = element === undefined ? value : isEmptyList ? 'mutableListOf()' : `(${value}).toMutableList()`
  const as = element === undefined ? type : `MutableList<${element}>`
  if (decl.kept === 'reassigned') return `var ${name} by remember { mutableStateOf${as === undefined ? '' : `<${as}>`}(${own}) }`

  return `val ${name}${as === undefined ? '' : `: ${as}`} = remember { ${own} }`
}

/**
 * Tells the in-place lowering (in-place-methods.ts) that a kept value is a place as a local of a function is, so
 * `log.pop()` in a handler changes the list, and Kotlin gives a kept list a `MutableList` with every new value.
 */
export function bindKeptValues(decls: readonly DeclIR[], returnExpr: ExprIR): void {
  const lets = decls.flatMap((d): LetStatement[] =>
    d.kind === 'value' && d.kept !== undefined
      ? [{ kind: 'let', name: d.name, expr: d.expr, mutable: true, methodMutated: true, ...(d.type === undefined ? {} : { declaredType: d.type }) }]
      : [],
  )
  if (lets.length === 0) return
  const bodies = decls.map((d): ExprIR => ({
    kind: 'arrow',
    params: d.kind === 'function' ? d.params.map((p) => p.name) : [],
    stmts: 'body' in d && Array.isArray(d.body) ? (d.body as StatementIR[]) : [],
    body: { kind: 'array', elements: Object.entries(d).flatMap(([key, part]) => (key === 'body' ? [] : [part as ExprIR])) },
  }))
  const parts: ExprIR = { kind: 'array', elements: [...bodies, returnExpr] }
  const scope = resolveScopes([...lets, { kind: 'expr', expr: parts }])
  const placeOf = (target: ExprIR): LetStatement[] => lets.filter((l) => scope.decls.get(l) === scope.ids.get(chainRoot(target)))
  const visit = (n: unknown): void => {
    if (n === null || typeof n !== 'object') return
    if (!Array.isArray(n)) {
      const node = n as ExprIR | StatementIR
      const isInPlace = node.kind === 'call' && node.callee.kind === 'member' && IN_PLACE_METHODS.has(node.callee.property)
      const place = isInPlace ? placeOf((node.callee as { object: ExprIR }).object) : node.kind === 'assign' && node.target.kind === 'identifier' ? placeOf(node.target) : []
      if (place.length > 0 && node.kind === 'assign') assignedLets.set(node, place)
      else if (place.length > 0) inPlaceLocals.set(node as ExprIR, place)
    }
    for (const child of Object.values(n)) visit(child)
  }
  visit(parts)
}

/** The type of a `let` that starts empty (`let last: User | null = null`, `let log: string[] = []`) is only in its annotation. */
export const startType = (decl: ValueDecl, inferred: TypeIR): TypeIR => {
  const isOpen = inferred.kind === 'unknown' || (inferred.kind === 'array' && inferred.element.kind === 'unknown')

  return isOpen ? (decl.type ?? inferred) : inferred
}

/** Is this a new value that nothing else holds? Another name (`const m = props.map`) is a value of somebody else. */
function makesItsOwn(made: ExprIR): boolean {
  if (made.kind === 'ternary') return makesItsOwn(unwrap(made.then)) && makesItsOwn(unwrap(made.otherwise))

  return made.kind === 'new-collection' || made.kind === 'array' || made.kind === 'object' || freshArrayCall(made)
}

/** Does a function in `body` change what `name` holds? A parameter or a local of the same name is something else. */
function changedByFunction(name: string, body: readonly AnyNode[], isCollection: boolean): boolean {
  const changes = (node: AnyNode): boolean => {
    if (node.type === 'AssignmentExpression') return isPartOf(node.left, name)
    if (node.type === 'UpdateExpression') return isPartOf(node.argument, name)
    const callee = node.type === 'CallExpression' ? unwrapTypeLayers(node.callee) : undefined
    if (callee?.type !== 'MemberExpression' || callee.computed) return false
    const method = callee.property.name as string
    // `box.set(1)` is a function of the object itself. `box.seen.set('a', 1)` changes a part of it.
    const writes = MUTATING_METHODS.has(method) || (COLLECTION_METHODS.has(method) && (isCollection || unwrapTypeLayers(callee.object)?.type === 'MemberExpression'))

    return writes && rootOf(callee.object) === name
  }
  const walk = (node: AnyNode, inFunction: boolean): boolean => {
    if (Array.isArray(node)) return node.some((child) => walk(child, inFunction))
    if (node === null || typeof node !== 'object') return false
    const isFunction = FUNCTIONS.has(node.type as string)
    if ((isFunction || (inFunction && node.type === 'BlockStatement')) && declares(node, name)) return false
    if (inFunction && changes(node)) return true

    return Object.keys(node).some((key) => key !== 'type' && walk(node[key], inFunction || isFunction))
  }

  return walk(body, false)
}

/** Does this function or block declare a `name` of its own? */
function declares(node: AnyNode, name: string): boolean {
  const statements: AnyNode[] = Array.isArray(node.body) ? node.body : []
  const locals = statements.flatMap((s) => (s.type === 'VariableDeclaration' ? (s.declarations as AnyNode[]).map((d) => d.id) : s.type === 'FunctionDeclaration' ? [s.id] : []))

  return [...((node.params as AnyNode[] | undefined) ?? []), ...locals].some((pattern) => namesOf(pattern).includes(name))
}

/** The names that a parameter or a declaration gives: `a`, `{ a, b: c }`, `[a, ...rest]`, `a = 1`. */
function namesOf(pattern: AnyNode): string[] {
  if (pattern?.type === 'Identifier') return [pattern.name]
  if (pattern?.type === 'ObjectPattern') return (pattern.properties as AnyNode[]).flatMap((property) => namesOf(property.type === 'RestElement' ? property : property.value))
  if (pattern?.type === 'ArrayPattern') return (pattern.elements as AnyNode[]).flatMap(namesOf)

  return pattern == null ? [] : namesOf(pattern.type === 'AssignmentPattern' ? pattern.left : pattern.argument)
}

/** `box.n` and `log[0]`, not `box` itself: that gives the name a new value. */
const isPartOf = (target: AnyNode, name: string): boolean => unwrapTypeLayers(target)?.type === 'MemberExpression' && rootOf(target) === name

function rootOf(node: AnyNode): string | undefined {
  const at = unwrapTypeLayers(node)
  if (at?.type === 'MemberExpression') return rootOf(at.object)

  return at?.type === 'Identifier' ? at.name : undefined
}
