// An object literal that is a MAP (`Record<K, V>`) with spreads in it: `{ ...counts, b: 2 }`, `{ ...defaults, ...own }`.
//
// A record is a `PyreonMap` / `MutableMap` natively, never a struct, so the struct spread lowering (spread-lowering.ts,
// `c.b = v` / `.copy(b = v)`) named a member a map does not have, and two record sources became the last one alone.
// Both emitters build the map part by part, in SOURCE order: a later key replaces an earlier one's value and keeps its
// place, as on the web.

import type { ExprIR, TypeIR } from './types'
import { spreadMapType, typeIsOptional, unwrapOptionalType } from './infer-type'

type MapType = Extract<TypeIR, { kind: 'map' }>
type ObjectExpr = Extract<ExprIR, { kind: 'object' }>

/** One step of building the map: copy a source's entries, or write one entry. */
export type MapPart =
  | { readonly kind: 'spread'; readonly source: ExprIR; readonly optional: boolean }
  | { readonly kind: 'entry'; readonly name: string; readonly value: ExprIR }

/** The literal's entries and spreads in the order the source writes them. */
function partsOf(e: ObjectExpr, typeOf: (x: ExprIR) => TypeIR): MapPart[] {
  const spreads = e.spreads ?? []
  const parts: MapPart[] = []
  for (let i = 0; i <= spreads.length; i++) {
    for (const f of e.fields) {
      if ((f.afterSpreads ?? spreads.length) === i) parts.push({ kind: 'entry', name: f.name, value: f.value })
    }
    const source = spreads[i]
    if (source !== undefined) parts.push({ kind: 'spread', source, optional: typeIsOptional(typeOf(source)) })
  }

  return parts
}

/** Whether a spread source can be emitted as a map: it is one, or a literal (or a choice of them) that becomes one. */
function isMapSource(source: ExprIR, typeOf: (x: ExprIR) => TypeIR): boolean {
  if (source.kind === 'paren') return isMapSource(source.inner, typeOf)
  if (source.kind === 'ternary') return isMapSource(source.then, typeOf) && isMapSource(source.otherwise, typeOf)

  return source.kind === 'object' || unwrapOptionalType(typeOf(source)).kind === 'map'
}

/** What a map-typed object literal with spreads lowers to: its parts, or why it has no lowering. */
export type MapSpreadPlan = { readonly type: MapType; readonly parts: MapPart[]; readonly refusal?: string }

/**
 * The plan for `e` in a position typed `expected`, or null when it is not a map literal with spreads. `spell` is the
 * target's spelling of a type: two maps are interchangeable natively only when they are spelled the same.
 */
export function planMapSpread(
  e: ObjectExpr,
  expected: TypeIR | undefined,
  typeOf: (x: ExprIR) => TypeIR,
  spell: (t: TypeIR) => string,
): MapSpreadPlan | null {
  if (e.spreads === undefined || e.spreads.length === 0) return null
  const wanted = expected === undefined ? undefined : unwrapOptionalType(expected)
  const type = wanted?.kind === 'map' ? wanted : wanted === undefined || wanted.kind === 'unknown' ? spreadMapType(e.spreads.map(typeOf)) : undefined
  if (type === undefined) return null
  const parts = partsOf(e, typeOf)
  const odd = e.spreads.find((s) => {
    const t = unwrapOptionalType(typeOf(s))

    return !isMapSource(s, typeOf) || (t.kind === 'map' && spell(t) !== spell(type))
  })
  if (odd === undefined) return { type, parts }
  const what = odd.kind === 'identifier' ? `\`...${odd.name}\`` : 'a spread'
  const t = unwrapOptionalType(typeOf(odd))
  const is = t.kind === 'map' ? `a \`${spell(t)}\`` : t.kind === 'typeRef' ? `a \`${t.name}\` (a struct)` : 'not a value whose type is known to be a record'

  return {
    type,
    parts,
    refusal: `An object literal typed as a record (\`${spell(type)}\` natively) spreads ${what}, which is ${is}, so its entries cannot be copied in and the native build fails. Spread a record of the same type, or write the entries out.`,
  }
}
