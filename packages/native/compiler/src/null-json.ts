import type { ExprIR, TypeIR } from './types'
import { optionalLiteralCasts, scalarLiteralType, typeShapeKey } from './expr-utils'

/**
 * A field that may be `null`, written as JSON.
 *
 * `JSON.stringify` writes a `null` (`"note":null`) and leaves an `undefined` out. Natively both are the one nil, so the
 * declared type of the field says which of them it is: `note: string | null` is written as `null`, `note?: string` is
 * left out. A list, a record and a value of their own write `null` for every nil, as the web does.
 *
 * `note?: string | null` can hold either, and its nil does not say which. It is left out, as it always was, and a
 * `JSON.stringify` of such a type is named (`eitherNilWarning`).
 */
export function writesNull(t: TypeIR): boolean {
  if (t.kind === 'null') return true

  return t.kind === 'union' && t.branches.some((b) => b.kind === 'null') && !t.branches.some((b) => b.kind === 'undefined')
}

const isEitherNil = (t: TypeIR): boolean => t.kind === 'union' && t.branches.some((b) => b.kind === 'null') && t.branches.some((b) => b.kind === 'undefined')

/**
 * The nils of a field that the struct for a union of `members` object types has, `types` being the ones it has in them. One
 * of them says `null`, and another says `undefined` or has no such field: then the field can hold either.
 */
export function nilsOfMerged(types: readonly TypeIR[], members: number): TypeIR[] {
  const has = (kind: 'null' | 'undefined'): boolean => types.some((t) => t.kind === 'union' && t.branches.some((b) => b.kind === kind))
  if (!has('null')) return [{ kind: 'undefined' }]
  if (types.length === members && !has('undefined')) return [{ kind: 'null' }]

  return [{ kind: 'null' }, { kind: 'undefined', optionalMember: true }]
}

/** The first field in `t`, by its path, that may be `null` and may be left out. */
function eitherNilPath(t: TypeIR, fieldsOf: (name: string) => readonly { name: string; type: TypeIR }[] | undefined, seen: ReadonlySet<string> = new Set()): string | undefined {
  switch (t.kind) {
    case 'array':
    case 'set':
      return eitherNilPath(t.element, fieldsOf, seen)
    case 'map':
      return eitherNilPath(t.value, fieldsOf, seen)
    case 'union':
      return t.branches.map((b) => eitherNilPath(b, fieldsOf, seen)).find((path) => path !== undefined)
    case 'object':
    case 'typeRef': {
      const name = t.kind === 'typeRef' ? t.name : undefined
      const fields = t.kind === 'object' ? t.fields : fieldsOf(t.name)
      if (fields === undefined || (name !== undefined && seen.has(name))) return undefined
      const inside = name === undefined ? seen : new Set([...seen, name])
      for (const f of fields) {
        if (isEitherNil(f.type)) return name === undefined ? f.name : `${name}.${f.name}`
        const nested = eitherNilPath(f.type, fieldsOf, inside)
        if (nested !== undefined) return nested
      }

      return undefined
    }
    default:
      return undefined
  }
}

/** The warning for `use` (`JSON.stringify(…)`), which writes a value of type `t` with a field that can hold `null` and `undefined`. */
export function eitherNilWarning(use: string, t: TypeIR, fieldsOf: (name: string) => readonly { name: string; type: TypeIR }[] | undefined): string | undefined {
  const path = eitherNilPath(t, fieldsOf)
  if (path === undefined) return undefined

  return (
    `${use} writes \`${path}\`, which may be \`null\` and may be left out. iOS and Android have one empty value for ` +
    'both, so they leave the key out where the web writes `null`. Give the field one of the two: `T | null` is written as ' +
    '`null`, `?: T` is left out.'
  )
}

/**
 * `JSON.stringify({ note: null })`: a `null` written out has no type of its own, which a native struct needs for its
 * field. Beside others that are of one type (`[{ c: null }, { c: 'x' }]`) it has theirs, and any type will do for a field
 * that only ever holds `null`. A `null` that is left without a type is reported where the struct is made.
 *
 * A field written as `undefined` is no key at all. Beside a spread both stand in a field of the type that is spread, which
 * says all of it.
 */
export function typeNullsOfJson(e: ExprIR): void {
  typeAlike([e])
}

type ObjectLiteral = Extract<ExprIR, { kind: 'object' }>
type ListLiteral = Extract<ExprIR, { kind: 'array' }>

/** `values` are of one type natively: the elements of a list, or the same field of each of them. */
function typeAlike(values: readonly ExprIR[]): void {
  const plain = values.map(unparen).filter((v) => nilOf(v) === undefined)
  if (plain.length === 0) return
  if (plain.every((v): v is ListLiteral => v.kind === 'array')) return typeAlike(plain.flatMap((list) => list.elements))
  if (!plain.every((v): v is ObjectLiteral => v.kind === 'object' && (v.spreads?.length ?? 0) === 0)) return
  for (const name of new Set(plain.flatMap((o) => o.fields.map((f) => f.name)))) {
    const held = plain.map((o) => o.fields.findLast((f) => f.name === name)?.value)
    const present = held.filter((v) => v !== undefined && nilOf(v) !== 'undefined') as ExprIR[]
    if (present.length === held.length) typeField(present.map(unparen))
    else if (present.length === 0) plain.forEach((o) => leaveOut(o, name))
  }
}

/** Takes the field `name` out of `o`. A type needs a field natively, so the last one stays, and it is reported. */
function leaveOut(o: ObjectLiteral, name: string): void {
  const others = o.fields.filter((f) => f.name !== name)
  if (others.length > 0) o.fields = others
}

/** One field of objects that are of one type. */
function typeField(values: readonly ExprIR[]): void {
  const nulls = values.filter((v) => nilOf(v) === 'null')
  if (nulls.length === 0) return typeAlike(values)
  const [first = { kind: 'boolean' }, ...rest] = values.filter((v) => nilOf(v) !== 'null').map((v) => optionalLiteralCasts.get(v) ?? scalarLiteralType(v))
  if (first === null || rest.some((t) => t === null || typeShapeKey(t) !== typeShapeKey(first))) return
  const type: TypeIR = { kind: 'union', branches: [first, { kind: 'null' }] }
  for (const v of values) if (!optionalLiteralCasts.has(v)) optionalLiteralCasts.set(v, type)
}

const unparen = (e: ExprIR): ExprIR => (e.kind === 'paren' ? unparen(e.inner) : e)

const nilOf = (e: ExprIR): 'null' | 'undefined' | undefined => (e.kind !== 'literal' || e.value !== null ? undefined : e.undefined === true ? 'undefined' : 'null')

/** The Swift attribute (with its trailing space) of a field that is written as `null` when nothing is in it, or `''`. */
export const swiftNullWrapper = (t: TypeIR): string => (writesNull(t) ? '@PyreonNullable ' : '')

/** The Kotlin twin: a property with a default is not written while it holds it, unless it says so. */
export const kotlinNullField = (t: TypeIR): string => (writesNull(t) ? '@EncodeDefault ' : '')
