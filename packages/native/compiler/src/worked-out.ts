// What an expression comes to when the source gives a part of it: `undefined ?? row.name` is `row.name`.
//
// A function of the file that makes options or columns is read when the app is built, with its arguments written into it
// (written-calls.ts). A parameter without an argument is `undefined` there, and neither Swift nor Kotlin takes
// `nil ?? x`, `nil == nil` or `if nil`. So what is decided is worked out, and only the rest is emitted.

import { bindingOf } from './binding'
import { cloneIr, irSideTable } from './source-location'
import type { ExprIR, StatementIR } from './types'

type Of<K extends ExprIR['kind']> = Extract<ExprIR, { kind: K }>

/** What a call of an arrow comes to where it stands, the call itself when it has to stay one. */
export type CallResult = (call: Of<'call'>, isInFunction: boolean) => ExprIR

const ARITHMETIC: Partial<Record<Of<'binary'>['op'], (a: number, b: number) => number>> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '%': (a, b) => a % b,
}
const ORDER: Partial<Record<Of<'comparison'>['op'], (a: number, b: number) => boolean>> = {
  '<': (a, b) => a < b,
  '>': (a, b) => a > b,
  '<=': (a, b) => a <= b,
  '>=': (a, b) => a >= b,
}

/** Object literals that lost an entry in the parse: a key known only at run time, a getter, a number. */
const partial = irSideTable(new WeakSet<object>())

export function recordPartial(literal: object): void {
  partial.add(literal)
}

export const isPartial = (literal: object): boolean => partial.has(literal)

const literal = (value: Of<'literal'>['value']): ExprIR => ({ kind: 'literal', value })
const isUndefined = (e: ExprIR): boolean => e.kind === 'literal' && e.undefined === true
const inner = (e: ExprIR): ExprIR => (e.kind === 'paren' ? inner(e.inner) : e)

/** Whether `e` is an object of its own: never absent, and true. */
function isObject(e: ExprIR): boolean {
  const binding = e.kind === 'identifier' ? bindingOf(e) : undefined

  return e.kind === 'arrow' || e.kind === 'object' || e.kind === 'array' || (binding?.kind === 'app' && binding.is === 'function')
}

/** Whether `e` counts as true, where the source says it. */
function truthOf(e: ExprIR): boolean | undefined {
  const value = inner(e)
  if (value.kind === 'literal') return Boolean(value.value)

  return isObject(value) ? true : undefined
}

/** Whether `e` is neither `undefined` nor `null`, where the source says it. */
const isPresent = (e: ExprIR): boolean => (e.kind === 'literal' ? e.value !== null : e.kind === 'template' || isObject(e))

/** Whether `a` and `b` are equal, where the source says it. */
function areEqual(a: ExprIR, b: ExprIR, isStrict: boolean): boolean | undefined {
  if (a.kind === 'literal' && b.kind === 'literal') return a.value === b.value && (!isStrict || a.undefined === b.undefined)
  const [known, other] = a.kind === 'literal' ? [a, b] : [b, a]

  return known.kind === 'literal' && known.value === null && isPresent(other) ? false : undefined
}

/** `undefined` in a text: what JavaScript writes for it. */
const asText = (e: ExprIR): ExprIR => (isUndefined(inner(e)) ? literal('undefined') : e)

function logicalResult(e: Of<'logical'>): ExprIR {
  const left = inner(e.left)
  if (e.op === '??') return left.kind === 'literal' && left.value === null ? e.right : isPresent(left) ? left : e
  const truth = truthOf(left)
  if (truth === undefined) return e

  return truth === (e.op === '&&') ? e.right : left
}

function comparisonResult(e: Of<'comparison'>): ExprIR {
  const [left, right] = [inner(e.left), inner(e.right)]
  if (e.op === '==' || e.op === '!=') {
    const equal = areEqual(left, right, e.strict === true)

    return equal === undefined ? e : literal(equal === (e.op === '=='))
  }
  const areNumbers = left.kind === 'literal' && right.kind === 'literal' && typeof left.value === 'number' && typeof right.value === 'number'
  const result = areNumbers ? ORDER[e.op]?.(left.value as number, right.value as number) : undefined

  return result === undefined ? e : literal(result)
}

function unaryResult(e: Of<'unary'>): ExprIR {
  const argument = inner(e.argument)
  if (e.op === 'non-null') return isPresent(argument) ? argument : e
  if (e.op === 'typeof' && argument.kind === 'literal') return literal(argument.undefined === true ? 'undefined' : typeof argument.value)
  const truth = e.op === '!' ? truthOf(argument) : undefined

  return truth === undefined ? e : literal(!truth)
}

function binaryResult(e: Of<'binary'>): ExprIR {
  const [left, right] = [inner(e.left), inner(e.right)]
  if (e.op === '+' && (isUndefined(left) || isUndefined(right))) return { ...e, left: asText(e.left), right: asText(e.right) }
  if (left.kind !== 'literal' || right.kind !== 'literal') return e
  if (e.op === '+' && typeof left.value === 'string' && typeof right.value === 'string') return literal(left.value + right.value)
  if (typeof left.value !== 'number' || typeof right.value !== 'number') return e
  const value = ARITHMETIC[e.op]?.(left.value, right.value)
  if (value === undefined || !Number.isFinite(value)) return e

  return { kind: 'literal', value, ...(left.float === true || right.float === true ? { float: true } : {}) }
}

/** A member of a value that is absent ends its chain: `undefined?.trim().length`. One of an object in the source is its field. */
function memberResult(e: Of<'member'>): ExprIR {
  const object = inner(e.object)
  if (isUndefined(object)) return object
  if (e.optional === true && isPresent(object)) delete e.optional
  if (object.kind !== 'object' || object.spreads !== undefined || partial.has(object)) return e
  const field = object.fields.findLast((f) => f.name === e.property)

  return field === undefined ? { kind: 'literal', value: null, undefined: true } : field.value.kind === 'call' ? e : cloneIr(field.value)
}

function callOf(e: Of<'call'>, callResult: CallResult, isInFunction: boolean): ExprIR {
  const callee = inner(e.callee)
  if (isUndefined(callee)) return callee
  if (e.optional === true && isPresent(callee)) delete e.optional
  const [only] = e.args
  const isText = callee.kind === 'identifier' && callee.name === 'String' && bindingOf(callee)?.kind === 'free'
  if (isText && only?.kind === 'literal' && typeof only.value !== 'number') return literal(only.undefined === true ? 'undefined' : String(only.value))
  if (callee.kind !== 'arrow') return e
  e.callee = callee
  const result = callResult(e, isInFunction)

  return result === e ? e : workedOut(result, callResult, isInFunction)
}

/** What `e` comes to, once its parts are worked out. */
function resultOf(e: ExprIR, callResult: CallResult, isInFunction: boolean): ExprIR {
  if (e.kind === 'paren') return e.inner.kind === 'literal' ? e.inner : e
  if (e.kind === 'logical') return logicalResult(e)
  if (e.kind === 'comparison') return comparisonResult(e)
  if (e.kind === 'unary') return unaryResult(e)
  if (e.kind === 'binary') return binaryResult(e)
  if (e.kind === 'member') return memberResult(e)
  if (e.kind === 'template') return e.exprs.some((x) => isUndefined(inner(x))) ? { ...e, exprs: e.exprs.map(asText) } : e
  if (e.kind === 'call') return callOf(e, callResult, isInFunction)
  const truth = e.kind === 'ternary' ? truthOf(e.cond) : undefined

  return e.kind !== 'ternary' || truth === undefined ? e : truth ? e.then : e.otherwise
}

const isStatement = (node: unknown): node is StatementIR => node !== null && typeof node === 'object' && (node as StatementIR).kind === 'if'

/** The statements that run: of an `if` that the source decides only the branch it takes, and nothing behind a `return`. */
function running(stmts: readonly StatementIR[]): StatementIR[] {
  const out: StatementIR[] = []
  for (const s of stmts) {
    const truth = s.kind === 'if' ? truthOf(s.cond) : undefined
    const taken = s.kind !== 'if' || truth === undefined ? [s] : truth ? s.then : (s.elseBody ?? [])
    const last = taken.at(-1)
    // A name that the branch declares stays in a block of its own, unless nothing comes after it.
    const isInTheWay = last?.kind !== 'return' && taken.some((t) => t !== s && (t.kind === 'let' || t.kind === 'declare'))
    out.push(...(isInTheWay ? [{ ...(s as Extract<StatementIR, { kind: 'if' }>), cond: literal(truth === true) }] : taken))
    if (out.at(-1)?.kind === 'return') break
  }

  return out
}

/** `node` with everything in it worked out, in place: the nodes keep what the compiler knows of them. */
export function workedOut<T>(node: T, callResult: CallResult, isInFunction = false): T {
  if (node === null || typeof node !== 'object') return node
  const parts = node as Record<string, unknown>
  const { kind, callee } = parts as { kind?: string; callee?: { kind?: string } }
  for (const [key, part] of Object.entries(parts)) {
    // What an arrow that is called where it stands does, the place itself does.
    if (kind === 'call' && part === callee && callee?.kind === 'arrow') {
      const arrow = callee as Of<'arrow'>
      arrow.body = workedOut(arrow.body, callResult, isInFunction)
      if (arrow.stmts !== undefined) arrow.stmts = workedOut(arrow.stmts, callResult, isInFunction)
      continue
    }
    const result = workedOut(part, callResult, isInFunction || kind === 'arrow')
    if (result !== part) parts[key] = result
  }
  if (!Array.isArray(node)) return resultOf(node as unknown as ExprIR, callResult, isInFunction) as unknown as T
  if (node.some(isStatement)) node.splice(0, node.length, ...running(node as StatementIR[]))

  return node
}
