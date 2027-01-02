// An array method that changes its receiver (`xs.reverse()`, `xs.push(v)`, `o.items.sort(cmp)`) lowers IN PLACE when
// its receiver is rooted at a local the emitter itself declares writable: a Swift `var`, a Kotlin `MutableList` (a
// field chain: a Swift `var` struct, a Kotlin local holding a data class). The parse resolves each call's root name
// to the `let`s it names, scope by scope (`inPlaceLocals`), so a parameter, a loop or callback variable, a component
// or module constant and a shadowing name never qualify. Every other receiver keeps the copying form it always had
// (`Array(xs.reversed())`, `xs.sorted(by:)`, `xs.asReversed()`); where that form differs from the web (the web changes
// the receiver itself, which every holder of it sees) the call is named (`copiedReceiverWarning`). Who else holds a
// local receiver is `value-alias.ts`'s question: it names every write it cannot prove reaches the only copy, these
// included (`write-sites.ts`).
//
// What each call gives back is the web's as well (#5150): `push` / `unshift` the new length, `pop` / `shift` the
// removed element (or `undefined`), `reverse` / `sort` / `fill` the array itself.

import { forEachChildExpr } from './expr-walk'
import { irSideTable } from './source-location'
import type { ExprIR, StatementIR } from './types'

type LetStatement = Extract<StatementIR, { kind: 'let' }>

/**
 * Each in-place method call whose receiver is rooted at a name → the `let`s of the function body that name resolves
 * to (empty: a parameter, a loop or callback variable, a catch binding, or a name declared outside the body). Filled
 * by the parse's scope walk (`markReassignedLocalsMutable`); the emitters lower in place only through it.
 */
export const inPlaceLocals = irSideTable(new WeakMap<ExprIR, readonly LetStatement[]>())

/**
 * Calls whose result is discarded although they are not a statement of their own: the only statement of a
 * block-bodied arrow (`() => { xs.reverse() }`), collapsed by the parse to the arrow's expression body.
 */
export const discardedCalls = irSideTable(new WeakSet<ExprIR>())

/**
 * In-place calls on an array that a loop or a callback run during the call walks (`value-alias.ts`, which names them):
 * Kotlin keeps the copying form for them, since its list throws ConcurrentModificationException when changed during
 * the walk.
 */
export const walkedWriteCalls = irSideTable(new WeakSet<ExprIR>())

/** The body `let`s such a call changes: Kotlin keeps them a read-only `List`, as before in-place lowering. */
export const walkedWriteLets = irSideTable(new WeakSet<LetStatement>())

/** List locals changed in place that are ALSO assigned a new value (`xs = xs.concat(ys)`): a Kotlin `var` `MutableList`. */
export const reassignedLists = irSideTable(new WeakSet<LetStatement>())

/** Each `x = v` statement whose target name resolves to body `let`s → those `let`s (for the Kotlin `MutableList` copy). */
export const assignedLets = irSideTable(new WeakMap<StatementIR, readonly LetStatement[]>())

/** The name an access chain (`xs`, `o.items`, `rows[i]`) is rooted at. */
export function receiverRootName(e: ExprIR): string | undefined {
  let x = e
  while (x.kind === 'member' || x.kind === 'index' || x.kind === 'paren') x = x.kind === 'paren' ? x.inner : x.object

  return x.kind === 'identifier' ? x.name : undefined
}


/** The in-place methods PMTC lowers on a place receiver (`splice` and `copyWithin` stay named, see unlowered-props.ts). */
export const IN_PLACE_METHODS: ReadonlySet<string> = new Set(['push', 'unshift', 'pop', 'shift', 'reverse', 'sort', 'fill'])

/** Methods whose result is the receiver itself: a value use of the result is a value use of the receiver. */
export const RECEIVER_RESULT_METHODS: ReadonlySet<string> = new Set(['reverse', 'sort', 'fill', 'copyWithin'])

/** Methods whose result hands on elements of the receiver (`pop` / `shift` one, `splice` the removed ones). */
export const ELEMENT_RESULT_METHODS: ReadonlySet<string> = new Set(['pop', 'shift', 'splice'])

/**
 * Whether `e` is a place an in-place method can write and read again: a name, or a chain of plain (not optional)
 * property reads and ARRAY indexes by a name or a literal on one (`arrayIndex` says whether an index reads an array; a
 * `Record` entry is an optional native dictionary read). Re-readable, so the value forms may name it twice
 * (`{ xs.append(v); return xs.count }()`) without evaluating anything twice.
 */
export function isInPlaceReceiver(e: ExprIR, arrayIndex: (x: Extract<ExprIR, { kind: 'index' }>) => boolean): boolean {
  switch (e.kind) {
    case 'identifier':
      return true
    case 'paren':
      return isInPlaceReceiver(e.inner, arrayIndex)
    case 'member':
      return e.optional !== true && isInPlaceReceiver(e.object, arrayIndex)
    case 'index':
      return (
        e.optional !== true &&
        (e.index.kind === 'identifier' || (e.index.kind === 'literal' && typeof e.index.value === 'number')) &&
        arrayIndex(e) &&
        isInPlaceReceiver(e.object, arrayIndex)
      )
    default:
      return false
  }
}

/** A named warning for an in-place method whose receiver cannot be written in place on `target`. */
export function inPlaceReceiverWarning(method: string, receiver: string, target: 'Swift' | 'Kotlin', why: string): string {
  return (
    `\`${receiver}.${method}(…)\` changes the array in place on the web, but ${why}, so it does not lower in place on ` +
    `${target}. Change a local array instead (\`const xs = [...${receiver}]\`) and assign it back.`
  )
}

/** A `push` / `unshift` whose result is used, on a receiver that does not lower in place. */
export function pushValueWarning(method: string, receiver: string): string {
  return (
    `The result of \`${receiver}.${method}(…)\` is used as a value. On the web it is the array's new length; on a ` +
    `receiver that is not a local array or a field of one, Swift's \`append\` returns nothing and Kotlin's \`add\` ` +
    `returns \`true\`, so it does not lower. Call \`.${method}(…)\` as its own statement and read \`.length\` after it.`
  )
}

/** One in-place method call as an emitter sees it: the call, its method, the emitted receiver and arguments. */
export interface InPlaceCall {
  readonly e: Extract<ExprIR, { kind: 'call' }>
  readonly prop: string
  readonly obj: string
  readonly argExprs: readonly string[]
  readonly recvKind: string | undefined
  readonly indent: number
}

/** The statement an in-place call lowers to, and the value the web's call gives (`undefined`: none of its own). */
export interface InPlaceForm {
  readonly stmt: string
  readonly value: string | undefined
}

/**
 * Whether the call lowers in place. `'skip'`: not an in-place method, or a receiver known to be something other than
 * an array (a `Map`, a string). `'copy'`: its root is not a local the emitter declares writable (`writable` says
 * whether one `let` is), so the method arms keep their copying form. A string: the warning for an optional receiver
 * (`t?.reverse()`), which keeps the copying path too; `pop` / `shift` / `unshift` there are named by unlowered-props,
 * so they get no second warning (`''`). `'go'`: in place, whatever the element type is inferred to be.
 */
export function inPlaceGate(
  c: InPlaceCall,
  target: 'Swift' | 'Kotlin',
  describe: (e: ExprIR) => string,
  writable: (s: LetStatement) => boolean,
): 'go' | 'copy' | 'skip' | string {
  const { e, prop, recvKind } = c
  if (e.callee.kind !== 'member' || !IN_PLACE_METHODS.has(prop)) return 'skip'
  if (recvKind !== undefined && recvKind !== 'array') return 'skip'
  // An array a loop or callback walks keeps the copying form, named by the ownership pass: changed in place, Swift
  // would walk a copy taken before the walk and Kotlin's list would throw ConcurrentModificationException.
  if (walkedWriteCalls.has(e)) return 'skip'
  if (e.callee.optional === true || e.optional === true) {
    const named = prop === 'reverse' || prop === 'sort' || prop === 'fill'

    return named ? inPlaceReceiverWarning(prop, describe(e.callee.object), target, 'it is optional (`?.`)') : ''
  }
  const lets = inPlaceLocals.get(e)

  return lets !== undefined && lets.length > 0 && lets.every(writable) ? 'go' : 'copy'
}

/**
 * `xs.reverse()` / `xs.sort(cmp)` / `xs.fill(v)` on a place that does not lower in place (`inPlaceGate`'s `'copy'`):
 * the copying form gives the web's result, but the web ALSO changes the receiver, which every holder of it sees. As a
 * statement the copy is thrown away, so the call does nothing at all.
 */
export function copiedReceiverWarning(
  method: string,
  receiver: string,
  target: 'Swift' | 'Kotlin',
  statement: boolean,
  isProp: boolean,
): string {
  const verb = method === 'reverse' ? 'reverses' : method === 'sort' ? 'sorts' : 'fills'
  const why = isProp
    ? `\`${receiver}\` is a prop, which the component cannot change`
    : `\`${receiver}\` is not rooted at a local array this function declares (a parameter, a loop or callback variable, ` +
      `a component or module constant is a read-only copy natively)`
  const effect = statement
    ? `${target} ${verb} a copy and throws it away, so the statement does nothing`
    : `${target} ${verb} a copy: the call's result is the web's, but \`${receiver}\` itself (and everything that holds it) ` +
      `keeps its old contents`
  const remedy = isProp
    ? `Copy it first (\`[...${receiver}].${method}(${method === 'reverse' ? '' : '…'})\`) and use the copy.`
    : `Copy it into a local first (\`const ys = [...${receiver}]\`), change that, and use it.`

  const args = method === 'reverse' ? '' : '…'

  return `\`${receiver}.${method}(${args})\` changes the array in place on the web, but ${why}, so ${effect}. ${remedy}`
}

/**
 * Whether the emitter names `call` with `copiedReceiverWarning` on both targets: a `reverse()`, `fill(v)` or
 * `sort(cmp)` that keeps its copying form because no local of the function roots its receiver. A discarded `sort` is
 * not named: its statement form sorts in place.
 */
export function namedCopyingCall(call: Extract<ExprIR, { kind: 'call' }>, method: string, discarded: boolean): boolean {
  if (method !== 'reverse' && method !== 'sort' && method !== 'fill') return false
  if (!copyingShape(call, method) || (discarded && method === 'sort')) return false
  if (call.callee.kind !== 'member' || receiverRootName(call.callee.object) === undefined) return false

  return (inPlaceLocals.get(call)?.length ?? 0) === 0
}

/**
 * Whether `reverse()` / `sort(cmp)` / `fill(v)` has the argument shape the copying form lowers (another shape is
 * emitted as written and named by the arity check, not by `copiedReceiverWarning`).
 */
export function copyingShape(e: Extract<ExprIR, { kind: 'call' }>, method: string): boolean {
  if (method === 'reverse') return e.args.length === 0
  if (method === 'fill') return e.args.length === 1

  return method === 'sort' && sortComparator(e) !== undefined
}

/** The comparator of `xs.sort(cmp)` when it is a two-parameter expression-bodied arrow, the shape that lowers. */
export function sortComparator(e: Extract<ExprIR, { kind: 'call' }>): Extract<ExprIR, { kind: 'arrow' }> | undefined {
  const cmp = e.args[0]
  if (e.args.length !== 1 || cmp?.kind !== 'arrow' || cmp.params.length !== 2 || (cmp.stmts?.length ?? 0) > 0) return undefined

  return cmp
}

/**
 * Is the comparator proven to read nothing but its two values, their fields included? Any other name or call may read
 * the list that is sorted: a function of the app, a function prop, a method of the app's own objects.
 */
export function readsOnlyItsValues(cmp: Extract<ExprIR, { kind: 'arrow' }>): boolean {
  const isProven = (e: ExprIR): boolean => {
    if (e.kind === 'identifier') return cmp.params.includes(e.name)
    if (e.kind === 'member') return isProven(e.object)
    if (e.kind === 'call') return onlyComputes(e.callee) && e.args.every(isProven)
    if (!COMPUTING_KINDS.has(e.kind)) return false
    let isPlain = true
    forEachChildExpr(e, (part) => {
      isPlain &&= isProven(part)
    })

    return isPlain
  }
  const onlyComputes = (callee: ExprIR): boolean => {
    if (callee.kind === 'identifier') return COMPUTING_FUNCTIONS.has(callee.name)
    if (callee.kind !== 'member') return false

    return (callee.object.kind === 'identifier' && callee.object.name === 'Math') || (COMPUTING_METHODS.has(callee.property) && isProven(callee.object))
  }

  return isProven(cmp.body)
}

const COMPUTING_KINDS: ReadonlySet<ExprIR['kind']> = new Set(['literal', 'paren', 'unary', 'binary', 'comparison', 'logical', 'ternary', 'template', 'index'])
const COMPUTING_FUNCTIONS = new Set(['String', 'Number', 'Boolean', 'parseInt', 'parseFloat'])

/** Methods of a text, a number or a date that only give a value. */
const COMPUTING_METHODS = new Set([
  'at', 'charAt', 'charCodeAt', 'codePointAt', 'endsWith', 'getTime', 'includes', 'indexOf', 'lastIndexOf', 'localeCompare', 'padEnd', 'padStart',
  'slice', 'startsWith', 'substring', 'toFixed', 'toLowerCase', 'toString', 'toUpperCase', 'trim', 'trimEnd', 'trimStart',
])

/** A `forEach` callback's expression body is discarded (`xs.forEach((v) => out.push(v))`): record it in `discarded`. */
export function markForEachBodyDiscarded(e: Extract<ExprIR, { kind: 'call' }>, discarded: WeakSet<ExprIR>): void {
  const cb = e.args[0]
  if (e.callee.kind !== 'member' || e.callee.property !== 'forEach' || cb?.kind !== 'arrow' || cb.stmts !== undefined) return
  let body = cb.body
  while (body.kind === 'paren') body = body.inner
  discarded.add(body)
}
