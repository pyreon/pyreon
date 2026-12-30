// Can a turn of a counting loop change where the loop ends? The web asks the limit again before each turn, a range reads it
// once, so only a limit that stays is written as a range. What nobody can tell counts as a change: a list can have another
// name (`const same = xs`), and a function can be handed the list, or an object with it.

import { parsedBinding } from './parsed-binding'
import {
  childrenOf,
  FUNCTIONS,
  identifiersRead,
  isPropertyName,
  namesIn,
  rootNameOf,
  someNode,
  TYPES,
  writtenBy,
  type AnyNode,
} from './statement-tree'
import { COLLECTION_METHODS, MUTATING_METHODS } from './write-sites'

/** Methods that only read what they are called on. */
const READS_ONLY = new Set(
  ('at charAt charCodeAt codePointAt concat endsWith entries every filter find findIndex findLast findLastIndex flat flatMap forEach get has includes indexOf join keys lastIndexOf localeCompare ' +
    'map match padEnd padStart peek reduce reduceRight repeat replace replaceAll slice some split startsWith substr substring toFixed toLocaleString toLowerCase toString toUpperCase trim trimEnd trimStart values').split(' '),
)

/** Methods that give a new list or object, never the one they are called on. */
const GIVES_A_NEW_LIST = new Set(['concat', 'entries', 'filter', 'flat', 'flatMap', 'from', 'fromEntries', 'keys', 'map', 'of', 'slice', 'split', 'toReversed', 'toSorted', 'toSpliced', 'values', 'with'])
/** Methods that give what they are called on. */
const GIVES_ITSELF = new Set(['add', 'copyWithin', 'fill', 'reverse', 'set', 'sort'])
/** Methods that change what they are called on, and none of what they are given. */
const CHANGES_ITS_OWN = new Set([...MUTATING_METHODS, ...COLLECTION_METHODS])
/** What the web gives every file, and that changes nothing of it. */
const PURE_GLOBALS = new Set(['Array', 'Boolean', 'Date', 'JSON', 'Math', 'Number', 'Object', 'String', 'isFinite', 'isNaN', 'parseFloat', 'parseInt'])
/** Around an expression, and the same value. */
const WRAPPED = new Set(['ParenthesizedExpression', 'TSAsExpression', 'TSNonNullExpression', 'TSSatisfiesExpression', 'TSTypeAssertion'])
const NEW_VALUES = new Set(['ArrayExpression', 'NewExpression', 'ObjectExpression'])
const PLAIN_VALUES = new Set(['BinaryExpression', 'Literal', 'NumericLiteral', 'StringLiteral', 'BooleanLiteral', 'NullLiteral', 'TemplateLiteral', 'UnaryExpression', 'UpdateExpression'])
const PLAIN_TYPES = new Set(['TSBigIntKeyword', 'TSBooleanKeyword', 'TSNumberKeyword', 'TSStringKeyword'])
/** What only reads the value inside of it, or gives it to who called. */
const READS_A_VALUE = new Set(['BinaryExpression', 'ExpressionStatement', 'ReturnStatement', 'SpreadElement', 'TemplateLiteral', 'UnaryExpression', 'UpdateExpression'])

/** What the file says about a name. */
export interface NamePlace {
  /** What gives `name` its value where `at` stands, when the file declares it: a declarator, a function, or `parameter`. `local`: inside of a function. */
  declared(name: string, at: AnyNode): { readonly node: AnyNode; readonly parameter: boolean; readonly local: boolean } | undefined
  /** Does anything in the file assign to a variable of this name? */
  assigned(name: string): boolean
  /** The part of the file that sees the `name` of `at`. */
  seenFrom(name: string, at: AnyNode): AnyNode
}

/** What the limit of one loop reads. */
interface Limit {
  readonly place: NamePlace
  /** The counter. */
  readonly item: string
  /** The names whose value decides what the limit gives. */
  readonly names: ReadonlySet<string>
  /** `xs` of `xs.length`, and `s.items` of `s.items.length`. */
  readonly lists: readonly AnyNode[]
  readonly fields: ReadonlySet<string>
  /** Can code outside of this function change it? A local of the function is out of its reach. */
  readonly reachable: boolean
  /** Nothing else can hold what the limit reads. */
  readonly isAlone: boolean
  /** The functions that were read, and the parameters that got the list then. */
  readonly read: Map<AnyNode, ReadonlySet<string>>
}

/** Where a change is looked for: in the body of the loop, or in a function that got the list in the parameters `handed`. */
interface Inside {
  readonly f?: AnyNode
  readonly handed: ReadonlySet<string>
}

// ---- values and names ---------------------------------------------------------------------------------------------------

/** A value without the type or the parentheses around it. */
const plain = (value: AnyNode): AnyNode => (WRAPPED.has(value?.type as string) ? plain(value.expression) : value)

function isSame(a: AnyNode, b: AnyNode): boolean {
  if (['type', 'name', 'value', 'computed', 'operator'].some((field) => a[field] !== b[field])) return false
  const [ofA, ofB] = [childrenOf(a), childrenOf(b)]

  return ofA.length === ofB.length && ofA.every(([key, child], n) => key === ofB[n]![0] && isSame(plain(child), plain(ofB[n]![1])))
}

const isSignal = (made: AnyNode, kinds: RegExp = /^(?:signal|computed)$/): boolean => {
  const binding = made?.type === 'CallExpression' ? parsedBinding(made.callee) : undefined

  return binding?.kind === 'package' && kinds.test(binding.name)
}

/** What a declaration gives its name when that is a function: the function itself, or the one a `computed` asks. */
function functionOf(declaration: AnyNode): AnyNode | undefined {
  const value = declaration.type === 'VariableDeclarator' ? declaration.init : declaration
  const f = isSignal(value, /^computed$/) ? value.arguments[0] : value

  return FUNCTIONS.has(f?.type as string) ? f : undefined
}

/** A number, a text or a yes and no: nothing else can hold the same one. */
const isPlainValue = (value: AnyNode): boolean => PLAIN_VALUES.has(plain(value)?.type as string)
const hasPlainType = (name: AnyNode): boolean => PLAIN_TYPES.has(name?.typeAnnotation?.typeAnnotation?.type as string)

/** A list or an object that is made here, and that nothing else has yet. */
function isNew(value: AnyNode): boolean {
  const made = plain(value)
  if (NEW_VALUES.has(made?.type as string)) return true

  return made?.type === 'CallExpression' && made.callee.type === 'MemberExpression' && GIVES_A_NEW_LIST.has(made.callee.property.name as string)
}

/** Is the value read, and no more, where it stands as the `key` of the last node of `around`? */
function isOnlyRead(key: string, around: readonly AnyNode[]): boolean {
  const parent = around.at(-1)
  if (parent === undefined || READS_A_VALUE.has(parent.type as string)) return true
  if (WRAPPED.has(parent.type as string)) return isOnlyRead('expression', around.slice(0, -1))
  if (parent.type === 'MemberExpression') return key === 'property' || isOnlyReadByMethod(parent, around.at(-2), around.at(-3))
  if (parent.type === 'VariableDeclarator') return key === 'id'
  if (parent.type === 'ForOfStatement') return key === 'right'
  if (parent.type === 'AssignmentExpression') return key === 'left'

  return key === 'test' || key === 'params'
}

function isOnlyReadByMethod(member: AnyNode, call: AnyNode | undefined, around: AnyNode | undefined): boolean {
  if (call?.type !== 'CallExpression' || call.callee !== member) return true
  // `const same = xs.sort()`, and the list that `xs.forEach((x, i, all) => …)` hands to its function.
  if (GIVES_ITSELF.has(member.property.name as string) && around?.type !== 'ExpressionStatement') return false

  return !(call.arguments as AnyNode[]).some((f) => FUNCTIONS.has(f.type as string) && f.params.length > 2)
}

/** Can something else than `name` come to have what it stands for, in the part of the file that sees it? */
function isHandedOn(name: string, scope: AnyNode): boolean {
  const visit = (at: AnyNode, key: string, around: readonly AnyNode[]): boolean => {
    if (at.type === 'Identifier') return at.name === name && !isPropertyName(around.at(-1), key) && !isOnlyRead(key, around)

    return childrenOf(at).some(([childKey, child]) => !TYPES.has(childKey) && visit(child, childKey, [...around, at]))
  }

  return visit(scope, '', [])
}

/** Is `name` a value of its own: nothing else has it, so nothing else changes it, and it changes nothing else? */
function isOwn(place: NamePlace, name: string, at: AnyNode): boolean {
  const declared = place.declared(name, at)
  if (declared?.local !== true || declared.parameter) return false
  const { type, id, init } = declared.node
  if (type !== 'VariableDeclarator') return FUNCTIONS.has(type as string)
  if (id.type !== 'Identifier') return false

  return hasPlainType(id) || isPlainValue(init) || (isNew(init) && !place.assigned(name) && !isHandedOn(name, place.seenFrom(name, at)))
}

// ---- what the limit reads -------------------------------------------------------------------------------------------------

function callsIn(root: AnyNode): AnyNode[] {
  const calls: AnyNode[] = []
  someNode(root, (at) => {
    if (at.type === 'CallExpression') calls.push(at)

    return false
  })

  return calls
}

/** The names whose value decides what `part` gives. One that is read by itself (`n`) changes only where the file assigns to it. */
function decides(part: AnyNode, place: NamePlace): string[] {
  const calls = callsIn(part)
  const asks = calls.some((at) => !PURE_GLOBALS.has(rootNameOf(at.callee) ?? ''))
  const insideOf = (name: string): boolean => someNode(part, (at) => at.type === 'MemberExpression' && rootNameOf(at) === name)
  // `Object.keys(record)`: what is in it counts.
  const listed = new Set(calls.flatMap((at) => (/^(?:Array|JSON|Object)$/.test(rootNameOf(at.callee) ?? '') ? identifiersRead(at.arguments) : [])))

  return identifiersRead(part).filter((name) => !PURE_GLOBALS.has(name) && (asks || insideOf(name) || listed.has(name) || place.assigned(name)))
}

function namesThatMove(limit: AnyNode, place: NamePlace): Set<string> {
  const names = new Set(decides(limit, place))
  // `open()` of `const open = computed(() => items())` gives what `items` gives.
  for (const name of names) {
    const declared = place.declared(name, limit)
    const f = declared === undefined || declared.parameter ? undefined : functionOf(declared.node)
    if (f === undefined) continue
    for (const inside of decides(f.body, place)) if (place.declared(inside, f.body)?.node !== f) names.add(inside)
  }

  return names
}

function readLimit(limit: AnyNode, item: string, place: NamePlace): Limit {
  const names = namesThatMove(limit, place)
  const lists: AnyNode[] = []
  const fields = new Set<string>(['length', 'size'])
  someNode(limit, (at) => {
    if (at.type !== 'MemberExpression' || at.computed) return false
    fields.add(at.property.name as string)
    if (at.property.name === 'length' || at.property.name === 'size') lists.push(plain(at.object))

    return false
  })

  return {
    place,
    item,
    names,
    lists,
    fields,
    reachable: [...names].some((name) => place.declared(name, limit)?.local !== true),
    isAlone: lists.every((list) => list.type === 'Identifier') && [...names].every((name) => isOwn(place, name, limit)),
    read: new Map(),
  }
}

// ---- what a turn changes --------------------------------------------------------------------------------------------------

/** An entry of the list (`xs[i]`), or something in it. */
function isPartOfList(limit: Limit, value: AnyNode): boolean {
  const read = plain(value)

  return read?.type === 'MemberExpression' && (limit.lists.some((list) => isSame(plain(read.object), list)) || isPartOfList(limit, read.object))
}

/** Can `name` stand for the list, or for an object that holds it? */
function canHold(limit: Limit, name: string, at: AnyNode, inside: Inside): boolean {
  if (limit.names.has(name)) return true
  if (limit.isAlone) return false
  const declared = limit.place.declared(name, at)
  if (declared === undefined) return !PURE_GLOBALS.has(name)
  if (declared.parameter) {
    if (declared.node === inside.f) return inside.handed.has(name)

    return !(declared.node.params as AnyNode[] | undefined)?.some((param) => param.name === name && hasPlainType(param))
  }
  if (isOwn(limit.place, name, at)) return false

  return declared.node.id?.type !== 'Identifier' || !isPartOfList(limit, declared.node.init)
}

/** Can this value be the list, or hold it? */
function gives(limit: Limit, value: AnyNode, inside: Inside): boolean {
  const given = plain(value)
  if (given === null || isPlainValue(given) || FUNCTIONS.has(given.type as string) || isPartOfList(limit, given)) return false
  if (given.type === 'SpreadElement') return !limit.lists.some((list) => isSame(plain(given.argument), list)) && gives(limit, given.argument, inside)
  if (given.type === 'ArrayExpression') return (given.elements as AnyNode[]).some((entry) => gives(limit, entry, inside))
  if (given.type === 'ObjectExpression') return (given.properties as AnyNode[]).some((prop) => gives(limit, prop.type === 'SpreadElement' ? prop.argument : prop.value, inside))
  if (given.type === 'CallExpression' && isNew(given)) return false
  const name = given.type === 'Identifier' || given.type === 'MemberExpression' ? rootNameOf(given) : undefined

  return name === undefined ? !limit.isAlone : canHold(limit, name, given, inside)
}

/** `same.length = 0`, `same.push(x)`: is it the list, or an object with it, that this changes? */
function isTheList(limit: Limit, target: AnyNode, inside: Inside): boolean {
  const changed = plain(target)
  if (isPartOfList(limit, changed)) return false
  const name = rootNameOf(changed)
  if (name === undefined) return !limit.isAlone && gives(limit, changed, inside)

  return canHold(limit, name, changed, inside) || (!limit.isAlone && changed.type !== 'Identifier')
}

/** Does `called` change it when it gets `args`? Without `args`, somebody else calls it, with what they have. */
function runs(limit: Limit, called: AnyNode, args: readonly AnyNode[] | undefined, inside: Inside): boolean {
  const gotIt = (param: AnyNode, n: number): boolean => {
    if (args === undefined || param.type === 'RestElement') return !limit.isAlone

    return args[n] !== undefined && gives(limit, args[n], inside)
  }
  const handed = new Set((called.params as AnyNode[]).flatMap((param, n) => (gotIt(param, n) ? namesIn(param) : [])))
  const before = limit.read.get(called)
  if (before !== undefined && [...handed].every((name) => before.has(name))) return false
  limit.read.set(called, new Set([...(before ?? []), ...handed]))

  return changesLimit(limit, called.body, { f: called, handed })
}

/** `rows.forEach(add)`: a function of the file that somebody else calls. */
function runsWhenGiven(limit: Limit, name: AnyNode, inside: Inside): boolean {
  if (name.type !== 'Identifier' || limit.names.has(name.name as string)) return false
  const declared = limit.place.declared(name.name as string, name)
  const given = declared === undefined || declared.parameter ? undefined : functionOf(declared.node)

  return given !== undefined && runs(limit, given, undefined, inside)
}

function methodChanges(limit: Limit, at: AnyNode, inside: Inside): boolean {
  const args = at.arguments as AnyNode[]
  const method = at.callee.property.name as string
  const root = rootNameOf(at.callee.object)
  if (root !== undefined && limit.names.has(root)) return !READS_ONLY.has(method)
  if (root !== undefined && PURE_GLOBALS.has(root)) return method === 'assign' && args[0] !== undefined && gives(limit, args[0], inside)
  const declared = root === undefined ? undefined : limit.place.declared(root, at)
  if (limit.reachable && declared?.local !== true) return true
  // A signal gets another value: the limit does not read it.
  if (READS_ONLY.has(method) || (declared !== undefined && isSignal(declared.node.init))) return false

  return isTheList(limit, at.callee.object, inside) || (!CHANGES_ITS_OWN.has(method) && args.some((arg) => gives(limit, arg, inside)))
}

function functionChanges(limit: Limit, at: AnyNode, inside: Inside): boolean {
  const args = at.arguments as AnyNode[]
  const isHandedIt = (): boolean => limit.reachable || args.some((arg) => gives(limit, arg, inside))
  const name = rootNameOf(at.callee)
  if (name === undefined) return true
  // `items()` of the limit itself.
  if (limit.names.has(name)) return false
  const declared = limit.place.declared(name, at)
  if (declared === undefined) return !PURE_GLOBALS.has(name) && isHandedIt()
  if (declared.parameter) return true
  const called = declared.node.type === 'VariableDeclarator' ? declared.node.init : declared.node
  if (FUNCTIONS.has(called?.type as string)) return runs(limit, called, args, inside)
  if (called?.type !== 'CallExpression') return true

  // `count()` of a signal changes nothing. What another call has given can only change a local that it was handed.
  return !isSignal(called) && (isHandedIt() || identifiersRead(called).some((read) => limit.names.has(read)))
}

function writeChanges(limit: Limit, target: AnyNode, inside: Inside): boolean {
  if (target.type === 'Identifier') return limit.names.has(target.name as string)
  if (target.type !== 'MemberExpression') return namesIn(target).some((name) => limit.names.has(name))
  // `xs[i] = …` writes in the list, below its end. A field that the limit does not read is not its business.
  const isElsewhere = target.computed ? target.property.name === limit.item : !limit.fields.has(target.property.name as string)

  return !isElsewhere && isTheList(limit, target.object, inside)
}

const changesLimit = (limit: Limit, root: AnyNode, inside: Inside): boolean =>
  someNode(root, (at) => {
    const target = writtenBy(at)
    if (target !== undefined) return writeChanges(limit, target, inside)
    if (at.type !== 'CallExpression') return false
    if ((at.arguments as AnyNode[]).some((arg) => runsWhenGiven(limit, arg, inside))) return true

    return at.callee.type === 'MemberExpression' ? methodChanges(limit, at, inside) : functionChanges(limit, at, inside)
  })

/** Can a turn of the loop change what `limit` gives? `item`: its counter. */
export function limitMoves(limit: AnyNode, item: string, body: AnyNode, place: NamePlace): boolean {
  const read = readLimit(limit, item, place)
  if (read.names.size === 0) return false
  const changesItself = callsIn(limit).some((at) => at.callee.type === 'MemberExpression' && MUTATING_METHODS.has(at.callee.property.name as string))

  return changesItself || changesLimit(read, body, { handed: new Set() })
}
