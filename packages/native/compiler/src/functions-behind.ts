// Which functions of the file can a value be, hold or give? `f` of `const f = a ? cut : keep` is both, `fs[0]` of
// `const fs = [cut]` is `cut`, and `make()` is what `make` returns. All that the file gives a name counts, wherever it
// does. A value from outside of the file (an import, an argument, what `signal(…)` gives) has no function that is known here.

import type { NamePlace } from './loop-limit'
import { childrenOf, FUNCTIONS, namesIn, rootNameOf, someNode, targetsOf, TYPES, unwrapped, type AnyNode } from './statement-tree'
import { COLLECTION_METHODS, MUTATING_METHODS } from './write-sites'

export interface Behind {
  readonly functions: readonly AnyNode[]
  /** Nothing in the file says what it is. */
  readonly isUnknown: boolean
}

/** What the file gives a name, at a place that sees it. */
interface Given {
  readonly at: AnyNode
  readonly value: AnyNode
  /** `part`: it is put into what the name stands for (`fs.push(f)`). `default`: the name can have another value too (`(f = drop) =>`). */
  readonly as: 'default' | 'part' | 'value'
}

/** These give a number, a text or a yes or no, or something that is drawn later. */
const PLAIN = new Set(['BinaryExpression', 'JSXElement', 'JSXFragment', 'TemplateLiteral', 'UnaryExpression', 'UpdateExpression'])

const STANDARD = new Set([Array, Boolean, Date, Function, Map, Number, Object, Promise, RegExp, Set, String].flatMap((made) => Object.getOwnPropertyNames(made.prototype)))

/** `m` of `o.m`. */
export const methodOf = (called: AnyNode): string | undefined => (called.type === 'MemberExpression' && !called.computed ? (called.property.name as string) : undefined)

/** Is it a method of the web's own lists, maps, texts …? */
export const isStandard = (method: string | undefined): boolean => method !== undefined && STANDARD.has(method)

const givenIn = new WeakMap<AnyNode, ReadonlyMap<string, readonly Given[]>>()

/** All that the file gives each name: at its declaration, as its default, in an assignment, as the item of a loop, or put into it. */
function allGiven(program: AnyNode): ReadonlyMap<string, readonly Given[]> {
  const before = givenIn.get(program)
  if (before !== undefined) return before
  const out = new Map<string, Given[]>()
  const give = (names: readonly (string | undefined)[], at: AnyNode, value: AnyNode, as: Given['as'] = 'value'): void => {
    for (const name of names) if (name !== undefined && value != null) out.set(name, [...(out.get(name) ?? []), { at, value, as }])
  }
  someNode(program, (at) => {
    if (at.type === 'VariableDeclarator') give(namesIn(at.id), at.id, at.init)
    if (at.type === 'AssignmentPattern') give(namesIn(at.left), at.left, at.right, 'default')
    if (at.type === 'AssignmentExpression') for (const target of targetsOf(at)) give([rootNameOf(target)], target, at.right)
    if (/^For(?:In|Of)Statement$/.test(at.type as string)) give(at.left.type === 'VariableDeclaration' ? namesIn(at.left.declarations[0].id) : targetsOf(at).map(rootNameOf), at.body, at.right)
    const method = at.type === 'CallExpression' ? methodOf(unwrapped(at.callee)) : undefined
    if (method === undefined) return false
    const list = unwrapped(at.callee).object
    for (const arg of at.arguments as AnyNode[]) {
      if (MUTATING_METHODS.has(method) || COLLECTION_METHODS.has(method)) give([rootNameOf(list)], list, arg, 'part')
      // `all.forEach((f) => f())`: `f` is an item of `all`.
      if (isStandard(method) && FUNCTIONS.has(arg.type as string)) give((arg.params as AnyNode[]).flatMap(namesIn), arg.body, list)
    }

    return false
  })
  givenIn.set(program, out)

  return out
}

/** What `f` gives back. */
function returnsOf(f: AnyNode): AnyNode[] {
  if (f.body.type !== 'BlockStatement') return [f.body]
  const out: AnyNode[] = []
  someNode(f.body, (at) => at.type === 'ReturnStatement' && out.push(at.argument) < 0, (at) => !FUNCTIONS.has(at.type as string))

  return out
}

/** What one search has found out about the callee of each call. */
interface Callees {
  /** As far as the turn before this one got. */
  readonly before: ReadonlyMap<AnyNode, Behind>
  /** `undefined`: the search is in it. */
  readonly now: Map<AnyNode, Behind | undefined>
}

const NOTHING: Behind = { functions: [], isUnknown: true }

const countOf = (found: ReadonlyMap<AnyNode, Behind | undefined>): number => [...found.values()].reduce((sum, one) => sum + (one?.functions.length ?? 0), 0)

/** The functions behind `value`. `without`: a declaration that is not followed. */
export function functionsBehind(value: AnyNode, place: NamePlace, without?: AnyNode): Behind {
  // Each call is looked at once in a turn. `s = s.trim()`: what one gives can depend on itself, so again while there is more.
  let before: ReadonlyMap<AnyNode, Behind> = new Map()
  for (;;) {
    const now = new Map<AnyNode, Behind | undefined>()
    const found = search(value, place, without, { before, now })
    if (countOf(now) <= countOf(before)) return found
    before = now as Map<AnyNode, Behind>
  }
}

function search(value: AnyNode, place: NamePlace, without: AnyNode | undefined, callees: Callees): Behind {
  const functions = new Set<AnyNode>()
  const seen = new Map<AnyNode, Set<string>>()
  let isOutside = false
  const isNew = (at: AnyNode, key: string): boolean => {
    const before = seen.get(at) ?? new Set()
    seen.set(at, new Set([...before, key]))

    return !before.has(key)
  }

  /** `field`: the one that is read of it. */
  const visit = (node: AnyNode, field?: string): void => {
    const at = unwrapped(node)
    if (at === null || typeof at !== 'object' || PLAIN.has(at.type as string)) return
    if (FUNCTIONS.has(at.type as string)) functions.add(at)
    else (visitors[at.type as string] ?? visitParts)(at, field)
  }
  const visitParts = (at: AnyNode, field?: string): void => {
    if (!isStandard(field)) for (const [key, child] of childrenOf(at)) if (key !== 'key' && !TYPES.has(key)) visit(child, field)
  }

  const visitName = (at: AnyNode, field?: string): void => {
    const name = at.name as string
    if (name === 'undefined') return
    const declared = place.declared(name, at)
    const given = declared === undefined ? [] : (allGiven(place.program).get(name) ?? []).filter((one) => place.declared(name, one.at)?.node === declared.node)
    isOutside ||= declared === undefined || (declared.parameter && given.every((one) => one.as === 'default'))
    if (declared === undefined || declared.node === without || !isNew(declared.node, `${name}.${field}`)) return
    if (FUNCTIONS.has(declared.node.type as string) && !declared.parameter) functions.add(declared.node)
    if ((declared.node.type as string).startsWith('Class')) visit(declared.node)
    for (const { value: one, as } of given) if (as !== 'part' || !isStandard(field)) visit(one, field)
  }

  const visitObject = (at: AnyNode, field?: string): void => {
    const all = at.properties as AnyNode[]
    const own = field === undefined ? undefined : all.find((prop) => !prop.computed && prop.key?.name === field)
    if (own !== undefined) return visit(own.value)
    for (const prop of all) {
      if (prop.type === 'SpreadElement') visit(prop.argument, field)
      else if (field === undefined || prop.computed) visit(prop.value)
    }
  }

  const calleeOf = (call: AnyNode): Behind => {
    const { before, now } = callees
    if (!now.has(call)) {
      now.set(call, undefined)
      now.set(call, search(unwrapped(call.callee), place, without, callees))
    }

    return now.get(call) ?? before.get(call) ?? NOTHING
  }

  /** What a call gives: what its function returns, or something that it was called with or on. */
  const visitCall = (at: AnyNode, field?: string): void => {
    const callee = unwrapped(at.callee)
    const called = calleeOf(at)
    isOutside ||= called.functions.length === 0 && !called.isUnknown
    for (const given of called.functions.flatMap(returnsOf)) if (given !== null && isNew(given, `.${field}`)) visit(given, field)
    // `rows.find(…)` of what this gives runs none of the functions in it.
    if (isStandard(field)) return
    const hasRun = isStandard(methodOf(callee))
    if (hasRun) visit(callee.object)
    // `rows.map((row) => …)` has run its function, and `computed(() => …)` runs it when it is called.
    for (const arg of (at.arguments as AnyNode[]).flatMap((one) => (hasRun && FUNCTIONS.has(one.type as string) ? returnsOf(one) : [one]))) visit(arg)
  }

  const visitors: Record<string, (at: AnyNode, field?: string) => void> = {
    AssignmentExpression: (at, field) => visit(at.right, field),
    CallExpression: visitCall,
    ConditionalExpression: (at, field) => [at.consequent, at.alternate].forEach((one) => visit(one, field)),
    Identifier: visitName,
    MemberExpression: (at, field) => visit(at.object, at.computed ? field : (at.property.name as string)),
    NewExpression: visitCall,
    ObjectExpression: visitObject,
    ThisExpression: () => {
      isOutside = true
    },
  }
  visit(value)

  return { functions: [...functions], isUnknown: functions.size === 0 && !isOutside }
}
