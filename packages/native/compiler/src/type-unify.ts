import type { ExprIR, TypeIR } from './types'

/**
 * ONE type for several pieces of evidence: every value a function returns, every value written to a local, every
 * value a struct property receives. An inferred type is used only when ALL of its evidence fits it; the first piece
 * alone decided before, so `if (n > 1) return 'a'; return 1` was declared `-> String` around a body that returns an
 * `Int`, and `u = 1; u = 'x'` declared `u` an `Int`. Neither compiles natively, and nothing said so.
 *
 * Values unify when they are the same type, or both numbers (an `Int` beside a `Double` widens to `Double`, as the
 * web's one `number` does), or arrays whose elements unify (an empty literal's unknown element fits any array). A nil
 * (`null` / `undefined`) beside a value makes it optional, keeping the nil that was written. Anything else (an unknown
 * type, two different value types) does not unify: the caller keeps its named warning instead of guessing.
 */
export function unifyTypes(types: readonly TypeIR[]): TypeIR | undefined {
  const first = types[0]
  if (first === undefined) return undefined
  if (first.kind !== 'unknown' && types.every((t) => sameType(t, first))) return first
  const values: TypeIR[] = []
  const nils: TypeIR[] = []
  for (const t of types) split(t, values, nils)
  let value = values[0]
  if (value === undefined) return undefined
  for (const v of values.slice(1)) {
    value = unifyValues(value, v)
    if (value === undefined) return undefined
  }
  if (nils.length === 0) return value
  const nilKinds = [...new Map(nils.map((n) => [n.kind, n])).values()]

  return { kind: 'union', branches: [value, ...nilKinds] }
}

function split(t: TypeIR, values: TypeIR[], nils: TypeIR[]): void {
  if (t.kind === 'union') {
    for (const b of t.branches) split(b, values, nils)
  } else if (t.kind === 'null' || t.kind === 'undefined') {
    nils.push(t.kind === 'undefined' ? { kind: 'undefined' } : t)
  } else {
    values.push(t)
  }
}

function unifyValues(a: TypeIR, b: TypeIR): TypeIR | undefined {
  if (a.kind === 'unknown' || b.kind === 'unknown') return undefined
  if (a.kind === 'number' && b.kind === 'number') {
    if ((a.float === true) === (b.float === true) && (a.date === true) === (b.date === true)) return a

    return a.float === true || b.float === true ? { kind: 'number', float: true } : { kind: 'number' }
  }
  if (a.kind === 'array' && b.kind === 'array') {
    if (a.element.kind === 'unknown') return b
    if (b.element.kind === 'unknown') return a
    const element = unifyTypes([a.element, b.element])

    return element !== undefined ? { kind: 'array', element } : undefined
  }

  return sameType(a, b) ? a : undefined
}

/** Structural equality of two types (every own property, recursively). */
export function sameType(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  if (ka.length !== kb.length) return false

  return ka.every((k) => sameType((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

const PRIMITIVES = new Set(['string', 'number', 'boolean'])

/**
 * THE fit decision, used at every edge a value crosses into a typed slot: a return into the function's type, a write
 * into a local, a property or an element, an argument into a parameter. A value fits when the slot holds it with no
 * conversion the emitters do not make: the same type; an integer LITERAL into a `Double` (the emitters widen
 * literals, not expressions: `return n` beside `return 0.5` is an `Int` expression in a `Double` function); a nil
 * into an optional; an array whose elements fit (an empty literal fits any typed array); a string literal into a
 * string enum (out-of-union values have their own warning). An unknown type fits nothing.
 */
export function fits(valueIn: TypeIR, slotIn: TypeIR, expr?: ExprIR): boolean {
  const value = nativePrimitive(valueIn)
  const slot = nativePrimitive(slotIn)
  let e = expr
  while (e?.kind === 'paren') e = e.inner
  // `[]` infers no element; it is a new empty list of whatever typed array takes it.
  if (e?.kind === 'array' && e.elements.length === 0) {
    const target = slot.kind === 'union' ? slot.branches.find((b) => !isNil(b)) : slot

    return target?.kind === 'array' && fullyKnown(target)
  }
  if (slot.kind === 'union') return fitsUnionSlot(value, slot, e)
  if (value.kind === 'union') return value.branches.every((b) => fits(b, slot))
  if (value.kind === 'unknown' || slot.kind === 'unknown' || !fullyKnown(slot)) return false

  return fitsKnown(value, slot, e)
}

function isNil(t: TypeIR): boolean {
  return t.kind === 'null' || t.kind === 'undefined'
}

/** A value into an optional or a union slot: a nil needs a nil branch, anything else some value branch. */
function fitsUnionSlot(value: TypeIR, slot: Extract<TypeIR, { kind: 'union' }>, e: ExprIR | undefined): boolean {
  if (isNil(value)) return slot.branches.some(isNil)
  if (value.kind === 'union') return value.branches.every((b) => fits(b, slot))

  return slot.branches.some((b) => !isNil(b) && fits(value, b, e))
}

/** Two known, non-union types: numbers by width, arrays by element, a string literal into a string enum. */
function fitsKnown(value: TypeIR, slot: TypeIR, e: ExprIR | undefined): boolean {
  if (value.kind === 'number' && slot.kind === 'number') {
    if (slot.float === true && value.float !== true) return numericLiteralsOnly(e)

    return !(value.float === true && slot.float !== true)
  }
  if (value.kind === 'array' && slot.kind === 'array') {
    const intIntoDouble =
      value.element.kind === 'number' && slot.element.kind === 'number' && slot.element.float === true && value.element.float !== true

    return !intIntoDouble && fits(value.element, slot.element)
  }
  if (value.kind === 'string' && slot.kind === 'typeRef') return e?.kind === 'literal' && typeof e.value === 'string'

  return fullyKnown(value) && sameType(value, slot)
}

/** The native primitive a type alias names (`type Double = number` in runtime sources): `Double`, `Int`, `Bool`, `String`. */
function nativePrimitive(t: TypeIR): TypeIR {
  if (t.kind === 'array') return { kind: 'array', element: nativePrimitive(t.element) }
  if (t.kind !== 'typeRef' || t.args.length > 0) return t
  if (t.name === 'Double' || t.name === 'Float') return { kind: 'number', float: true }
  if (t.name === 'Int') return { kind: 'number' }
  if (t.name === 'Bool') return { kind: 'boolean' }
  if (t.name === 'String') return { kind: 'string' }

  return t
}

/** Whether `e` is a number literal (what the emitters widen to `Double`). */
function numericLiteralsOnly(e: ExprIR | undefined): boolean {
  let x = e
  while (x?.kind === 'paren') x = x.inner
  if (x?.kind === 'literal') return typeof x.value === 'number'
  if (x?.kind === 'unary' && x.op === '-') return numericLiteralsOnly(x.argument)

  return false
}

/**
 * Whether a write or an argument of type `t` is DECIDED by `fits` against a declared slot: a primitive, a nil, or an
 * array or optional of them (`Double` / `Int` aliases included). A struct, a function or an unknown type is left to
 * the toolchain: the inference names those from evidence that is not the emitted type (a slot's struct is the one the
 * emitter synthesizes).
 */
function decidable(tIn: TypeIR): boolean {
  const t = nativePrimitive(tIn)
  switch (t.kind) {
    case 'number':
    case 'string':
    case 'boolean':
    case 'null':
    case 'undefined':
      return true
    case 'array':
      return decidable(t.element)
    case 'union':
      return t.branches.every(decidable)
    default:
      return false
  }
}

/** Whether no part of `t` is unknown (`[]` alone is an array of unknown elements). */
export function fullyKnown(t: TypeIR): boolean {
  switch (t.kind) {
    case 'unknown':
      return false
    case 'array':
    case 'set':
      return fullyKnown(t.element)
    case 'map':
      return fullyKnown(t.key) && fullyKnown(t.value)
    case 'union':
      return t.branches.every(fullyKnown)
    case 'object':
      return t.fields.every((f) => fullyKnown(f.type))
    default:
      return true
  }
}

/**
 * Whether a value of type `t` certainly does NOT fit a property declared `declared`: both are primitives
 * (`string` / `number` / `boolean`, the declared one possibly optional) of different kinds. With `fractions`, also a
 * fractional number against an integer property: only where the caller knows the value is not converted (a whole-valued
 * `Double` such as `Date.now()` or `Math.floor(x)` IS converted into an integer struct field). Anything else (an enum, a literal union, a struct, an unknown type) is not judged here, so a
 * struct pick that used to resolve keeps resolving; this only stops a pick the value plainly contradicts
 * (`{ id: 'a' }` as `Row { id: number }`).
 */
export function typesClash(t: TypeIR, declared: TypeIR, fractions = false): boolean {
  const branches = declared.kind === 'union' ? declared.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined') : [declared]
  const target = branches.length === 1 ? branches[0]! : undefined
  if (target === undefined || !PRIMITIVES.has(t.kind) || !PRIMITIVES.has(target.kind)) return false
  if (t.kind !== target.kind) return true

  return fractions && t.kind === 'number' && target.kind === 'number' && t.float === true && target.float !== true
}

/**
 * `o.v = value` / `xs[i] = value` where the slot's type (the struct's, the array's, or the literal's that built it)
 * does not hold the value by `fits`: `const o = { v: 1 }; o.v = n / 2` builds an integer property on both targets,
 * which rejects the fraction, while the web stores it. Named at the write instead of left to the toolchain.
 */
export function propertyWriteClashWarning(target: ExprIR, declared: TypeIR, value: TypeIR, valueExpr: ExprIR): string | undefined {
  if (target.kind !== 'member' && target.kind !== 'index') return undefined
  // A slot or value the inference cannot type is left to the toolchain, as an untyped expression is everywhere: only a
  // decided mismatch is named here (an INFERRED type never stands on unknown evidence: returns, locals, struct picks).
  if (!decidable(declared) || !decidable(value) || fits(value, declared, valueExpr)) return undefined
  const path = memberPath(target) ?? 'a property'

  return (
    `\`${path}\` is typed ${describe(declared)} natively (from its struct, its array, or the literal that built it), ` +
    `and this write stores ${describe(value)}, which it is not proven to hold: it can fail to compile on iOS/Android ` +
    `while the web stores the value. Initialise the slot with a value of the type it later holds (a fraction for a ` +
    `number that becomes fractional), annotate it, or keep the two values in separate slots.`
  )
}

/** `p.x`, `xs[…].n`: a place, for a message. */
export function memberPath(e: ExprIR): string | undefined {
  if (e.kind === 'identifier') return e.name
  if (e.kind === 'unary' && e.op === 'non-null') return memberPath(e.argument)
  if (e.kind !== 'member' && e.kind !== 'index') return undefined
  const object = memberPath(e.object)
  if (object === undefined) return undefined

  return e.kind === 'member' ? `${object}.${e.property}` : `${object}[…]`
}

function describe(t: TypeIR): string {
  if (t.kind === 'number') return t.float === true ? 'a fractional number (Double)' : 'an integer (Int)'
  if (t.kind === 'unknown') return 'a value whose type could not be inferred'
  if (t.kind === 'union') return t.branches.map(describe).join(' or ')
  if (t.kind === 'typeRef') return `\`${t.name}\``
  if (t.kind === 'array') return `an array of ${describe(t.element).replace(/^an? /, '')}s`

  return `a ${t.kind}`
}

/** The warning for a computed whose returns do not share one type (see `computedReturnsDisagree`). */
export function computedReturnsDisagreeWarning(name: string): string {
  return `The computed \`${name}\` returns values of different types; natively it has no single type (Swift \`Any\`, Kotlin an untyped value), so reading a field or calling a method on it does not compile. Give every return the same type (one object shape, or one primitive).`
}

/**
 * `f(value)` where the helper's parameter does not hold the argument by `fits`: `h(n / 4)` into a parameter typed an
 * integer, `h(n)` into one widened to `Double` by another call's fraction. Neither target converts an argument, so it
 * does not compile there while the web passes the number. An argument whose type is not inferred is left to the
 * toolchain (the parameter's own type is declared).
 */
export function argumentFitWarning(callee: string, index: number, param: TypeIR, arg: TypeIR, argExpr: ExprIR): string | undefined {
  if (!decidable(arg) || !decidable(param) || fits(arg, param, argExpr)) return undefined

  return (
    `\`${callee}(…)\`: argument ${index + 1} is ${describe(arg)} and the parameter is typed ${describe(param)} natively, ` +
    `which does not hold it without a conversion neither target makes: it does not compile on iOS/Android while the web ` +
    `passes the value. Annotate the parameter with the type every call passes, or convert the argument explicitly.`
  )
}

/**
 * An integer literal that `fits` a `Double` slot is WRITTEN as a `Double` (`o.v = 2` into a fractional property):
 * Kotlin does not widen `2L` into a `Double` property, element or list. Marks the literal for the emitters.
 */
export function widenLiteralForSlot(value: ExprIR, slot: TypeIR): void {
  const target = slot.kind === 'union' ? slot.branches.find((b) => b.kind !== 'null' && b.kind !== 'undefined') : slot
  if (target?.kind !== 'number' || target.float !== true) return
  let x = value
  while (x.kind === 'paren') x = x.inner
  if (x.kind === 'unary' && x.op === '-') x = x.argument
  if (x.kind === 'literal' && typeof x.value === 'number') x.float = true
}
