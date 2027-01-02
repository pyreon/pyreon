// Statements that Swift and Kotlin spell another way, written as statements that both have. Source tree in, source tree out,
// before the parser reads it: `for (;;)` becomes `while`, `for (const k in r)` a walk over `Object.keys(r)`, a function
// declared in a block a `const` in front of its first use.
//
// The rule: the value of the web, or the build stops and says what to write instead. Nothing is left out.

import { isFixedLimit, type NamePlace } from './loop-limit'
import { startOf } from './loop-start'
import { madeName } from './parsed-binding'
import {
  childrenOf,
  functionAround,
  FUNCTIONS,
  identifiersRead,
  isPropertyName,
  namesIn,
  NOT_A_CHILD,
  someNode,
  unwrapped,
  writesTo,
  type AnyNode,
} from './statement-tree'
import { changeInTurn, nameOfWalked, walkedBy } from './walk-changes'

export interface StatementPlace extends NamePlace {
  /** The block that holds the statement: a name of it is not free for a variable of a loop. */
  readonly block: readonly AnyNode[]
  /** A name that nothing in the file has. */
  fresh(): string
}

/** What a statement becomes. `stop`: neither platform can say it, and this is why. */
export type StatementForm = { readonly statements: readonly AnyNode[] } | { readonly stop: string; readonly at: AnyNode }

/** `CountLoop` is made here (`statementForm`): a `for` that is a range. */
const LOOPS = new Set(['CountLoop', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement'])

// ---- reading the tree -------------------------------------------------------------------------------------------------

/** A copy of `root` in which `replaced` says what stands for a use of a variable, or undefined to leave it. */
function substituteIdentifiers(root: AnyNode, replaced: (name: AnyNode) => AnyNode | undefined): AnyNode {
  const visit = (node: AnyNode, key?: string, parent?: AnyNode): AnyNode => {
    if (node === null || typeof node !== 'object') return node
    if (Array.isArray(node)) return node.map((child) => visit(child, key, parent))
    if (node.type === 'Identifier') return isPropertyName(parent, key) ? node : (replaced(node) ?? node)
    const copy: Record<string, unknown> = { ...node }
    // `{ i }` keeps its field and gets another value.
    if (node.shorthand === true) copy.shorthand = false
    for (const childKey of Object.keys(node)) if (!NOT_A_CHILD.has(childKey)) copy[childKey] = visit(node[childKey], childKey, node)

    return copy
  }

  return visit(root)
}

/** `root` with every variable `from` called `to`. */
const renamed = (root: AnyNode, from: string, to: string): AnyNode => substituteIdentifiers(root, (name) => (name.name === from ? { ...name, name: to } : undefined))

/** Whether control can reach the end of a statement list: no statement of it always returns, throws, breaks or continues. */
export function runsPastEnd(statements: readonly AnyNode[]): boolean {
  const ends = (s: AnyNode | null | undefined): boolean => {
    if (!s) return false
    if (s.type === 'ReturnStatement' || s.type === 'ThrowStatement' || s.type === 'BreakStatement' || s.type === 'ContinueStatement') return true
    if (s.type === 'BlockStatement') return !runsPastEnd(s.body as AnyNode[])
    if (s.type === 'IfStatement') return ends(s.consequent) && ends(s.alternate)
    if (s.type === 'TryStatement') return ends(s.finalizer) || (ends(s.block) && (!s.handler || ends(s.handler.body)))

    return false
  }

  return !statements.some(ends)
}

/** The place in `declaration` (`let i = 0, n = 1`) that declares `name`. */
const declaredName = (declaration: AnyNode, name: string): AnyNode =>
  (declaration.declarations as AnyNode[]).find((d) => d.id.name === name)?.id ?? nameNode(declaration, name)

/** The names that `statement` declares in the block it stands in. */
function declaredBy(statement: AnyNode): string[] {
  if (statement.type === 'VariableDeclaration') return (statement.declarations as AnyNode[]).flatMap((d) => namesIn(d.id))

  return statement.type === 'FunctionDeclaration' || statement.type === 'ClassDeclaration' ? namesIn(statement.id) : []
}

/** Every name declared anywhere in `root`: variables, functions, parameters. */
function declaredWithin(root: AnyNode): Set<string> {
  const names = new Set<string>()
  someNode(root, (node) => {
    for (const name of declaredBy(node)) names.add(name)
    if (FUNCTIONS.has(node.type as string)) for (const param of node.params as AnyNode[]) for (const name of namesIn(param)) names.add(name)
    if (node.type === 'CatchClause') for (const name of namesIn(node.param)) names.add(name)

    return false
  })

  return names
}

/** The names that the blocks and loops in `root` declare. A function in it has a scope that the loop does not write into. */
function declaredInBlocks(root: AnyNode): Set<string> {
  const names = new Set<string>()
  someNode(root, (node) => {
    for (const name of declaredBy(node)) names.add(name)

    return false
  }, (node) => !FUNCTIONS.has(node.type as string))

  return names
}

const statementsOf = (body: AnyNode): AnyNode[] => (body.type === 'BlockStatement' ? (body.body as AnyNode[]) : body.type === 'EmptyStatement' ? [] : [body])

// ---- writing the tree -------------------------------------------------------------------------------------------------

/** A node in the place of `at`, so that a message about it names the author's line. */
const node = (at: AnyNode, type: string, fields: Record<string, unknown>): AnyNode => ({ type, start: at.start, end: at.end, ...fields })
/** A name of the compiler's own. One of the app stays the node it is: what it stands for is kept there. */
const nameNode = (at: AnyNode, name: string): AnyNode => ({ ...madeName(name), start: at.start, end: at.end })
const block = (at: AnyNode, body: readonly AnyNode[]): AnyNode => node(at, 'BlockStatement', { body })
const statement = (at: AnyNode, expression: AnyNode): AnyNode => node(at, 'ExpressionStatement', { expression })

const declare = (at: AnyNode, kind: string, id: AnyNode, init: AnyNode): AnyNode =>
  node(at, 'VariableDeclaration', { kind, declarations: [node(at, 'VariableDeclarator', { id, init })] })

const bool = (at: AnyNode, value: boolean): AnyNode => node(at, 'Literal', { value, raw: String(value) })
const assign = (at: AnyNode, name: string, value: AnyNode): AnyNode => statement(at, node(at, 'AssignmentExpression', { operator: '=', left: nameNode(at, name), right: value }))
const turns = (at: AnyNode, test: AnyNode | null | undefined, body: AnyNode): AnyNode => node(at, 'WhileStatement', { test: test ?? bool(at, true), body })

const objectCall = (at: AnyNode, method: string, argument: AnyNode): AnyNode =>
  node(at, 'CallExpression', {
    callee: node(at, 'MemberExpression', { object: nameNode(at, 'Object'), property: nameNode(at, method), computed: false, optional: false }),
    arguments: [argument],
    optional: false,
  })

// ---- the count loop -----------------------------------------------------------------------------------------------------

/** `for (let i = from; i < to; i += step)`, which both platforms write as a range. */
export interface CountLoop {
  readonly item: string
  readonly from: AnyNode
  /** The source says that `from` is a whole number, and its type may not. Otherwise the type has the last word (`startsAtAFraction`). */
  readonly isWholeStart: boolean
  readonly to: AnyNode
  readonly step?: number | undefined
  readonly inclusive: boolean
  readonly down: boolean
}

/**
 * `for (let i = 0, n = xs.length; i < n; i++)`: a range reads its limit once, which is what the second variable is for. When
 * each further variable is read in the test and nowhere else, the test can read what it is set to instead. `loop` itself
 * when that does not hold.
 */
function withCachedBoundsInlined(loop: AnyNode): AnyNode {
  const decls = (loop.init?.type === 'VariableDeclaration' ? (loop.init.declarations as AnyNode[]) : undefined) ?? []
  if (decls.length < 2 || !loop.test) return loop
  const [counter, ...extras] = decls
  if (counter.id?.type !== 'Identifier' || extras.some((d) => d.id?.type !== 'Identifier' || !d.init)) return loop
  const replacements = new Map<string, AnyNode>(extras.map((d) => [d.id.name as string, d.init]))
  if (extras.some((d) => identifiersRead(d.init).some((name) => name === counter.id.name || replacements.has(name)))) return loop
  if (identifiersRead([loop.body, loop.update]).some((name) => replacements.has(name))) return loop
  // One that the test does not read would be left out, and with it what its start value does (`j = tick()`).
  const readByTest = new Set(identifiersRead(loop.test))
  if ([...replacements.keys()].some((name) => !readByTest.has(name))) return loop

  return { ...loop, init: { ...loop.init, declarations: [counter] }, test: substituteIdentifiers(loop.test, (name) => replacements.get(name.name as string)) }
}

const numberOf = (expression: AnyNode): number | undefined =>
  (expression?.type === 'Literal' || expression?.type === 'NumericLiteral') && typeof expression.value === 'number' ? (expression.value as number) : undefined

/** How far `update` moves `item` each turn, or undefined when it does something else, or goes the other way than `down`. */
function stepOf(update: AnyNode, item: string, down: boolean): number | undefined {
  if (update?.type === 'UpdateExpression') return update.operator === (down ? '--' : '++') && update.argument?.name === item ? 1 : undefined
  if (update?.type !== 'AssignmentExpression' || update.operator !== (down ? '-=' : '+=') || update.left?.name !== item) return undefined
  const step = numberOf(update.right)

  return step !== undefined && step > 0 && Number.isInteger(step) ? step : undefined
}

/** `item < limit`, `item >= limit`: where the loop ends, and which way it counts. */
function rangeEnd(test: AnyNode, item: string): Pick<CountLoop, 'to' | 'inclusive' | 'down'> | undefined {
  if (test?.type !== 'BinaryExpression' || test.left?.type !== 'Identifier' || test.left.name !== item) return undefined
  const operator = test.operator as string

  return /^[<>]=?$/.test(operator) ? { to: test.right, inclusive: operator.endsWith('='), down: operator.startsWith('>') } : undefined
}

/** The names that `var` declares in the head of a loop. */
const varsOf = (loop: AnyNode): string[] => (loop.init?.kind === 'var' ? declaredBy(loop.init) : [])

/**
 * Where is the `var` of a head used outside of its loop? `nowhere`: also when other loops start it anew. `after`: only in
 * what follows the loop in its block, so a variable in front of the loop is the same one. `around`: anywhere else.
 */
function usedOutside(loop: AnyNode, name: string, place: StatementPlace): 'nowhere' | 'after' | 'around' {
  const isPart = (at: AnyNode, whole: AnyNode): boolean => at.start >= whole.start && at.end <= whole.end
  const uses = (root: AnyNode): number => identifiersRead(root).filter((used) => used === name).length
  const own = functionAround(place.program, loop)
  const others: AnyNode[] = []
  const isOther = (at: AnyNode): boolean => varsOf(at).includes(name) && !isPart(at, loop) && !isPart(loop, at)
  someNode(own, (at) => isOther(at) && others.push(at) < 0, (at) => !isOther(at))
  const outside = uses(own) - uses(loop) - others.reduce((sum, other) => sum + uses(other), 0)
  if (outside <= 0) return 'nowhere'

  return others.length === 0 && uses(place.block.filter((at) => at.start >= loop.end)) === outside ? 'after' : 'around'
}

/** Has the counter `item` of a range one value in each turn, which nothing else sees or writes? */
function countsAlone(loop: AnyNode, item: string, place: StatementPlace): boolean {
  if (writesTo(loop.body, item)) return false
  if (loop.init.kind !== 'var') return true

  return !keptByFunction(loop.body, item) && !someNode(loop.body, (at) => varsOf(at).includes(item)) && varsOf(loop).every((name) => usedOutside(loop, name, place) === 'nowhere')
}

/** What the head of `loop` says, when it counts one variable to an end in whole steps. */
function headOf(loop: AnyNode, place: StatementPlace): CountLoop | undefined {
  const [counter, ...more] = loop.init?.type === 'VariableDeclaration' ? (loop.init.declarations as AnyNode[]) : []
  if (counter?.id?.type !== 'Identifier' || !counter.init || more.length > 0) return undefined
  const item = counter.id.name as string
  const end = rangeEnd(loop.test, item)
  const step = end && stepOf(loop.update, item, end.down)
  const start = startOf(counter.init, place)
  if (end === undefined || step === undefined || start === 'fraction') return undefined

  return { item, from: counter.init, isWholeStart: start === 'whole' && numberOf(counter.init) === undefined, step: step === 1 ? undefined : step, ...end }
}

/** `loop` as a range, or undefined when it does more than count: the caller writes it as a `while` then. */
function countLoopOf(written: AnyNode, place: StatementPlace): CountLoop | undefined {
  const loop = withCachedBoundsInlined(written)
  const head = headOf(loop, place)
  if (head === undefined || !countsAlone(written, head.item, place) || identifiersRead(head.to).includes(head.item)) return undefined
  // `i < n` with `n = xs.length` in the head: the web reads that once too.
  if (loop !== written) return unwrapped(written.test.right).type === 'Identifier' ? head : undefined
  // `list[i] = …` is below the end of `list`, unless the last turn is at its end or another `i` stands in the body.
  const isBelowEnd = !head.inclusive && !head.down && !declaredInBlocks(loop.body).has(head.item)

  return isFixedLimit(head.to, loop, isBelowEnd ? head.item : undefined, place) ? head : undefined
}

/** Does anything in `root` run, so that reading it twice is not the same as once? */
export const runsSomething = (root: AnyNode): boolean => someNode(root, (at) => /^(?:Call|New|Update|Assignment|Await)Expression$/.test(at.type as string))

// ---- every other `for` --------------------------------------------------------------------------------------------------

/**
 * Can `update` stand at the end of the body and in front of each `continue` of the loop? Not where the body declares one of
 * its names again, and not in a `try` with a `finally`, which the web runs before the loop counts on.
 */
function updateFitsInBody(body: AnyNode, update: AnyNode, label: string | undefined): boolean {
  const names = new Set(identifiersRead(update))
  const isTaken = (at: AnyNode): boolean => [...declaredBy(at), ...(at.type === 'CatchClause' ? namesIn(at.param) : [])].some((name) => names.has(name))
  // `fits`: nothing around the place is in its way.
  const visit = (at: AnyNode, own: boolean, fits: boolean): boolean => {
    if (FUNCTIONS.has(at.type as string)) return true
    if (at.type === 'ContinueStatement') return fits || !(at.label ? at.label.name === label : own)
    const children = childrenOf(at)
    const inside = fits && !isTaken(at) && !children.some(([, child]) => isTaken(child))
    const isLoop = LOOPS.has(at.type as string)

    return children.every(([key, child]) => visit(child, own && !isLoop, inside && !(at.type === 'TryStatement' && at.finalizer != null && key !== 'finalizer')))
  }

  return !statementsOf(body).some(isTaken) && visit(body, true, true)
}

/** `body` with `update` in front of every `continue` that goes to the next turn of this loop. */
function updateBeforeContinue(body: AnyNode, update: AnyNode, label: string | undefined): AnyNode {
  const isOurs = (at: AnyNode, own: boolean): boolean => at?.type === 'ContinueStatement' && (at.label ? at.label.name === label : own)
  const visit = (at: AnyNode, own: boolean): AnyNode => {
    if (at === null || typeof at !== 'object') return at
    if (Array.isArray(at)) return at.flatMap((child) => (isOurs(child, own) ? [update, child] : [visit(child, own)]))
    if (isOurs(at, own)) return block(at, [update, at])
    if (FUNCTIONS.has(at.type as string)) return at
    const inside = own && !LOOPS.has(at.type as string)
    const copy: Record<string, unknown> = { ...at }
    for (const key of Object.keys(at)) if (!NOT_A_CHILD.has(key)) copy[key] = visit(at[key], inside)

    return copy
  }

  return visit(body, true)
}

/** Does a function that is made in `root` read `name`? */
const keptByFunction = (root: AnyNode, name: string): boolean => someNode(root, (at) => FUNCTIONS.has(at.type as string) && identifiersRead(at).includes(name))

/** `loop` with names of its own: the block around it can have, or read, another variable that is called like a counter. */
function withOwnCounters(loop: AnyNode, counters: readonly string[], place: StatementPlace): AnyNode {
  if (varsOf(loop).some((name) => usedOutside(loop, name, place) === 'after')) return loop
  const elsewhere = new Set(identifiersRead(place.block.filter((other) => other !== loop && other.body !== loop)))
  let { init, test, update, body } = loop
  for (const name of counters) {
    if (!elsewhere.has(name)) continue
    const own = place.fresh()
    ;[init, test, update, body] = [init, test, update, body].map((part) => (part == null ? part : renamed(part, name, own)))
  }

  return { ...loop, init, test, update, body }
}

/** `for (init; test; update) body`: the start, then a `while` whose every turn ends with the update. */
function anyFor(loop: AnyNode, label: string | undefined, place: StatementPlace): StatementForm {
  const counters = loop.init?.type === 'VariableDeclaration' ? declaredBy(loop.init) : []
  const shared = varsOf(loop).find((name) => usedOutside(loop, name, place) === 'around')
  if (shared !== undefined) {
    return { stop: `\`var ${shared}\` of this \`for\` is used before the loop, in a block around it, or by another loop as well. Declare it once in front of them, \`let ${shared} = 0\`, and leave the \`var\` out.`, at: loop }
  }
  const { init, test, update, body: named } = withOwnCounters(loop, counters, place)
  let body = named
  const turn: AnyNode[] = []
  for (const name of init?.kind === 'let' ? declaredBy(init) : []) {
    // A function that is made in a turn keeps the counter of that turn.
    if (!keptByFunction(body, name)) continue
    if (writesTo(body, name)) {
      return { stop: `a function in the body of a \`for\` loop keeps \`${name}\`, which the body changes as well. Copy it for the function: \`const now = ${name}\`.`, at: loop }
    }
    const now = place.fresh()
    turn.push(declare(loop, 'const', nameNode(loop, now), declaredName(init, name)))
    body = renamed(body, name, now)
  }
  const step = update == null ? undefined : statement(update, update)
  const start = init == null ? [] : [init.type === 'VariableDeclaration' ? init : statement(init, init)]
  if (step !== undefined && !updateFitsInBody(body, update, label)) {
    const first = place.fresh()
    const count = [node(loop, 'IfStatement', { test: nameNode(loop, first), consequent: block(loop, [assign(loop, first, bool(loop, false))]), alternate: block(loop, [step]) })]
    const own = block(loop.body, [...turn, ...statementsOf(body)])
    const asked = test == null ? own : node(loop, 'IfStatement', { test, consequent: own, alternate: block(loop, [node(loop, 'BreakStatement', { label: null })]) })

    return { statements: [...start, declare(loop, 'let', nameNode(loop, first), bool(loop, true)), labelled(turns(loop, undefined, block(loop.body, [...count, asked])), label)] }
  }
  const written = statementsOf(step === undefined ? body : updateBeforeContinue(body, step, label))

  return { statements: [...start, labelled(turns(loop, test, block(loop.body, [...turn, ...written, ...(step !== undefined && runsPastEnd(written) ? [step] : [])])), label)] }
}

const labelled = (loop: AnyNode, label: string | undefined): AnyNode =>
  label === undefined ? loop : node(loop, 'LabeledStatement', { label: node(loop, 'Identifier', { name: label }), body: loop })

// ---- `for … of` and `for … in` --------------------------------------------------------------------------------------------

/** `for (const { a, b } of xs)`, `for (const [k, v] of m)`, `for (x of xs)`: one name for the item, then what the author wrote. */
function patternOf(loop: AnyNode, label: string | undefined, place: StatementPlace): StatementForm | undefined {
  if (loop.await === true) return { stop: '`for await` has no form there. Wait for the whole list first, then walk over it.', at: loop }
  // Written below: the author's loop was judged, and its body is in this one.
  if (loop.judged === true) return undefined
  const { left, right } = loop
  const pattern = left.type === 'VariableDeclaration' ? left.declarations[0].id : left
  const isName = pattern.type === 'Identifier'
  const walked = walkedBy(loop)
  const change = walked && changeInTurn(loop, walked, place)
  // What the body itself does to a list with a plain name is judged with every other write (`value-alias.ts`).
  if (change !== undefined && !(walked!.isPlain && change.by === undefined)) {
    return { stop: `this \`for…of\` changes \`${nameOfWalked(walked!)}\` while it walks over it${change.by === undefined ? '' : `, in \`${change.by}\``}. The web walks over what is there at each turn, the platforms over what was there at the start. Collect the changes, and make them after the loop.`, at: loop }
  }
  if (isName && left.type === 'VariableDeclaration') return undefined
  const names = namesIn(pattern)
  const again = left.type === 'VariableDeclaration' ? statementsOf(loop.body).flatMap(declaredBy).find((name) => names.includes(name)) : undefined
  if (again !== undefined) return { stop: `the body of this \`for…of\` declares \`${again}\` again. Give the inner \`${again}\` another name.`, at: loop }
  const item = place.fresh()
  const first =
    left.type === 'VariableDeclaration'
      ? declare(left, left.kind as string, pattern, nameNode(left, item))
      : statement(left, node(left, 'AssignmentExpression', { operator: '=', left: pattern, right: nameNode(left, item) }))
  const of = node(loop, 'ForOfStatement', { judged: true, left: declare(left, 'const', nameNode(left, item), null), right, body: block(loop.body, [first, ...statementsOf(loop.body)]) })

  return { statements: [labelled(of, label)] }
}

/** `for (const k in record)`: its keys. The emitter stops the build when it is no record (`walksNothing`). */
function keysOf(loop: AnyNode, label: string | undefined, place: StatementPlace): StatementForm {
  const walked = walkedBy(loop)
  const change = walked && changeInTurn(loop, walked, place)
  if (change !== undefined) {
    return { stop: `this \`for…in\` changes entries of \`${nameOfWalked(walked!)}\` while it walks over them${change.by === undefined ? '' : `, in \`${change.by}\``}. Collect the changes, and make them after the loop.`, at: loop }
  }

  return { statements: [labelled({ ...loop, type: 'ForOfStatement', right: objectCall(loop.right, 'keys', loop.right) }, label)] }
}

// ---- functions in a block, and the rest -----------------------------------------------------------------------------------

/**
 * `statements` with each `function f() {}` as a `const`, in front of the first statement that uses it: the web declares it
 * before the block runs. `stop`: it has no such place.
 */
export function withFunctionsFirst(statements: readonly AnyNode[]): readonly (AnyNode | { readonly stop: string; readonly at: AnyNode })[] {
  const functions = new Map<string, AnyNode>(statements.flatMap((s) => (s.type === 'FunctionDeclaration' ? [[s.id.name as string, s] as const] : [])))
  if (functions.size === 0) return statements
  const out: (AnyNode | { stop: string; at: AnyNode })[] = []
  const waiting = new Set(statements.flatMap(declaredBy))
  const open = new Set<string>()
  const put = (name: string): void => {
    const f = functions.get(name)
    if (f === undefined) return
    if (open.has(name)) {
      out.push({ stop: `\`${name}\` calls itself, or a function that calls it, and is declared inside another function. Move it to the top level of the file.`, at: f })
      functions.delete(name)
      waiting.delete(name)

      return
    }
    open.add(name)
    const reads = new Set(identifiersRead([...(f.params as AnyNode[]), f.body]))
    for (const other of [...functions.keys()]) if (reads.has(other)) put(other)
    open.delete(name)
    if (!functions.delete(name)) return
    const later = [...waiting].find((local) => reads.has(local) && local !== name && !declaredWithin(f).has(local))
    waiting.delete(name)
    out.push(
      later !== undefined
        ? { stop: `\`${name}\` is called before \`${later}\` is declared, and reads it. Declare \`${later}\` first.`, at: f }
        : f.generator === true
          ? { stop: `\`${name}\` is a generator, which has no form there. Return a list.`, at: f }
          : declare(f, 'const', f.id, { ...f, type: 'ArrowFunctionExpression', id: null, expression: false }),
    )
  }
  for (const s of statements) {
    if (s.type === 'FunctionDeclaration') continue
    for (const name of new Set(identifiersRead(s))) put(name)
    out.push(s)
    for (const name of declaredBy(s)) waiting.delete(name)
  }

  return out
}

const PATTERNS = new Set(['ObjectPattern', 'ArrayPattern'])

/** `pattern` with each variable of it replaced, from left to right, and each default by `inDefault` before the variable it is for. */
function withTargets(pattern: AnyNode, replaced: (target: AnyNode) => AnyNode, inDefault: (value: AnyNode) => AnyNode): AnyNode {
  const inside = (part: AnyNode): AnyNode => withTargets(part, replaced, inDefault)
  if (pattern.type === 'ArrayPattern') return { ...pattern, elements: (pattern.elements as (AnyNode | null)[]).map((part) => (part === null ? null : inside(part))) }
  if (pattern.type === 'ObjectPattern') return { ...pattern, properties: (pattern.properties as AnyNode[]).map((prop) => (prop.type === 'RestElement' ? inside(prop) : { ...prop, shorthand: false, value: inside(prop.value) })) }
  if (pattern.type === 'RestElement') return { ...pattern, argument: inside(pattern.argument) }

  if (pattern.type !== 'AssignmentPattern') return replaced(pattern)
  const right = inDefault(pattern.right)

  return { ...pattern, right, left: inside(pattern.left) }
}

/** `[a, b] = [b, a]`, `({ x, y } = point)`: everything is read first, then each variable is set. */
function patternAssigned(assignment: AnyNode, place: StatementPlace): StatementForm {
  const { left, right } = assignment
  const sets: AnyNode[] = []
  const heldBy = new Map<string, string>()
  const hold = (target: AnyNode): AnyNode => {
    const value = nameNode(target, place.fresh())
    if (target.type === 'Identifier') heldBy.set(target.name as string, value.name as string)
    sets.push(statement(target, node(target, 'AssignmentExpression', { operator: '=', left: target, right: value })))

    return value
  }
  // `[a, b = a] = xs`: the default reads the `a` of this assignment.
  const held = withTargets(left, hold, (value) => [...heldBy].reduce((read, [name, now]) => renamed(read, name, now), value))
  const values: readonly (AnyNode | null)[] = left.type === 'ArrayPattern' && right.type === 'ArrayExpression' ? right.elements : []
  // Two values of two types are no list on a platform.
  const each = values.length > 0 && values.length === held.elements.length && values.every((value, i) => value !== null && value.type !== 'SpreadElement' && held.elements[i] !== null && held.elements[i].type !== 'RestElement')
  const reads = each ? values.map((value, i) => declare(value, 'const', held.elements[i], value)) : [declare(assignment, 'const', held, right)]

  return { statements: [...reads, ...sets] }
}

/** `i++, j--`, `x ||= v`, and an assignment to a pattern. */
function severalInOne(written: AnyNode, place: StatementPlace): StatementForm | undefined {
  const inner = unwrapped(written.expression)
  if (inner.type === 'SequenceExpression') return { statements: (inner.expressions as AnyNode[]).map((part) => statement(part, part)) }

  if (inner.type === 'UnaryExpression' && inner.operator === 'delete') {
    return { stop: '`delete` has no form there. Keep the entries in a `Map`, and write `map.delete(key)`.', at: inner }
  }

  // `x ||= v` is `if (!x) x = v`, of any type.
  if (inner.type === 'AssignmentExpression' && /^(?:\|\||&&)=$/.test(inner.operator as string) && !runsSomething(inner.left)) {
    const test = inner.operator === '&&=' ? inner.left : node(inner, 'UnaryExpression', { operator: '!', prefix: true, argument: inner.left })

    return { statements: [node(inner, 'IfStatement', { test, consequent: block(inner, [statement(inner, { ...inner, operator: '=' })]), alternate: null })] }
  }

  return inner.type === 'AssignmentExpression' && PATTERNS.has(inner.left.type as string) ? patternAssigned(inner, place) : undefined
}

/** `xs.forEach((x) => (last = x))`: nothing takes what the function gives, and Swift allows none. Undefined for any other call. */
export function forEachThatAssigns(call: AnyNode): AnyNode | undefined {
  const [given, ...more] = call.arguments as AnyNode[]
  if (call.callee.type !== 'MemberExpression' || call.callee.property.name !== 'forEach' || given?.type !== 'ArrowFunctionExpression' || more.length > 0) return undefined
  const assignment = unwrapped(given.body)
  if (assignment.type !== 'AssignmentExpression') return undefined

  return { ...call, arguments: [{ ...given, expression: false, body: block(given.body, [statement(assignment, assignment)]) }] }
}

/** What `written` becomes, or undefined when the parser reads it as it is. */
export function statementForm(written: AnyNode, place: StatementPlace): StatementForm | undefined {
  if (written.type === 'EmptyStatement' || written.type === 'DebuggerStatement') return { statements: [] }
  if (written.type === 'BlockStatement') return innerBlock(written, place)
  if (written.type === 'ExpressionStatement') return severalInOne(written, place)
  const label = written.type === 'LabeledStatement' ? (written.label.name as string) : undefined
  const loop = label === undefined ? written : written.body
  if (loop.type === 'ForStatement') {
    const count = countLoopOf(loop, place)

    return count === undefined ? anyFor(loop, label, place) : { statements: [labelled(node(loop, 'CountLoop', { count, body: loop.body }), label)] }
  }
  if (loop.type === 'ForOfStatement') return patternOf(loop, label, place)
  if (loop.type === 'ForInStatement') return keysOf(loop, label, place)
  if (label !== undefined && !LOOPS.has(loop.type as string)) {
    return { stop: `a label (\`${label}\`) on something other than a loop has no form there. Put the statements into a function, and \`return\` where it says \`break ${label}\`.`, at: written }
  }

  return undefined
}

/** `{ … }` on its own: its statements. A name that the block around it uses too gets another one. */
function innerBlock(written: AnyNode, place: StatementPlace): StatementForm {
  const around = new Set(identifiersRead(place.block.filter((other) => other !== written)))
  const taken = [...new Set((written.body as AnyNode[]).flatMap(declaredBy))].filter((name) => around.has(name))

  return { statements: taken.reduce((body, name) => renamed(body, name, place.fresh()), written.body) as AnyNode[] }
}
