// A value that a component declares and one of its functions changes:
//
//   const seen = new Map<string, number>()      let runs = 0
//   <Button onPress={() => { seen.set('a', 1); runs++ }}>
//
// The web runs the component once, so each is one variable for as long as the component is on the screen, and nothing
// on the screen follows it. SwiftUI and Compose run the body again for every change. A local of the body is a new value
// each time, and in Swift a function outside of the body does not see it. So the component KEEPS such a value in a box
// of the runtime that nothing watches: `@PyreonKept` in Swift, `remember` in Kotlin, with a `PyreonKept` when the name
// gets a new value. `@State` and `mutableStateOf` are for what the screen follows. A computed value with a cache also
// changes its variable while the view is drawn, and for `@State` Apple leaves that undefined.
//
// On iOS a list, a `Map`, a `Set` and an object are copied when a second name takes them. `const other = seen` is
// written as `seen` itself. What cannot be written so is named (`sharedKeptValues`).

import { forEachExpr, mentions } from './expr-walk'
import { assignedLets, IN_PLACE_METHODS, inPlaceLocals } from './in-place-methods'
import { annotatedBindingType, typeIsOptional } from './infer-type'
import { unwrapTypeLayers } from './plugin-ast'
import { aliasedValueLocalWarning, aliasedValueLocalWarnings, collectionWriteError, freshArrayCall, FRESH_ARRAY_METHODS, resolveScopes, unwrap } from './value-alias'
import { chainRoot, COLLECTION_METHODS, MUTATING_METHODS } from './write-sites'
import type { EnumTyping } from './infer-type'
import type { SharedWrite } from './value-alias'
import type { ComponentIR, DeclIR, ExprIR, KeptProblem, StatementIR, TypeIR } from './types'

// oxlint-disable-next-line typescript/no-explicit-any -- ESTree nodes are read structurally, as in the parser.
type AnyNode = any
type ValueDecl = Extract<DeclIR, { kind: 'value' }>
type StateDecl = Extract<DeclIR, { kind: 'signal' }>
type LetStatement = Extract<StatementIR, { kind: 'let' }>

const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'])

/** What a component keeps, read off its statements before they are parsed: a function above a declaration uses it too. */
export interface KeptNames {
  /** The names of the values that a function changes in place. */
  readonly changed: ReadonlySet<string>
  /** `const other = seen`: a second name for such a value, and the first one. */
  readonly sameAs: ReadonlyMap<string, string>
  /** `changed`, and the names that may hold one of them (`const other = on ? seen : empty`): `bindKeptValues` judges their writes. */
  readonly judged: ReadonlySet<string>
}

/** `body`: the statements of a component. `isGivenAgain`: whether anything gives the name a new value. */
export function findKeptNames(body: readonly AnyNode[], isGivenAgain: (name: string) => boolean): KeptNames {
  const made = new Map<string, AnyNode>()
  const second = new Map<string, string>()
  /** Names that may hold the value too, and are no plain second name: `const other = on ? seen : empty`. */
  const maybe = new Map<string, readonly string[]>()
  for (const { id, init } of body.flatMap((s): AnyNode[] => (s.type === 'VariableDeclaration' ? s.declarations : []))) {
    if (id?.type !== 'Identifier' || init == null) continue
    const name = id.name as string
    const value = unwrapTypeLayers(init) as AnyNode
    const first = value.type === 'Identifier' ? (second.get(value.name) ?? (value.name as string)) : undefined
    if (isMade(value)) made.set(name, value)
    else if (first !== undefined && made.has(first) && !isGivenAgain(name) && !isGivenAgain(first)) second.set(name, first)
    else maybe.set(name, passedOn(value).map((n) => second.get(n) ?? n))
  }
  const isChanged = (name: string): boolean => {
    const names = [name, ...[...second].flatMap(([n, first]) => (first === name ? [n] : [])), ...[...maybe].flatMap(([n, of]) => (of.includes(name) ? [n] : []))]

    return names.some((n) => changedByFunction(n, body, made.get(name)?.type === 'NewExpression'))
  }
  const changed = new Set([...made.keys()].filter(isChanged))

  const mayHold = [...maybe].flatMap(([n, of]) => (of.some((first) => changed.has(first)) ? [n] : []))

  return { changed, sameAs: new Map([...second].filter(([, first]) => changed.has(first))), judged: new Set([...changed, ...mayHold]) }
}

/** `decl` with `kept` set, when a function of the component changes it in place. */
export function keptValue(decl: ValueDecl, names: KeptNames, isReassigned: () => boolean): ValueDecl | undefined {
  const made = unwrap(decl.expr)
  if (!names.changed.has(decl.name) || !makesItsOwn(made)) return undefined
  if (made.kind === 'array' && made.elements.length === 0 && made.elementType === undefined && decl.type === undefined) {
    throw new Error(`[Pyreon] The list \`${decl.name}\` starts as \`[]\` and has no type, which iOS and Android need. Write it: \`const ${decl.name}: string[] = []\`.`)
  }

  return { ...decl, kept: isReassigned() ? 'reassigned' : 'changed' }
}

/** The declaration as the state it is in Swift, with the type its value has. */
export function keptAsState(decl: DeclIR, typeOf: (name: string) => TypeIR | undefined): DeclIR {
  if (decl.kind !== 'value' || decl.kept === undefined) return decl
  const state: StateDecl = { kind: 'signal', name: decl.name, type: decl.type ?? typeOf(decl.name) ?? { kind: 'unknown' }, initial: decl.expr, kept: true }

  return state
}

/** What the declarations of a Swift view leave to its `init` and its `body`: a stored property cannot read another one at its start. */
interface StartValues {
  /** Given in the generated `init`: the name, and the emitted value, which reads a prop or another kept value. */
  readonly inits: Map<string, string>
  /** Kept values that the start of another one reads (`const log = [seen.size]`): the name, and what it is made from. */
  readonly reads: Map<string, ExprIR>
  /** Kept values whose start needs a function or a state of the view: they get it at the top of `body` (`PyreonKept.start`). */
  readonly later: Map<string, string>
}

/** Does a function in the start value read one of `names` (`const jobs = [() => log.length]`)? It reads what is there when it runs. */
export function isReadLater(start: ExprIR, names: ReadonlySet<string>): boolean {
  let isRead = false
  forEachExpr(start, (e) => {
    if (e.kind === 'arrow') isRead ||= [...names].some((name) => mentions(e, name))
  })

  return isRead
}

export const startValues = (): StartValues => ({ inits: new Map(), reads: new Map(), later: new Map() })

/**
 * The declaration in Kotlin. `value` is the emitted initialiser, `type` the declared type, `element` the type of the
 * elements when the value is a list and it is known. A list that is changed in place is a `MutableList`, which
 * `listOf(…)` is not.
 */
export function keptInKotlin(decl: ValueDecl, name: string, value: string, type: string | undefined, element: string | undefined): string {
  const made = unwrap(decl.expr)
  const isList = element !== undefined || made.kind === 'array' || freshArrayCall(made)
  const isEmptyList = made.kind === 'array' && made.elements.length === 0
  const list = isEmptyList && element !== undefined ? 'mutableListOf()' : `(${value}).toMutableList()`
  const own = isList ? list : value
  const declared = isList ? undefined : type
  const as = element === undefined ? declared : `MutableList<${element}>`
  if (decl.kept === 'reassigned') return `var ${name} by remember { PyreonKept${as === undefined ? '' : `<${as}>`}(${own}) }`

  return `val ${name}${as === undefined ? '' : `: ${as}`} = remember { ${own} }`
}

/** The component as one body: its values are `let`s of it, and each function, state and effect is a statement. */
function asOneBody(decls: readonly DeclIR[], returnExpr: ExprIR): Map<StatementIR, DeclIR | undefined> {
  const body = new Map<StatementIR, DeclIR | undefined>()
  for (const d of decls) {
    if (d.kind === 'value' || (d.kind === 'signal' && d.kept === true)) {
      const expr = d.kind === 'value' ? d.expr : d.initial
      body.set({ kind: 'let', name: d.name, expr, mutable: true, methodMutated: true, ...(d.type === undefined ? {} : { declaredType: d.type }) }, d)
      continue
    }
    const parts: ExprIR = { kind: 'array', elements: Object.entries(d).flatMap(([key, part]) => (key === 'body' ? [] : [part as ExprIR])) }
    // A state takes its start value as the component starts. Everything else runs later.
    const stmts = 'body' in d && Array.isArray(d.body) ? (d.body as StatementIR[]) : []
    body.set({ kind: 'expr', expr: d.kind === 'signal' ? parts : { kind: 'arrow', params: d.kind === 'function' ? d.params.map((p) => p.name) : [], stmts, body: parts } }, d)
  }

  return body.set({ kind: 'expr', expr: returnExpr }, undefined)
}

/**
 * Tells the in-place lowering (in-place-methods.ts) that a kept value is a place as a local of a function is, so
 * `log.pop()` in a handler changes the list, and Kotlin gives a kept list a `MutableList` with every new value.
 * Gives what cannot be written: a changed value that something else of the component holds too.
 */
export function bindKeptValues(decls: readonly DeclIR[], returnExpr: ExprIR): KeptProblem[] {
  const isKept = (d: DeclIR | undefined): boolean => d?.kind === 'value' && d.kept !== undefined
  if (!decls.some(isKept)) return []
  const body = asOneBody(decls, returnExpr)
  const statements = [...body.keys()]
  const lets = statements.filter((s): s is LetStatement => s.kind === 'let' && isKept(body.get(s)))
  const scope = resolveScopes(statements)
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
  visit(statements)
  const problems = new Map<string, KeptProblem>()
  const none: ReadonlySet<string> = new Set()
  const onShared = (write: SharedWrite): void => {
    // `const other = on ? seen : empty` is no kept value itself, and a write through it may change one.
    const isOfKept = lets.includes(write.root) || (body.has(write.root) && lets.some((l) => l.name === write.by))
    if (!isOfKept || problems.has(write.root.name)) return
    problems.set(write.root.name, sharedProblem(write, typeof write.by === 'object' ? (body.get(write.by) ?? returnExpr) : write.by))
  }
  aliasedValueLocalWarnings(statements, { params: none, handles: none, collections: none, arrays: none, onShared })

  return [...problems.values()]
}

/** `by`: the declaration or the view that has the value too, or the name it came from. */
function sharedProblem({ root: { name }, display, collection }: SharedWrite, by: DeclIR | ExprIR | string | undefined): KeptProblem {
  const holder = typeof by === 'string' ? by : by?.kind === 'value' || by?.kind === 'signal' ? by.name : undefined
  if (holder === undefined && collection === undefined) return { message: aliasedValueLocalWarning(display), stops: false }
  if (by === undefined && collection !== undefined) return { message: collectionWriteError(display, collection), stops: true }
  const shared = holder === undefined ? `the component also hands \`${name}\` on (passes, stores or returns it)` : `\`${holder}\` holds the same value`
  const fix =
    holder === undefined
      ? `Read what is needed (\`${name}.size\`, \`${name}.get(…)\`) and hand that on.`
      : `Use one of the two names in both places, or give the other one a copy of its own.`

  return {
    stops: true,
    message:
      `A function of the component changes \`${display}\`, and ${shared}. On the web there is one value and every holder sees the ` +
      `change. On iOS a list, an object, a \`Map\` and a \`Set\` are copied when a second place takes them, so one of the two ` +
      `would keep the old contents. ${fix}`,
  }
}

/** Gives `warn` each problem of the component's kept values, and stops the build for iOS at one that would lose a change. */
export function reportKeptProblems(c: ComponentIR, target: 'swift' | 'kotlin', warn: (message: string) => void): void {
  for (const { message, stops } of c.keptProblems ?? []) {
    if (stops && target === 'swift') throw new Error(`[Pyreon] Component \`${c.name}\`: ${message}`)
    warn(`Component \`${c.name}\`: ${message}`)
  }
}

/**
 * A function that a kept value holds and that reads a prop: `const jobs = [() => save(props.id)]`. The web reads the
 * newest prop when the function runs. Natively the function has the one of the time it was made.
 */
export function heldFunctionWarnings(decls: readonly DeclIR[], returnExpr: ExprIR, propsName: string | undefined): string[] {
  if (propsName === undefined) return []
  const kept = new Set(decls.flatMap((d) => ((d.kind === 'value' || d.kind === 'signal') && d.kept !== undefined && d.kept !== 'shown' ? [d.name] : [])))
  const functions = new Map(decls.flatMap((d) => (d.kind === 'function' || d.kind === 'computed' ? [[d.name, d] as const] : [])))
  const found = new Map<string, string>()
  /** `seen`: the functions of the component that are looked into already. */
  const propIn = (n: unknown, inFunction: boolean, seen: ReadonlySet<string>): string | undefined => {
    if (n === null || typeof n !== 'object') return undefined
    const node = n as ExprIR
    if (inFunction && node.kind === 'member' && node.object.kind === 'identifier' && node.object.name === propsName) return node.property
    // `jobs.push(save)` and `jobs.push(() => save())` hold `save`. `jobs.push(save())` calls it now and holds what it gives.
    if (node.kind === 'identifier' && functions.has(node.name) && !seen.has(node.name)) return propIn(functions.get(node.name), true, new Set([...seen, node.name]))
    const isCalledNow = node.kind === 'call' && node.callee.kind === 'identifier' && !inFunction
    for (const child of isCalledNow ? node.args : Object.values(n)) {
      const prop = propIn(child, inFunction || node.kind === 'arrow', seen)
      if (prop !== undefined) return prop
    }

    return undefined
  }
  const look = (name: string, value: unknown): void => {
    const prop = kept.has(name) ? propIn(value, false, new Set()) : undefined
    if (prop !== undefined && !found.has(name)) {
      found.set(
        name,
        `\`${name}\` holds a function that reads \`${propsName}.${prop}\`. On the web the function reads the newest value each time it runs. On iOS and ` +
          `Android it keeps the value from the time it was made. Give the value to the function as an argument where it is called.`,
      )
    }
  }
  const visit = (n: unknown): void => {
    if (n === null || typeof n !== 'object') return
    const node = n as ExprIR | StatementIR
    const isStored = node.kind === 'call' && node.callee.kind === 'member' && STORING_METHODS.has(node.callee.property)
    const target = node.kind === 'assign' ? node.target : isStored ? (node.callee as { object: ExprIR }).object : undefined
    const root = target === undefined ? undefined : chainRoot(target)
    if (root?.kind === 'identifier') look(root.name, node.kind === 'assign' ? node.value : (node as { args: unknown }).args)
    for (const child of Object.values(n)) visit(child)
  }
  for (const d of decls) if (d.kind === 'value' || d.kind === 'signal') look(d.name, d.kind === 'value' ? d.expr : d.initial)
  visit([decls, returnExpr])

  return [...found.values()]
}

/** Methods that put what they are given into the value. */
const STORING_METHODS = new Set(['push', 'unshift', 'splice', 'fill', 'set', 'add'])

/**
 * A value that the callback of a row makes and a function in the row changes (`{(row) => { const seen = new Set(); … }}`).
 * The web calls the callback once for a row. Natively it runs again at every update, and the value is a new one.
 */
export function rowValueWarnings(body: readonly AnyNode[], isGivenAgain: (name: string) => boolean): string[] {
  const found: string[] = []
  const inRow = (fn: AnyNode): void => {
    const statements = (fn.body?.type === 'BlockStatement' ? fn.body.body : []) as AnyNode[]
    for (const name of findKeptNames(statements, isGivenAgain).changed) {
      found.push(
        `\`${name}\` is made in a callback that shows a row, and a function of the row changes it. On the web it lives as long as the ` +
          `row. On iOS and Android the callback runs again at every update and makes a new one. Make the row a component of ` +
          `its own and declare \`${name}\` there.`,
      )
    }
  }
  const visit = (node: AnyNode): void => {
    if (Array.isArray(node)) return node.forEach(visit)
    if (node === null || typeof node !== 'object') return
    const shown = node.type === 'JSXExpressionContainer' ? unwrapTypeLayers(node.expression) : undefined
    for (const fn of [shown, ...((shown?.type === 'CallExpression' ? shown.arguments : []) as AnyNode[])]) if (FUNCTIONS.has(fn?.type as string)) inRow(fn)
    // An attribute's function runs when something happens, not to show a row.
    if (node.type !== 'JSXAttribute') for (const key of Object.keys(node)) if (key !== 'type') visit(node[key])
  }
  visit(body)

  return found
}

/**
 * The variables that a field shows and gives back (`<Field value={text} …>`): the screen follows them. Every one that
 * stands in the attribute counts, and one that is read through a `const` or a function of the component
 * (`value={shown()}`) unless that code writes it too: `runs++` would change state while the screen is drawn.
 */
export function shownInFields(body: readonly AnyNode[]): ReadonlySet<string> {
  const shown = new Set<string>()
  const read = new Set<string>()
  const written = new Set<string>()
  /** `isDrawn`: the code runs while the screen is drawn. A function in it may run later, or be handed to somebody else. */
  const look = (node: AnyNode, isDrawn: boolean, names: Set<string>): void => {
    if (Array.isArray(node)) return node.forEach((child) => look(child, isDrawn, names))
    if (node === null || typeof node !== 'object') return
    if (node.type === 'Identifier') {
      names.add(node.name)
      if (!read.has(node.name)) {
        read.add(node.name)
        for (const value of valuesOf(node.name, body)) look(codeOf(value), true, read)
      }

      return
    }
    const target = node.type === 'AssignmentExpression' ? node.left : node.type === 'UpdateExpression' ? node.argument : undefined
    if (target?.type === 'Identifier' && isDrawn) written.add(target.name)
    const isSkipped = (key: string): boolean => key === 'type' || (node[key] === target && target?.type === 'Identifier') || ((key === 'property' || key === 'key') && node.computed !== true)
    for (const key of Object.keys(node)) if (!isSkipped(key)) look(node[key], isDrawn && !FUNCTIONS.has(node.type as string), names)
  }
  const find = (node: AnyNode): void => {
    if (node === null || typeof node !== 'object') return
    if (node.type === 'JSXAttribute' && FIELD_ATTRIBUTES.has(node.name?.name as string)) look(codeOf(node.value?.expression), true, shown)
    for (const child of Object.values(node)) find(child)
  }
  find(body)

  return new Set([...shown, ...[...read].filter((name) => !written.has(name))])
}

/** What runs when somebody asks for the value: the body of a function or of a computed value, or the expression itself. */
function codeOf(value: AnyNode): AnyNode {
  const at = unwrapTypeLayers(value)
  if (FUNCTIONS.has(at?.type as string)) return at.body
  const isComputed = at?.type === 'CallExpression' && at.callee.type === 'Identifier' && at.callee.name === 'computed'

  return isComputed ? codeOf(at.arguments[0]) : at
}

/** What the statements of the component give the name `name`. */
function valuesOf(name: string, body: readonly AnyNode[]): AnyNode[] {
  return body.flatMap((s): AnyNode[] => {
    if (s.type === 'FunctionDeclaration') return s.id.name === name ? [s] : []

    return s.type === 'VariableDeclaration' ? (s.declarations as AnyNode[]).flatMap((d) => (namesOf(d.id).includes(name) ? [d.init] : [])) : []
  })
}

const FIELD_ATTRIBUTES = new Set(['value', 'checked', 'open'])

/**
 * The type of a `let` that starts empty (`let last: User | null = null`, `let log: string[] = []`), or that may be empty
 * later (`let name: string | null = 'a'`), is only in its annotation.
 */
export const startType = ({ type }: ValueDecl, inferred: TypeIR): TypeIR => {
  if (type === undefined) return inferred
  if (inferred.kind === 'unknown' || (inferred.kind === 'array' && inferred.element.kind === 'unknown')) return type
  if (!typeIsOptional(type) || typeIsOptional(inferred)) return inferred

  // `1.5` tells which number it is. `number` does not.
  return inferred.kind === 'number' ? { kind: 'union', branches: [inferred, { kind: 'null' }] } : type
}

/**
 * `let mode: Mode | null = 'a'`: a variable of a union of texts holds the text, as every binding does
 * (`annotatedBindingType`). Its type says so here, where the unions of the file are known: `mode = 'b'` is a text too.
 */
export function bindTextVariables(components: readonly ComponentIR[], enums: EnumTyping): void {
  for (const d of components.flatMap((c) => c.decls)) {
    if (d.kind === 'signal' && d.kept !== undefined) d.type = annotatedBindingType(d.type, enums)
  }
}

/** Is this a new value that nothing else holds? Another name (`const m = props.map`) is a value of somebody else. */
function makesItsOwn(made: ExprIR): boolean {
  if (made.kind === 'ternary') return makesItsOwn(unwrap(made.then)) && makesItsOwn(unwrap(made.otherwise))

  return made.kind === 'new-collection' || made.kind === 'array' || made.kind === 'object' || freshArrayCall(made)
}

/** The same question before the parse. */
function isMade(node: AnyNode): boolean {
  if (node.type === 'ConditionalExpression') return isMade(unwrapTypeLayers(node.consequent)) && isMade(unwrapTypeLayers(node.alternate))
  if (node.type === 'NewExpression') return node.callee.name === 'Map' || node.callee.name === 'Set'
  if (node.type !== 'CallExpression') return node.type === 'ArrayExpression' || node.type === 'ObjectExpression'
  const callee = unwrapTypeLayers(node.callee)
  if (callee?.type !== 'MemberExpression' || callee.computed) return false
  const method = callee.property.name as string
  const owner = unwrapTypeLayers(callee.object) as AnyNode
  if (method === 'fill' || method === 'sort' || method === 'reverse' || method === 'copyWithin') return isMade(owner) || (owner.type === 'NewExpression' && owner.callee.name === 'Array')

  return FRESH_ARRAY_METHODS.has(method) || method === 'split' || (method === 'from' && owner.name === 'Array')
}

/** The names that `node` may give its value to: `on ? seen : empty`, `seen ?? empty`. */
function passedOn(node: AnyNode): string[] {
  const at = unwrapTypeLayers(node)
  if (at?.type === 'ConditionalExpression') return [...passedOn(at.consequent), ...passedOn(at.alternate)]
  if (at?.type === 'LogicalExpression') return [...passedOn(at.left), ...passedOn(at.right)]

  return at?.type === 'Identifier' ? [at.name] : []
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
