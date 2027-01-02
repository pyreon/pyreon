// A value that is ALWAYS absent: the result of a helper whose every return is `null` / `undefined` (#5152, #5253).
//
// Natively such a helper returns an optional of no value (Swift `Never?`, Kotlin `Nothing?`), typed with the nils its
// returns can give. Every read that does not ask WHICH nil it is lowers as for any absent value (`??`, `== null`,
// truthiness, `!`, an optional parameter or prop, a JSX child, a `join` element). A read that asks (its text, `===` a
// nil literal, `typeof`) is answered from the static kinds when there is one: an `undefined`-only helper prints
// "undefined" and is `=== undefined`. When the helper can return both, native has one nil and cannot say which the web
// held, so such a read is a compile error naming the helper and the read, never a value that differs (#5310).
import { returnedValues } from './infer-type'
import type { NilKind } from './nil-kind'
import { thrownIn } from './source-location'
import type { ExprIR, TypeIR } from './types'
import { describeAccess } from './value-alias'

/** The kind of nil a value of type `t` always is, or undefined when it can hold a value. */
export function nilOnlyKind(t: TypeIR): NilKind | undefined {
  if (t.kind === 'undefined') return 'undefined'
  if (t.kind === 'null') return 'null'
  if (t.kind !== 'union' || t.branches.length === 0) return undefined
  if (!t.branches.every((b) => b.kind === 'null' || b.kind === 'undefined')) return undefined
  const undef = t.branches.some((b) => b.kind === 'undefined')
  const nul = t.branches.some((b) => b.kind === 'null')

  return undef && nul ? 'either' : undef ? 'undefined' : 'null'
}

/** Record that `t` is the return type of the nil-only helper `name`, so a refused read can name it. */
export function markNilOnlyHelperType(t: TypeIR, name: string): void {
  if (t.kind === 'union') t.nilHelper = name
}

/**
 * The nils a value of type `t` can be. The `undefined` a `?` adds to a property whose declared type already admits
 * `null` does not count: such a property is one native nil, read as its `null` (optional-text.ts).
 */
export function nilKindsOf(t: TypeIR): { readonly null: boolean; readonly undefined: boolean } {
  if (t.kind === 'undefined') return { null: false, undefined: true }
  if (t.kind === 'null') return { null: true, undefined: false }
  if (t.kind !== 'union') return { null: false, undefined: false }
  const nul = t.branches.some((b) => b.kind === 'null')

  return { null: nul, undefined: t.branches.some((b) => b.kind === 'undefined' && !(nul && b.optionalMember === true)) }
}

/** `t` with the nils of `kinds` added (`T` → `T | null`). */
export function withNils(t: TypeIR, kinds: { readonly null: boolean; readonly undefined: boolean }): TypeIR {
  if (!kinds.null && !kinds.undefined) return t
  const branches: TypeIR[] = t.kind === 'union' ? [...t.branches] : [t]
  for (const kind of ['null', 'undefined'] as const) if (kinds[kind] && !branches.some((b) => b.kind === kind)) branches.push({ kind })

  return { kind: 'union', branches }
}

/** Whether a value of type `t` may be `null` and may be `undefined`: natively one nil, which cannot say which. */
function admitsEitherNil(t: TypeIR): boolean {
  const k = nilKindsOf(t)

  return k.null && k.undefined
}

/** How a refusal names `expr` of type `t`: by the nil-only helper it came from, or by what its type admits. */
function describeEitherNil(expr: ExprIR, t: TypeIR): string {
  const helper = t.kind === 'union' ? t.nilHelper : undefined
  if (helper !== undefined) return `\`${describeAccess(expr)}\` (the result of \`${helper}\`, which returns both \`null\` and \`undefined\`)`
  if (nilOnlyKind(t) === 'either') return `\`${describeAccess(expr)}\` (always \`null\` or \`undefined\`, either one)`

  return `\`${describeAccess(expr)}\` (its type admits both \`null\` and \`undefined\`)`
}

/**
 * Throws when `expr` (of type `t`) may hold `null` and may hold `undefined` and `read` asks which. `read` says what
 * the source does with it (`its text`, `typeof`). The kind travels with the TYPE: a nil-only helper's result keeps
 * both nils through a ternary, `??`, `||`, a local, a return or a parameter typed with both, so every such value is
 * refused here, not only the helper's own call.
 */
export function refuseEitherNilRead(expr: ExprIR, t: TypeIR, read: string): void {
  if (!admitsEitherNil(t)) return
  const helper = t.kind === 'union' ? t.nilHelper : undefined
  throw thrownIn(
    expr,
    new Error(
      `[Pyreon] ${describeEitherNil(expr, t)} is read as ${read}, which on the web depends on WHICH nil it is. Natively there is one nil, so this read cannot give the web's answer on iOS or Android (#5310). ` +
        `Give it one kind of nil (return only \`null\` or only \`undefined\` from ${helper !== undefined ? `\`${helper}\`` : 'what it comes from'}, and type it so), or read it without asking which (\`?? fallback\`, \`== null\`, a truthiness test).`,
    ),
  )
}

const unparen = (x: ExprIR): ExprIR => (x.kind === 'paren' ? unparen(x.inner) : x)

const nilLiteralKind = (x: ExprIR): 'null' | 'undefined' | undefined => {
  x = unparen(x)
  if (x.kind !== 'literal' || x.value !== null) return undefined

  return x.undefined === true ? 'undefined' : 'null'
}

/**
 * The nils `x` can be when it is compared: a nil literal's own, else its type's. An absent `a?: T | null` counts as
 * `undefined` here: its text is read as `null`, but `p.a === null` is false on the web when `a` is absent.
 */
function nilKindsOfExpr(x: ExprIR, infer: (x: ExprIR) => TypeIR): { readonly null: boolean; readonly undefined: boolean } {
  const lit = nilLiteralKind(x)
  if (lit !== undefined) return { null: lit === 'null', undefined: lit === 'undefined' }
  const t = infer(x)

  return { null: nilKindsOf(t).null, undefined: t.kind === 'undefined' || (t.kind === 'union' && t.branches.some((b) => b.kind === 'undefined')) }
}

/**
 * Throws when a strict comparison of `left` and `right` (`===`, `includes`, `indexOf`) may compare a `null` with an
 * `undefined`: false on the web, true natively, where both are the one nil.
 */
function refuseNilKindMix(left: ExprIR, right: ExprIR, infer: (x: ExprIR) => TypeIR, read: string): void {
  const l = nilKindsOfExpr(left, infer)
  const r = nilKindsOfExpr(right, infer)
  if (!((l.null && r.undefined) || (l.undefined && r.null))) return
  const side = (x: ExprIR, k: { readonly null: boolean; readonly undefined: boolean }): string => {
    if (nilLiteralKind(x) !== undefined) return `\`${nilLiteralKind(x)}\``
    const t = infer(x)
    if (k.null && k.undefined) return describeEitherNil(x, t)

    return `\`${describeAccess(x)}\` (may be ${k.null ? '`null`' : '`undefined`'})`
  }
  throw thrownIn(
    left,
    new Error(
      `[Pyreon] ${read} compares ${side(left, l)} with ${side(right, r)}. On the web a \`null\` is not strictly equal to an \`undefined\`; natively both are the one nil, so the answer would differ on iOS and Android (#5310). ` +
        'Compare loosely (`== null` is true for both nils on every target), or give both sides the same kind of nil.',
    ),
  )
}

/**
 * For a strict comparison of an always-nil value against a nil literal (`maybe(1) === null`): whether the web's answer
 * is the same as `== nil` (the kinds match) — the emit then flips the operator so the call still runs and the answer
 * is the web's. Undefined when the comparison is not of this shape. Throws for any strict comparison that may compare
 * a `null` with an `undefined` (`refuseNilKindMix`).
 */
export function strictNilComparison(
  e: { op: string; strict?: true; left: ExprIR; right: ExprIR },
  infer: (x: ExprIR) => TypeIR,
): { value: ExprIR; sameKind: boolean } | undefined {
  if (e.strict !== true || (e.op !== '==' && e.op !== '!=')) return undefined
  const pair =
    nilLiteralKind(e.right) !== undefined
      ? ([e.left, nilLiteralKind(e.right)!] as const)
      : nilLiteralKind(e.left) !== undefined
        ? ([e.right, nilLiteralKind(e.left)!] as const)
        : undefined
  const kind = pair === undefined ? undefined : nilOnlyKind(infer(pair[0]))
  if (pair !== undefined && (kind === 'null' || kind === 'undefined')) return { value: pair[0], sameKind: kind === pair[1] }
  refuseNilKindMix(e.left, e.right, infer, `\`${e.op === '==' ? '===' : '!=='}\``)

  return undefined
}

/**
 * `cond` as the test of one value against a nil literal (`x === null`, `undefined != x`): the value, and whether the
 * test holds when it is present. Undefined for any other condition. Every reader that writes such a test itself (a
 * narrowing, a guard, a coalesce) asks here, so a strict test that depends on WHICH nil the value holds is refused in
 * a condition as it is in a value (`refuseNilKindMix`). A strict test of an always-nil value is a constant, which
 * {@link strictNilComparison} answers.
 */
export function nilComparison(cond: ExprIR, infer: (x: ExprIR) => TypeIR): { subject: ExprIR; present: boolean } | undefined {
  const c = unparen(cond)
  if (c.kind !== 'comparison' || (c.op !== '==' && c.op !== '!=')) return undefined
  const left = nilLiteralKind(c.left) !== undefined
  if (left === (nilLiteralKind(c.right) !== undefined)) return undefined
  if (c.strict === true && strictNilComparison(c, infer) !== undefined) return undefined

  return { subject: unparen(left ? c.right : c.left), present: c.op === '!=' }
}

/** Whether the call of this callee reads a value that stays the same within one expression (`count()`, `q.error()`). */
type ReadsOneValue = (callee: ExprIR) => boolean

/** Whether reading `e` twice is one read: a name, such a call, or a member of one. Any other call may give another value each time. */
function readsAlike(e: ExprIR, isRead: ReadsOneValue): boolean {
  const x = unparen(e)
  if (x.kind === 'call') return x.args.length === 0 && isRead(x.callee)

  return x.kind === 'identifier' || (x.kind === 'member' && readsAlike(x.object, isRead))
}

/** The value a strict comparison `x === null` / `x !== undefined` tests, with the nil it names. */
function strictNilOperand(e: ExprIR, op: '==' | '!='): { subject: ExprIR; nil: 'null' | 'undefined' } | undefined {
  const c = unparen(e)
  if (c.kind !== 'comparison' || c.strict !== true || c.op !== op) return undefined
  const right = nilLiteralKind(c.right)
  const nil = right ?? nilLiteralKind(c.left)

  return nil === undefined ? undefined : { subject: unparen(right === undefined ? c.right : c.left), nil }
}

/** Whether `e` only reads values that stay the same (names, signals, literals), so it does not matter if it runs. */
function onlyReads(e: ExprIR, isRead: ReadsOneValue): boolean {
  const x = unparen(e)
  if (x.kind === 'comparison' || x.kind === 'logical') return onlyReads(x.left, isRead) && onlyReads(x.right, isRead)
  if (x.kind === 'unary') return onlyReads(x.argument, isRead)

  return x.kind === 'literal' || readsAlike(x, isRead)
}

/**
 * `left op right` where both sides together ask for either nil of one value: `x === null || x === undefined` is
 * `x == null`, `x !== undefined && x !== null` is `x != null`. That does not ask which nil it is, so it lowers as the
 * loose test. The first of the two may stand anywhere in the chain (`x === null || a || x === undefined`) when what is
 * between them only reads. `isRead` knows the calls whose two reads are one value.
 */
export function eitherNilTest(op: '&&' | '||', left: ExprIR, right: ExprIR, isRead: ReadsOneValue): ExprIR | undefined {
  const test = op === '||' ? '==' : '!='
  const last = strictNilOperand(right, test)
  if (last === undefined || !readsAlike(last.subject, isRead)) return undefined
  const loosened = (e: ExprIR): ExprIR | undefined => {
    const first = strictNilOperand(e, test)
    if (first !== undefined && first.nil !== last.nil && describeAccess(first.subject) === describeAccess(last.subject) && readsAlike(first.subject, isRead)) return { kind: 'comparison', op: test, left: first.subject, right: { kind: 'literal', value: null } }
    const chain = unparen(e)
    if (chain.kind !== 'logical' || chain.op !== op) return undefined
    const end = loosened(chain.right)
    if (end !== undefined) return { ...chain, right: end }
    const start = onlyReads(chain.right, isRead) ? loosened(chain.left) : undefined

    return start && { ...chain, left: start }
  }

  return loosened(left)
}

function refuseSignOnNonNumber(e: Extract<ExprIR, { kind: 'unary' }>, infer: (x: ExprIR) => TypeIR): void {
  if (e.op !== '-' && e.op !== '+') return
  const t = infer(e.argument)
  const arg = unparen(e.argument)
  const what =
    nilLiteralKind(arg) !== undefined || nilOnlyKind(t) !== undefined || admitsEitherNil(t)
      ? 'a value that may be a nil of either kind or is always one (`null` gives 0, `undefined` gives NaN)'
      : t.kind === 'boolean'
        ? 'a boolean (`true` gives 1, `false` 0)'
        : t.kind === 'array' || arg.kind === 'array'
          ? 'an array'
          : undefined
  if (what === undefined) return
  throw thrownIn(
    e,
    new Error(
      `[Pyreon] \`${e.op}${describeAccess(e.argument)}\` turns ${what} into a number, which no native number type does. Write the number it stands for (or a ternary that picks it), so iOS and Android give the web's value.`,
    ),
  )
}

function refuseNumberOfNil(arg: ExprIR, infer: (x: ExprIR) => TypeIR): void {
  const t = infer(arg)
  if (nilOnlyKind(t) === undefined && !admitsEitherNil(t)) return
  throw thrownIn(
    arg,
    new Error(
      `[Pyreon] \`Number(${describeAccess(arg)})\` reads a value that is always a nil or may be either kind of nil: the web gives 0 for \`null\` and NaN for \`undefined\`, which a native nil cannot say. Write the number it stands for, or read it with \`?? fallback\` first.`,
    ),
  )
}

function refuseStringifiedUndefined(arg: ExprIR, infer: (x: ExprIR) => TypeIR): void {
  if (!nilKindsOf(infer(arg)).undefined) return
  throw thrownIn(
    arg,
    new Error(
      `[Pyreon] \`JSON.stringify(${describeAccess(arg)})\` may be given \`undefined\`, for which the web returns \`undefined\` (not the string "null"). Natively it is the text of one nil. Stringify a value that is never \`undefined\` (\`x ?? null\`), so every target gives the same text.`,
    ),
  )
}

function refuseNilSearch(e: Extract<ExprIR, { kind: 'call' }>, infer: (x: ExprIR) => TypeIR): void {
  const c = e.callee
  if (c.kind !== 'member' || !['includes', 'indexOf', 'lastIndexOf'].includes(c.property) || e.args.length === 0) return
  const recv = infer(c.object)
  if (recv.kind !== 'array') return
  // The array's elements against the searched value: SameValueZero / strict equality on the web.
  const el = nilKindsOf(recv.element)
  const arg = nilKindsOfExpr(e.args[0]!, infer)
  if (!((el.null && arg.undefined) || (el.undefined && arg.null))) return
  const spell = (k: { readonly null: boolean; readonly undefined: boolean }): string =>
    [k.null ? '`null`' : '', k.undefined ? '`undefined`' : ''].filter((x) => x !== '').join(' or ')
  throw thrownIn(
    e,
    new Error(
      `[Pyreon] \`${describeAccess(c.object)}.${c.property}(${describeAccess(e.args[0]!)})\` searches elements that may be ${spell(el)} for a value that may be ${spell(arg)}. On the web a \`null\` is not equal to an \`undefined\` here; natively both are the one nil, so the answer would differ on iOS and Android (#5310). ` +
        'Search with a callback that compares loosely (`xs.some((x) => x == null)`), or give the elements and the value the same kind of nil.',
    ),
  )
}

/**
 * The reads whose web answer depends on which nil a value holds, outside text, `typeof` and `===` (which their own
 * lowerings check): a strict search of an array for a nil (`includes`, `indexOf`, `lastIndexOf`), a number made from a
 * nil (`Number(x)`, `+x`, `-x`: 0 for `null`, NaN for `undefined`), and `JSON.stringify` of a value that may be
 * `undefined` (the web's result is `undefined`, not a string). Both emitters call this for every expression; it throws
 * a named error for such a read, and also names the unary numbers no native type takes (`-true`, `-[]`).
 */
export function refuseNilKindDependentRead(e: ExprIR, infer: (x: ExprIR) => TypeIR): void {
  if (e.kind === 'unary') refuseSignOnNonNumber(e, infer)
  else if (e.kind === 'json-stringify') refuseStringifiedUndefined(e.arg, infer)
  else if (e.kind === 'call') {
    if (e.callee.kind === 'identifier' && e.callee.name === 'Number' && e.args.length === 1) refuseNumberOfNil(e.args[0]!, infer)
    refuseNilSearch(e, infer)
    refuseNilItem(e, infer)
  }
}

/**
 * Throws for `list.flatMap((n) => { if (n === 1) return undefined; return [n] })`. On the web the nil is an item of the
 * result. Swift would leave it out, and Kotlin does not build it.
 */
function refuseNilItem(e: Extract<ExprIR, { kind: 'call' }>, infer: (x: ExprIR) => TypeIR): void {
  const cb = e.args[0]
  if (e.callee.kind !== 'member' || e.callee.property !== 'flatMap' || cb?.kind !== 'arrow' || cb.stmts === undefined) return
  const kind = returnedValues(cb.stmts).map((x) => (x === undefined ? 'undefined' : nilLiteralKind(x))).find((k) => k !== undefined)
  if (kind === undefined || infer(e.callee.object).kind !== 'array') return
  throw thrownIn(
    cb,
    new Error(`[Pyreon] a callback of \`flatMap\` returns \`${kind}\`. On the web it is an item of the result; iOS and Android take lists only. Return \`[]\` to leave the item out, or \`[${kind}]\` to keep it.`),
  )
}

/**
 * `maybe(1) == null` / `!= null` (loose) over an always-nil value: always `== nil` (`sameKind`). Undefined for any
 * other shape. A strict comparison goes through {@link strictNilComparison} first.
 */
export function looseNilComparison(
  e: { op: string; strict?: true; left: ExprIR; right: ExprIR },
  infer: (x: ExprIR) => TypeIR,
): { value: ExprIR; sameKind: boolean } | undefined {
  if (e.strict === true || (e.op !== '==' && e.op !== '!=')) return undefined
  const isNil = (x: ExprIR): boolean => {
    while (x.kind === 'paren') x = x.inner
    return x.kind === 'literal' && x.value === null
  }
  const value = isNil(e.right) ? e.left : isNil(e.left) ? e.right : undefined
  if (value === undefined || nilOnlyKind(infer(value)) === undefined) return undefined

  return { value, sameKind: true }
}

/**
 * Throws when an always-nil value, or one that may be either nil, is passed into a parameter or prop typed \`unknown\`
 * (or left untyped): the position keeps no type, so a later read cannot know which nil it held, and Kotlin's \`Any\`
 * takes no nil at all. \`where\` names the position (\`the parameter \`v\` of \`show\`\`).
 */
export function refuseNilIntoUntyped(value: ExprIR, valueType: TypeIR, expected: TypeIR | undefined, where: string): void {
  if (expected === undefined || expected.kind !== 'unknown') return
  if (nilOnlyKind(valueType) === undefined && !admitsEitherNil(valueType)) return
  throw thrownIn(
    value,
    new Error(
      `[Pyreon] \`${describeAccess(value)}\` is always a nil (or may be either kind) and is passed into ${where}, which is typed \`unknown\`. Natively that position keeps no nil kind (Kotlin's \`Any\` holds no nil at all), so what it prints or compares to cannot be the web's. Type the position with the nil it takes (\`v: string | null\`), or pass a value.`,
    ),
  )
}
