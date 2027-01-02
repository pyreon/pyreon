// What an expression comes to when the source gives a part of it: `undefined ?? row.name` is `row.name`.
//
// A function of the file that makes options or columns is read when the app is built, with its arguments written into it
// (written-values.ts). A parameter without an argument is `undefined` there, and neither Swift nor Kotlin takes
// `nil ?? x`, `nil == nil` or `if nil`. So what is decided is worked out, and only the rest is emitted.

import type { ExprIR, StatementIR } from './types'

type Literal = Extract<ExprIR, { kind: 'literal' }>

const OPERATIONS: Partial<Record<Extract<ExprIR, { kind: 'binary' }>['op'], (a: number, b: number) => number>> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '%': (a, b) => a % b,
}

const literal = (value: Literal['value']): ExprIR => ({ kind: 'literal', value })
const isUndefined = (e: ExprIR): boolean => e.kind === 'literal' && e.undefined === true
const inner = (e: ExprIR): ExprIR => (e.kind === 'paren' ? inner(e.inner) : e)

/** Whether `e` counts as true, where the source says it. */
function truthOf(e: ExprIR): boolean | undefined {
  const value = inner(e)
  if (value.kind === 'literal') return Boolean(value.value)

  return value.kind === 'arrow' || value.kind === 'object' || value.kind === 'array' ? true : undefined
}

/** Whether `a` and `b` are equal, where the source says it. */
function areEqual(a: ExprIR, b: ExprIR, isStrict: boolean): boolean | undefined {
  if (a.kind === 'literal' && b.kind === 'literal') return a.value === b.value && (!isStrict || a.undefined === b.undefined)
  const [known, other] = a.kind === 'literal' ? [a, b] : [b, a]

  return known.kind === 'literal' && known.value === null && truthOf(other) === true ? false : undefined
}

/** `undefined` in a text: what JavaScript writes for it. */
const asText = (e: ExprIR): ExprIR => (isUndefined(inner(e)) ? literal('undefined') : e)

type Of<K extends ExprIR['kind']> = Extract<ExprIR, { kind: K }>

function logicalResult(e: Of<'logical'>): ExprIR {
  const left = inner(e.left)
  const truth = truthOf(left)
  if (e.op === '??' && left.kind === 'literal' && left.value === null) return e.right
  if (truth === undefined) return e

  return e.op !== '??' && truth === (e.op === '&&') ? e.right : left
}

function comparisonResult(e: Of<'comparison'>): ExprIR {
  if (e.op !== '==' && e.op !== '!=') return e
  const equal = areEqual(inner(e.left), inner(e.right), e.strict === true)

  return equal === undefined ? e : literal(equal === (e.op === '=='))
}

function unaryResult(e: Of<'unary'>): ExprIR {
  if (e.op === 'typeof' && isUndefined(inner(e.argument))) return literal('undefined')
  const truth = e.op === '!' ? truthOf(e.argument) : undefined

  return truth === undefined ? e : literal(!truth)
}

function binaryResult(e: Of<'binary'>): ExprIR {
  const [left, right] = [inner(e.left), inner(e.right)]
  if (e.op === '+' && (isUndefined(left) || isUndefined(right))) return { ...e, left: asText(e.left), right: asText(e.right) }
  if (left.kind !== 'literal' || right.kind !== 'literal') return e
  if (e.op === '+' && typeof left.value === 'string' && typeof right.value === 'string') return literal(left.value + right.value)
  if (typeof left.value !== 'number' || typeof right.value !== 'number') return e
  const value = OPERATIONS[e.op]?.(left.value, right.value)
  if (value === undefined || !Number.isFinite(value)) return e

  return { kind: 'literal', value, ...(left.float === true || right.float === true ? { float: true } : {}) }
}

/** A field of an object that the source gives, when it is a plain value: `{ code: 'x' }.code`. */
function memberResult(e: Of<'member'>): ExprIR {
  const object = inner(e.object)
  if (e.optional === true && isUndefined(object)) return object
  const field = object.kind === 'object' && object.spreads === undefined ? object.fields.findLast((f) => f.name === e.property)?.value : undefined

  return field?.kind === 'literal' ? field : e
}

/** What `e` comes to, once its parts are worked out. */
function resultOf(e: ExprIR): ExprIR {
  if (e.kind === 'paren') return e.inner.kind === 'literal' ? e.inner : e
  if (e.kind === 'logical') return logicalResult(e)
  if (e.kind === 'comparison') return comparisonResult(e)
  if (e.kind === 'unary') return unaryResult(e)
  if (e.kind === 'binary') return binaryResult(e)
  if (e.kind === 'member') return memberResult(e)
  if (e.kind === 'template') return e.exprs.some((x) => isUndefined(inner(x))) ? { ...e, exprs: e.exprs.map(asText) } : e
  if (e.kind === 'call') return e.optional === true && isUndefined(inner(e.callee)) ? inner(e.callee) : e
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
    const isInTheWay = taken.some((t) => t !== s && (t.kind === 'let' || t.kind === 'declare'))
    out.push(...(isInTheWay ? [{ ...(s as Extract<StatementIR, { kind: 'if' }>), cond: literal(truth === true) }] : taken))
    if (out.at(-1)?.kind === 'return') break
  }

  return out
}

/** `node` with everything in it worked out, in place: the nodes keep what the compiler knows of them. */
export function workedOut<T>(node: T): T {
  if (node === null || typeof node !== 'object') return node
  const parts = node as Record<string, unknown>
  for (const [key, part] of Object.entries(parts)) {
    const result = workedOut(part)
    if (result !== part) parts[key] = result
  }
  if (!Array.isArray(node)) return resultOf(node as unknown as ExprIR) as unknown as T
  if (node.some(isStatement)) node.splice(0, node.length, ...running(node as StatementIR[]))

  return node
}
