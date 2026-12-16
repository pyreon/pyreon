// An array method that changes its receiver (`xs.reverse()`, `xs.push(v)`, `o.items.sort(cmp)`) lowers IN PLACE when
// the receiver is a place the native code can write: an access chain rooted at a name (`xs`, `o.items`, `rows[i]`).
// The web changes the one array every holder shares; a copying lowering (`Array(xs.reversed())`) is right only for a
// receiver no one else holds (`[...xs].reverse()`, `s.split('').reverse()`), and as a statement it did nothing at all
// (#5160). Who else holds the receiver is `value-alias.ts`'s question: it names every write it cannot prove reaches
// the only copy, these included (`write-sites.ts`).
//
// What each call gives back is the web's as well (#5150): `push` / `unshift` the new length, `pop` / `shift` the
// removed element (or `undefined`), `reverse` / `sort` / `fill` the array itself.

import type { ExprIR } from './types'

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

/**
 * Marks every in-place method call in a component-body constant's initialiser (`const r = xs.reverse()` at component
 * level) as not lowering in place, and returns one warning per call. Natively a component body's constants are
 * re-evaluated on every render and bound immutably, so the write would repeat per render and does not build; the call
 * keeps its copying form and is named.
 */
export function componentConstInPlaceWarnings(
  component: string,
  constName: string,
  init: ExprIR,
  forEach: (e: ExprIR, visit: (n: ExprIR) => void) => void,
): string[] {
  const out: string[] = []
  forEach(init, (n) => {
    if (n.kind !== 'call' || n.callee.kind !== 'member' || !IN_PLACE_METHODS.has(n.callee.property)) return
    let root: ExprIR = n.callee.object
    while (root.kind === 'member' || root.kind === 'index' || root.kind === 'paren') root = root.kind === 'paren' ? root.inner : root.object
    if (root.kind !== 'identifier') return
    n.notInPlace = true
    out.push(
      `Component ${component}: \`.${n.callee.property}(…)\` on \`${root.name}\` in the initialiser of \`${constName}\` ` +
        `changes the array in place on the web once, but a component body's constants are re-evaluated on every ` +
        `native render, so it does not lower in place. Do it in onMount or a handler, or copy first ` +
        `(\`[...${root.name}].${n.callee.property}(…)\`).`,
    )
  })

  return out
}

/**
 * Marks every in-place method call in a function body whose receiver IS one of the function's array parameters (and
 * not a local of the same name) as not lowering in place. A parameter is a `let` on Swift and a read-only `List` on
 * Kotlin, and natively a copy of the caller's array, so the write could not reach the caller anyway: the call keeps
 * its copying form (a value position still gives the web's result), and `value-alias.ts` names the write the caller
 * does not see. A FIELD of a parameter (`o.items.push(x)`) is not marked: a Kotlin data class is shared as on the web,
 * so assigning its `List` field reaches the caller.
 */
export function markParameterInPlaceCalls(body: unknown, params: ReadonlySet<string>, locals: ReadonlySet<string>): void {
  if (params.size === 0) return
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const n of node) visit(n)
      return
    }
    if (node === null || typeof node !== 'object') return
    const n = node as ExprIR
    if (n.kind === 'call' && n.callee.kind === 'member' && IN_PLACE_METHODS.has(n.callee.property)) {
      let receiver: ExprIR = n.callee.object
      while (receiver.kind === 'paren') receiver = receiver.inner
      if (receiver.kind === 'identifier' && params.has(receiver.name) && !locals.has(receiver.name)) n.notInPlace = true
    }
    for (const value of Object.values(node)) visit(value)
  }
  visit(body)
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
 * Whether the call may lower in place, before its receiver is looked at: `'skip'` leaves it to the method arms (not an
 * in-place method, marked `notInPlace`, or a receiver of another kind), and a string is the warning for an optional
 * receiver (`t?.reverse()`), which keeps the copying path. `pop` / `shift` / `unshift` there are named by
 * unlowered-props, so they get no second warning (`''`).
 */
export function inPlaceGate(c: InPlaceCall, target: 'Swift' | 'Kotlin', describe: (e: ExprIR) => string): 'go' | 'skip' | string {
  const { e, prop, recvKind } = c
  if (e.callee.kind !== 'member' || !IN_PLACE_METHODS.has(prop) || e.notInPlace === true) return 'skip'
  if (e.callee.optional === true || e.optional === true) {
    const named = prop === 'reverse' || prop === 'sort' || prop === 'fill'

    return named ? inPlaceReceiverWarning(prop, describe(e.callee.object), target, 'it is optional (`?.`)') : ''
  }
  const addsUnknown = recvKind === undefined && (prop === 'push' || prop === 'unshift')

  return recvKind === 'array' || addsUnknown ? 'go' : 'skip'
}

/** The comparator of `xs.sort(cmp)` when it is a two-parameter expression-bodied arrow, the shape that lowers. */
export function sortComparator(e: Extract<ExprIR, { kind: 'call' }>): Extract<ExprIR, { kind: 'arrow' }> | undefined {
  const cmp = e.args[0]
  if (e.args.length !== 1 || cmp?.kind !== 'arrow' || cmp.params.length !== 2 || (cmp.stmts?.length ?? 0) > 0) return undefined

  return cmp
}

/** A `forEach` callback's expression body is discarded (`xs.forEach((v) => out.push(v))`): record it in `discarded`. */
export function markForEachBodyDiscarded(e: Extract<ExprIR, { kind: 'call' }>, discarded: WeakSet<ExprIR>): void {
  const cb = e.args[0]
  if (e.callee.kind !== 'member' || e.callee.property !== 'forEach' || cb?.kind !== 'arrow' || cb.stmts !== undefined) return
  let body = cb.body
  while (body.kind === 'paren') body = body.inner
  discarded.add(body)
}
