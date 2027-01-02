// What an expression comes to when the source gives a part of it: `undefined ?? row.name` is `row.name`.
//
// A function of the file that makes options or columns is read when the app is built, with its arguments written into it
// (written-calls.ts). A parameter without an argument is `undefined` there, and neither Swift nor Kotlin takes
// `nil ?? x`, `nil == nil` or `if nil`. So what is decided is worked out, and only the rest is emitted.

import { bindingOf } from './binding'
import { walkScoped } from './scope-resolve'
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

/** A value that is not given: `undefined`. */
export const nothing = (): ExprIR => ({ kind: 'literal', value: null, undefined: true })

const isUndefined = (e: ExprIR): boolean => e.kind === 'literal' && e.undefined === true
const inner = (e: ExprIR): ExprIR => (e.kind === 'paren' ? inner(e.inner) : e)
const isNegative = (e: ExprIR): boolean => e.kind === 'literal' && typeof e.value === 'number' && e.value < 0

/** Names of functions, signals and computeds that a component declares: what such a name is bound to says only that it is a local one. */
const functionNames = irSideTable(new WeakSet<object>())

export function recordFunctionName(name: object): void {
  functionNames.add(name)
}

/** Whether `e` is the name of a function that the app declares: in a file, or in the component that reads the value. */
export function isFunctionName(e: ExprIR): boolean {
  const binding = bindingOf(e)

  return e.kind === 'identifier' && ((binding?.kind === 'app' && binding.is === 'function') || functionNames.has(e))
}

/** What no operator and no method beside it takes a part of. */
const WHOLE = new Set<ExprIR['kind']>(['literal', 'identifier', 'member', 'index', 'call', 'template', 'array', 'object', 'arrow', 'paren', 'jsx-element', 'jsx-fragment'])

/** `e` as it can stand in the place of a name: `(row.name + '!')`. */
export const grouped = (e: ExprIR): ExprIR => (WHOLE.has(e.kind) && !isNegative(e) ? e : { kind: 'paren', inner: e })

/** The methods of texts, numbers and lists that only compute. */
const COMPUTING_METHODS = new Set([
  ...['at', 'charAt', 'charCodeAt', 'codePointAt', 'concat', 'endsWith', 'includes', 'indexOf', 'join', 'lastIndexOf', 'localeCompare', 'normalize', 'padEnd', 'padStart', 'repeat', 'replace', 'replaceAll', 'slice'],
  ...['split', 'startsWith', 'substring', 'toFixed', 'toLocaleLowerCase', 'toLocaleString', 'toLocaleUpperCase', 'toLowerCase', 'toPrecision', 'toString', 'toUpperCase', 'trim', 'trimEnd', 'trimStart'],
  ...['flat', 'toReversed'],
])

/** The methods of lists that only do what the function does that they get. */
const CALLING_METHODS = new Set(['every', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'flatMap', 'map', 'reduce', 'some', 'toSorted'])
const COMPUTING_FUNCTIONS = new Set(['String', 'Number', 'Boolean', 'parseInt', 'parseFloat', 'isNaN', 'isFinite'])

const isComputingFunction = (e: ExprIR): boolean => e.kind === 'identifier' && COMPUTING_FUNCTIONS.has(e.name) && bindingOf(e)?.kind === 'free'

/** Whether a call only computes, as far as its name says it: `tick()`, `next.value()` and `Math.random()` can do more. */
function isComputing({ callee, args }: Of<'call'>): boolean {
  const called = inner(callee)
  if (called.kind !== 'member') return isComputingFunction(called)
  if (called.object.kind === 'identifier' && called.object.name === 'Math' && bindingOf(called.object)?.kind === 'free') return called.property !== 'random'
  const [given] = args
  if (CALLING_METHODS.has(called.property)) return given?.kind === 'arrow' ? given.stmts === undefined && isSteady(given.body) : given !== undefined && isComputingFunction(given)

  return COMPUTING_METHODS.has(called.property) && !args.some((a) => a.kind === 'arrow' || isFunctionName(a))
}

const DOES_MORE = new Set<ExprIR['kind']>(['update', 'await', 'ext-expr', 'new-collection'])

/** Whether `e` gives the same however often it is read, and leaves everything as it is. */
export function isSteady(e: ExprIR): boolean {
  let isSame = true
  walkScoped(e, [], (x) => {
    isSame &&= !DOES_MORE.has(x.kind) && (x.kind !== 'call' || isComputing(x))

    // What a function does happens where it is called.
    return !isSame || x.kind === 'arrow'
  })

  return isSame
}

/** Whether `e` is an object of its own: never absent, and true. */
const isObject = (e: ExprIR): boolean => e.kind === 'arrow' || e.kind === 'object' || e.kind === 'array' || isFunctionName(e)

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

/** Whether `of` is absent, which ends the chain that `e` is a part of: `undefined?.trim().length`, `null?.label`. */
const endsChain = (e: { readonly optional?: boolean }, of: ExprIR): boolean => isUndefined(of) || (e.optional === true && of.kind === 'literal' && of.value === null)

/** A member of an object in the source is its field. */
function memberResult(e: Of<'member'>): ExprIR {
  const object = inner(e.object)
  if (endsChain(e, object)) return nothing()
  if (e.optional === true && isPresent(object)) delete e.optional
  if (object.kind !== 'object' || object.spreads !== undefined || partial.has(object) || !isSteady(object)) return e
  const field = object.fields.findLast((f) => f.name === e.property)

  return field === undefined ? nothing() : grouped(cloneIr(field.value))
}

function callOf(e: Of<'call'>, callResult: CallResult, isInFunction: boolean): ExprIR {
  const callee = inner(e.callee)
  if (endsChain(e, callee)) return nothing()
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
  if (e.kind === 'paren') return e.inner.kind === 'literal' && !isNegative(e.inner) ? e.inner : e
  if (e.kind === 'logical') return logicalResult(e)
  if (e.kind === 'comparison') return comparisonResult(e)
  if (e.kind === 'unary') return unaryResult(e)
  if (e.kind === 'binary') return binaryResult(e)
  if (e.kind === 'member') return memberResult(e)
  if (e.kind === 'index') return endsChain(e, inner(e.object)) ? nothing() : e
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
