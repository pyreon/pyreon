// The `query` of an endpoint call, as the request of iOS and Android sends it: `listItems({ query: { q: text(), ids: [1, 2] } })`.

import {
  hasDynamicKey,
  isNullishLiteral,
  literalScalar,
  madeIdentifier,
  propName,
  readJsonLiteral,
  unwrapTypeLayers,
  type ExprIR,
  type ParseContext,
} from '@pyreon/native-compiler/plugin-api'
import type { QueryStyle } from '../types'
import { arrayDelimiter } from '../url'

// biome-ignore lint/suspicious/noExplicitAny: ESTree nodes are read structurally, as in the compiler.
type AnyNode = any

/** A value that the app knows only when it runs, and what joins it when it is an array that goes out as one entry. */
interface RuntimeValue {
  readonly runtime: AnyNode
  readonly delimiter?: string
}

export type QueryEntry = readonly [key: string, value: string | RuntimeValue]

/**
 * Serialize literal query entries EXACTLY as the web's `buildQuery` does — by
 * running the SAME `URLSearchParams` it runs.
 *
 * POSITION MATTERS, which is why this cannot share an encoder with
 * `encodePathParam`: `URLSearchParams` is
 * application/x-www-form-urlencoded, so a space becomes `+` and `'` becomes
 * `%27`, whereas the same characters in a path segment are `%20` and a literal
 * `'`. One encoder for both positions is wrong in both.
 */
export function buildQueryString(entries: readonly (readonly [string, string])[]): string {
  if (entries.length === 0) return ''
  const search = new URLSearchParams()
  for (const [k, v] of entries) search.append(k, v)
  const out = search.toString()

  return out ? `?${out}` : ''
}

/**
 * Read an endpoint call's `query` object into ORDERED key/value pairs.
 *
 * Ordered PAIRS rather than a record because the web repeats a key per array
 * entry (`{ tag: ['a','b'] }` → `?tag=a&tag=b`), unless the endpoint's
 * `queryStyle` joins them (`delimiters`). `undefined` / `null` entries
 * are dropped, matching `buildQuery`. Anything else that cannot be read as a
 * literal is reported through `onUnlowerable` rather than dropped — a query
 * parameter that silently disappears from the native request is a data bug,
 * not a missing feature.
 */
export function readQueryEntries(
  obj: AnyNode | undefined,
  delimiters: ReadonlyMap<string, string> | undefined,
  onUnlowerable: (key: string) => void,
): QueryEntry[] {
  if (obj === undefined) return []
  if (obj.type !== 'ObjectExpression') {
    onUnlowerable('query')

    return []
  }

  return ((obj.properties as AnyNode[] | undefined) ?? []).flatMap((prop) => {
    const key = prop.type === 'SpreadElement' || hasDynamicKey(prop) ? undefined : propName(prop)
    if (key !== undefined) return readEntry(key, prop.value as AnyNode | undefined, delimiters?.get(key), onUnlowerable)
    if (prop.type === 'SpreadElement') onUnlowerable('query (spread)')
    else if (hasDynamicKey(prop)) onUnlowerable('query (computed key)')

    return []
  })
}

function readEntry(key: string, value: AnyNode | undefined, delimiter: string | undefined, onUnlowerable: (key: string) => void): QueryEntry[] {
  // The web DROPS nullish entries rather than serializing "undefined".
  if (isNullishLiteral(value)) return []
  if (value?.type === 'ArrayExpression') return readArray(key, value, delimiter, onUnlowerable)
  const scalar = literalScalar(value)
  if (scalar !== undefined) return [[key, String(scalar)]]
  // An object literal (a nested query) has no default serialization this resolver mirrors; anything else is a
  // RUNTIME value the caller may or may not be able to honour (see `resolveEndpointParts`).
  if (value === undefined || value.type === 'ObjectExpression') {
    onUnlowerable(key)

    return []
  }

  return [[key, delimiter === undefined ? { runtime: value } : { runtime: value, delimiter }]]
}

function readArray(key: string, array: AnyNode, delimiter: string | undefined, onUnlowerable: (key: string) => void): QueryEntry[] {
  const items: string[] = []
  for (const element of (array.elements as AnyNode[] | undefined) ?? []) {
    if (isNullishLiteral(element)) continue
    const item = literalScalar(element)
    if (item === undefined) onUnlowerable(key)
    else items.push(String(item))
  }
  if (delimiter === undefined) return items.map((item) => [key, item])

  return items.length === 0 ? [] : [[key, items.join(delimiter)]]
}

/**
 * The query of a request that is built at RUNTIME, by `PyreonURL.query`, which mirrors the web's `buildQuery`
 * (URLSearchParams: form-encoding, an array repeating its key, `null` / `undefined` dropped, JS `String()` for a
 * number). Every pair goes through it — the literal ones too — so source ORDER is kept.
 */
export function runtimeQuery(entries: readonly QueryEntry[], joiner: '?' | '&', ctx: ParseContext): ExprIR {
  const args = entries.flatMap(([key, value]): ExprIR[] => [
    { kind: 'literal', value: key },
    typeof value === 'string' ? { kind: 'literal', value } : runtimeValue(value, ctx),
  ])

  return call('query', [{ kind: 'literal', value: joiner }, ...args])
}

/** `PyreonURL.query` repeats the key of an array, unless the endpoint joins it. */
function runtimeValue({ runtime, delimiter }: RuntimeValue, ctx: ParseContext): ExprIR {
  const expr = ctx.expr(runtime)

  return delimiter === undefined ? expr : call('joined', [expr, { kind: 'literal', value: delimiter }])
}

const call = (name: 'query' | 'joined', args: ExprIR[]): ExprIR => ({
  kind: 'call',
  callee: { kind: 'member', object: madeIdentifier('PyreonURL'), property: name },
  args,
})

/**
 * The `queryStyle` of an endpoint as far as an array is concerned, or `undefined` when the source does not give it. The
 * style of an object is not needed: a query object has no native form, and a call that passes one is reported.
 */
export function readArrayDelimiters(node: AnyNode | undefined): ReadonlyMap<string, string> | undefined {
  const styles = readJsonLiteral(unwrapTypeLayers(node) as AnyNode | undefined)?.value
  if (typeof styles !== 'object' || styles === null) return undefined
  const delimiters = Object.entries(styles).map(([key, style]) => [key, arrayDelimiter(style as QueryStyle)] as const)

  return new Map(delimiters.filter((entry): entry is readonly [string, string] => entry[1] !== undefined))
}
