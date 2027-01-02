// Does a turn of `for…of` change what the loop walks over? The web's walk sees such a change, and the platforms walk over
// what was there at the start. So the build stops for every change that the web's walk would see: one in the body, and one
// in a function of the file that the body runs. What the body only keeps for later (`rows.push({ remove })`) is none, and
// neither is what it changes before it leaves the loop (`drop(row); break`).

import type { NamePlace } from './loop-limit'
import { functionsBehind, isStandard, methodOf } from './functions-behind'
import { childrenOf, FUNCTIONS, namesIn, rootNameOf, someNode, targetsOf, TYPES, unwrapped, writesTo, type AnyNode } from './statement-tree'
import { COLLECTION_METHODS, MUTATING_METHODS } from './write-sites'

/** A variable, and the fields behind it up to the first index or call: `o` and `['rows']` of `o.rows[0].n`. */
interface Place {
  readonly name: AnyNode
  readonly fields: readonly string[]
  /** There is no index and no call in it. */
  readonly isWhole: boolean
}

/** What names the entry of this turn, which has had its turn: a change of it is none for the walk. */
interface Turn {
  /** `m.set(k, …)` and `m.delete(k)` are that entry. */
  readonly name: string
  /** `xs[i] = …` is that entry too. */
  readonly isIndex: boolean
}

/** The first change that one of `parts` makes. */
function firstChange<T>(parts: readonly T[], changeOf: (part: T) => Change | undefined): Change | undefined {
  for (const part of parts) {
    const change = changeOf(part)
    if (change !== undefined) return change
  }

  return undefined
}

export interface Walked {
  readonly place: Place
  /** The item has a name of its own, and there is no call: a write in the body is judged with every other one (`value-alias.ts`). */
  readonly isPlain: boolean
  readonly turn: Turn | undefined
}

/** Calls that keep a function, and run it after the loop or never. */
const KEEPS = new Set(['add', 'addEventListener', 'push', 'queueMicrotask', 'requestAnimationFrame', 'set', 'setInterval', 'setTimeout', 'then', 'unshift'])

function placeOf(value: AnyNode): Place | undefined {
  const at = unwrapped(value?.type === 'ChainExpression' ? value.expression : value)
  if (at?.type === 'Identifier') return { name: at, fields: [], isWhole: true }
  const behind = at?.type === 'MemberExpression' ? placeOf(at.object) : at?.type === 'CallExpression' ? placeOf(at.callee) : undefined
  if (behind === undefined) return undefined

  return at.type === 'MemberExpression' && !at.computed && behind.isWhole ? { ...behind, fields: [...behind.fields, at.property.name as string] } : { ...behind, isWhole: false }
}

/** The name that the loop gives the entry of this turn. `method`: the `keys` or `entries` that it calls. */
function turnOf(pattern: AnyNode, method: string | undefined): Turn | undefined {
  const isPair = pattern.type === 'ArrayPattern' && method !== 'keys' && method !== 'values'
  // A `Set` is walked in place on Android, where nothing may leave it then.
  const first = isPair ? pattern.elements[0] : pattern.type === 'Identifier' && method === 'keys' ? pattern : undefined

  return first?.type === 'Identifier' ? { name: first.name as string, isIndex: method !== undefined } : undefined
}

/** What `loop` walks over itself: `xs` of `xs` and of `xs.entries()`. Any other call gives a list of its own. */
export function walkedBy(loop: AnyNode): Walked | undefined {
  const of = unwrapped(loop.right)
  const called = of.type === 'CallExpression' && of.callee.type === 'MemberExpression' && !of.callee.computed ? (of.callee.property.name as string) : undefined
  const method = called !== undefined && /^(?:entries|keys|values)$/.test(called) ? called : undefined
  const source = method === undefined ? of : of.callee.object
  const place = someNode(source, (at) => at.type === 'CallExpression') ? undefined : placeOf(source)
  if (place === undefined || (method !== undefined && place.name.name === 'Object')) return undefined
  const pattern = loop.left.type === 'VariableDeclaration' ? loop.left.declarations[0].id : loop.left

  return { place, isPlain: pattern.type === 'Identifier' && method === undefined, turn: place.isWhole ? turnOf(pattern, method) : undefined }
}

/** `o.rows`, for a message. */
export const nameOfWalked = ({ place }: Walked): string => [place.name.name as string, ...place.fields].join('.')

/** `turn`, unless something in `body` writes its name or declares it again. */
function stillTheTurn(turn: Turn | undefined, body: AnyNode): Turn | undefined {
  if (turn === undefined || writesTo(body, turn.name)) return undefined
  const isAgain = someNode(body, (at) => {
    const declared = at.type === 'VariableDeclarator' || at.type === 'FunctionDeclaration' ? [at.id] : at.type === 'CatchClause' ? [at.param] : []

    return [...declared, ...(FUNCTIONS.has(at.type as string) ? (at.params as AnyNode[]) : [])].some((pattern) => namesIn(pattern).includes(turn.name))
  })

  return isAgain ? undefined : turn
}

/** What leaves `loop` at its end: no turn comes after what it changes. */
function partsThatLeave(loop: AnyNode): ReadonlySet<AnyNode> {
  const out = new Set<AnyNode>()
  const visit = (at: AnyNode, isInner: boolean): void => {
    if (FUNCTIONS.has(at.type as string)) return
    const last = at.type === 'BlockStatement' ? at.body.at(-1) : undefined
    const leaves = last?.type === 'ReturnStatement' || (last?.type === 'BreakStatement' && !last.label && !isInner)
    if (at.type === 'ReturnStatement' || (leaves && !someNode(at, (one) => one.type === 'ContinueStatement'))) out.add(at)
    // What a `try` holds can go on in its `catch`, and a `finally` can go on after both.
    const parts = at.type === 'TryStatement' ? [at.finalizer ?? at.handler] : childrenOf(at).map(([, child]) => child)
    for (const part of parts) visit(part, isInner || /^(?:For|While|DoWhile|Switch)/.test(at.type as string))
  }
  visit(loop.body, false)

  return out
}

/** `by`: what the body calls for it, when the body does not make it itself. `''`: that has no name. */
export interface Change {
  readonly by: string | undefined
}

/** `f` of `f` and `o.f`, `fs` of `fs[0]`. `''`: it has no name. */
const nameOfCalled = (called: AnyNode): string => methodOf(called) ?? rootNameOf(called) ?? ''

/** The change in a turn of `loop` that the web's walk would see. */
export function changeInTurn(loop: AnyNode, walked: Walked, place: NamePlace): Change | undefined {
  const { name, fields } = walked.place
  const own = place.declared(name.name as string, name)?.node
  const leaving = partsThatLeave(loop)
  const isTurn = (turn: Turn | undefined, index: AnyNode): boolean => turn !== undefined && unwrapped(index)?.type === 'Identifier' && unwrapped(index).name === turn.name
  /** Is `at` what the loop walks over, or something around it or in it? */
  const isNear = (at: Place | undefined): at is Place =>
    at !== undefined && at.name.name === name.name && fields.slice(0, at.fields.length).every((field, i) => at.fields[i] === field) && (at.name.start === undefined || place.declared(name.name as string, at.name)?.node === own)

  const isWriteSeen = (target: AnyNode, turn: Turn | undefined): boolean => {
    const at = placeOf(target)
    // `o.rows = []`: the walk stays at the list it began with, on every platform.
    if (!isNear(at) || (at.isWhole && at.fields.length <= fields.length)) return false
    const list = target.type === 'MemberExpression' && target.computed ? placeOf(target.object) : undefined

    return !(list?.isWhole === true && list.fields.length === fields.length && turn?.isIndex === true && isTurn(turn, target.property))
  }

  let isTakenOut = false
  const isCallSeen = (call: AnyNode, turn: Turn | undefined): boolean => {
    const callee = unwrapped(call.callee)
    if (callee.type !== 'MemberExpression' || callee.computed) return false
    const method = callee.property.name as string
    const at = placeOf(callee.object)
    if (!(MUTATING_METHODS.has(method) || COLLECTION_METHODS.has(method)) || !isNear(at) || (at.isWhole && at.fields.length < fields.length)) return false
    if (!isTurn(turn, call.arguments[0]) || !COLLECTION_METHODS.has(method)) return true
    // An entry that is taken out and put in again stands at the end, and has one more turn.
    if (method === 'delete') isTakenOut = true

    return method !== 'delete' && isTakenOut
  }

  const seen = new Map<AnyNode, Set<string | undefined>>()
  const inFunction = (f: AnyNode, turn: Turn | undefined): Change | undefined => {
    const before = seen.get(f) ?? new Set()
    if (before.has(turn?.name)) return undefined
    seen.set(f, before.add(turn?.name))

    return firstChange([...(f.params as AnyNode[]), f.body], (part) => changeIn(part, turn))
  }
  /** `f` is called with `args`: does one of them name the entry of this turn? */
  const inCalled = (f: AnyNode, args: readonly AnyNode[], turn: Turn | undefined): Change | undefined => {
    const parameter = (f.params as AnyNode[])[args.findIndex((arg) => isTurn(turn, arg))]

    return inFunction(f, parameter?.type === 'Identifier' ? stillTheTurn({ ...turn!, name: parameter.name as string }, f.body) : undefined)
  }
  /** A function that the turn could be calling: not the one around the loop, where the change is before or after it. */
  const isChangedInSome = (): boolean =>
    someNode(place.program, (f) => FUNCTIONS.has(f.type as string) && !(f.start <= loop.start && f.end >= loop.end) && someNode(f.body, (at) => changesHere(at, undefined), (at) => !FUNCTIONS.has(at.type as string)))
  const inCall = (call: AnyNode, turn: Turn | undefined): Change | undefined => {
    const args = (call.arguments as AnyNode[]).map(unwrapped)
    const callee = unwrapped(call.callee)
    const method = methodOf(callee)
    const called = functionsBehind(callee, place)
    const by = nameOfCalled(callee)
    if (firstChange(called.functions, (f) => inCalled(f, args, turn)) !== undefined) return { by }
    if (called.functions.length === 0 && KEEPS.has(method ?? '')) return undefined
    if (callee.type === 'Identifier' && KEEPS.has(callee.name as string) && place.declared(callee.name as string, callee) === undefined) return undefined
    if (called.isUnknown && !isStandard(method) && isChangedInSome()) return { by }

    return firstChange(args, (arg) => {
      // An arrow in the body knows the names of this turn. A function of the file does not.
      if (FUNCTIONS.has(arg.type as string)) return inFunction(arg, stillTheTurn(turn, arg))

      return firstChange(functionsBehind(arg, place, own).functions, (f) => inFunction(f, undefined)) && { by: nameOfCalled(arg) }
    })
  }
  /** Is `at` itself a change? */
  const changesHere = (at: AnyNode, turn: Turn | undefined): boolean => {
    const targets = at.type === 'UnaryExpression' && at.operator === 'delete' ? [unwrapped(at.argument)] : targetsOf(at)

    return targets.some((target) => isWriteSeen(target, turn)) || (at.type === 'CallExpression' && isCallSeen(at, turn))
  }
  const changeIn = (at: AnyNode, turn: Turn | undefined): Change | undefined => {
    // A function is looked at where it is called, or handed to a call.
    if (FUNCTIONS.has(at.type as string) || leaving.has(at)) return undefined
    if (changesHere(at, turn)) return { by: undefined }

    return (/^(?:Call|New)Expression$/.test(at.type as string) ? inCall(at, turn) : undefined) ?? firstChange(childrenOf(at), ([key, child]) => (TYPES.has(key) ? undefined : changeIn(child, turn)))
  }

  return changeIn(loop.body, stillTheTurn(walked.turn, loop.body))
}
