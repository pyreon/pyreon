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
 * `o.v = value` where the property's type (the struct's, or the literal's that built `o`) plainly does not hold the
 * value (`typesClash`): `const o = { v: 1 }; o.v = 2.5` builds an integer property on both targets, which rejects the
 * fraction, while the web stores it. Named at the write instead of left to the toolchain.
 */
export function propertyWriteClashWarning(target: ExprIR, declared: TypeIR, value: TypeIR, fractionLiteral: boolean): string | undefined {
  if (target.kind !== 'member' || !typesClash(value, declared, fractionLiteral)) return undefined
  const path = memberPath(target) ?? 'a property'

  return (
    `\`${path}\` is typed ${describe(declared)} natively (from its struct or the literal that built it), and this ` +
    `write stores ${describe(value)}, which it cannot hold: it does not compile on iOS/Android while the web stores ` +
    `the value. Initialise the property with a value of the type it later holds (a fraction for a number that becomes ` +
    `fractional), or keep the two values in separate properties.`
  )
}

function memberPath(e: ExprIR): string | undefined {
  if (e.kind === 'identifier') return e.name
  if (e.kind !== 'member') return undefined
  const object = memberPath(e.object)

  return object === undefined ? undefined : `${object}.${e.property}`
}

function describe(t: TypeIR): string {
  if (t.kind === 'number') return t.float === true ? 'a fractional number (Double)' : 'an integer (Int)'

  return `a ${t.kind}`
}

/** The warning for a computed whose returns do not share one type (see `computedReturnsDisagree`). */
export function computedReturnsDisagreeWarning(name: string): string {
  return `The computed \`${name}\` returns values of different types; natively it has no single type (Swift \`Any\`, Kotlin an untyped value), so reading a field or calling a method on it does not compile. Give every return the same type (one object shape, or one primitive).`
}
