import type { ExprIR, TypeIR } from './types'
import { optionalLiteralCasts } from './expr-utils'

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

/** The warning for a `JSON.stringify` of a value of type `t`, one of whose fields can hold `null` and `undefined`. */
export function eitherNilWarning(t: TypeIR, fieldsOf: (name: string) => readonly { name: string; type: TypeIR }[] | undefined): string | undefined {
  const path = eitherNilPath(t, fieldsOf)
  if (path === undefined) return undefined

  return (
    `\`JSON.stringify(…)\` writes \`${path}\`, which may be \`null\` and may be left out. iOS and Android have one empty value for ` +
    'both, so they leave the key out where the web writes `null`. Give the field one of the two: `T | null` is written as ' +
    '`null`, `?: T` is left out.'
  )
}

/**
 * `JSON.stringify({ note: null })`: a `null` written out has no type of its own, which a native struct needs for its
 * field. Any type will do for a field that only ever holds `null`. A field written as `undefined` is no key at all.
 * Beside a spread both stand in a field of the type that is spread, which says all of it.
 */
export function typeNullsOfJson(e: ExprIR): void {
  if (e.kind === 'paren') typeNullsOfJson(e.inner)
  else if (e.kind === 'array') e.elements.forEach(typeNullsOfJson)
  else if (e.kind === 'object' && (e.spreads?.length ?? 0) === 0) {
    e.fields = e.fields.filter((f) => nilOf(f.value) !== 'undefined')
    for (const { value } of e.fields) {
      if (nilOf(value) !== 'null') typeNullsOfJson(value)
      else if (!optionalLiteralCasts.has(value)) optionalLiteralCasts.set(value, { kind: 'union', branches: [{ kind: 'boolean' }, { kind: 'null' }] })
    }
  }
}

const nilOf = (e: ExprIR): 'null' | 'undefined' | undefined => (e.kind !== 'literal' || e.value !== null ? undefined : e.undefined === true ? 'undefined' : 'null')

/** The Swift attribute (with its trailing space) of a field that is written as `null` when nothing is in it, or `''`. */
export const swiftNullWrapper = (t: TypeIR): string => (writesNull(t) ? '@PyreonNullable ' : '')

/** The Kotlin twin: a property with a default is not written while it holds it, unless it says so. */
export const kotlinNullField = (t: TypeIR): string => (writesNull(t) ? '@EncodeDefault ' : '')
