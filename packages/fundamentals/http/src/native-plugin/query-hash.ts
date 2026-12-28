// The TanStack query hash of the key an `@pyreon/http` endpoint's `.query(arg)` builds, spelled natively. Only the
// web's `<queryHash> data is undefined` error (a 204 on an endpoint query) names it; native keys are not the web's.

import {
  hasDynamicKey,
  isNullishLiteral,
  literalScalar,
  propName,
  readObjectProp,
  unwrapTypeLayers,
  type ExprIR,
  type ParseContext,
} from '@pyreon/native-compiler/plugin-api'
import { digestText } from '../body-key'

// biome-ignore lint/suspicious/noExplicitAny: ESTree nodes are read structurally, as in the compiler.
type AnyNode = any

/** What the hash reads of an endpoint declaration. */
export interface QueryHashEndpoint {
  readonly method: string
  readonly pathTemplate: string
  /** The declaration's `keyScope` (a string literal), `null` when it is not one, absent for the client's. */
  readonly keyScope?: string | null | undefined
}

/** One piece of a JSON text being assembled: compile-time text, or a runtime value serialized by `JSON.stringify`. */
type JsonPiece = string | ExprIR
/** A property `JSON.stringify` drops (an `undefined` value). */
const DROPPED = Symbol('dropped')

/**
 * The JSON text of `node` as the web's key hash writes it — `JSON.stringify` with every plain object's keys SORTED —
 * as pieces: literals at compile time, a runtime value through the web-identical `JSON.stringify` lowering. `undefined`
 * when the shape cannot be spelled (a spread, a computed key); {@link DROPPED} for an `undefined` value.
 */
function jsonPieces(node: AnyNode | undefined, ctx: ParseContext): JsonPiece[] | typeof DROPPED | undefined {
  const v = unwrapTypeLayers(node) as AnyNode | undefined
  if (v === undefined) return DROPPED
  if (v.type === 'Identifier' && v.name === 'undefined') return DROPPED
  if ((v.type === 'Literal' || v.type === 'NullLiteral') && v.value === null && v.regex === undefined) return ['null']
  const scalar = literalScalar(v)
  if (scalar !== undefined) return [JSON.stringify(scalar)]
  if (v.type === 'ArrayExpression') {
    const out: JsonPiece[] = ['[']
    let first = true
    for (const el of (v.elements as AnyNode[] | undefined) ?? []) {
      if (el === null || el?.type === 'SpreadElement') return undefined
      const p = jsonPieces(el, ctx)
      if (p === undefined) return undefined
      if (!first) out.push(',')
      first = false
      // An `undefined` array element is written `null`.
      out.push(...(p === DROPPED ? ['null'] : p))
    }
    out.push(']')

    return out
  }
  if (v.type === 'ObjectExpression') return objectPieces(v, ctx)

  return [{ kind: 'json-stringify', arg: ctx.expr(v) }]
}

/** An object literal's JSON with its keys sorted (TanStack's `hashKey`), or `undefined` when a key is not static. */
function objectPieces(obj: AnyNode, ctx: ParseContext): JsonPiece[] | undefined {
  const entries: [string, JsonPiece[]][] = []
  for (const prop of (obj.properties as AnyNode[] | undefined) ?? []) {
    if (prop.type === 'SpreadElement' || hasDynamicKey(prop)) return undefined
    const key = propName(prop)
    if (key === undefined) return undefined
    const p = jsonPieces(prop.value as AnyNode | undefined, ctx)
    if (p === undefined) return undefined
    if (p !== DROPPED) entries.push([key, p])
  }
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const out: JsonPiece[] = ['{']
  entries.forEach(([key, p], i) => {
    out.push(`${i === 0 ? '' : ','}${JSON.stringify(key)}:`, ...p)
  })
  out.push('}')

  return out
}

/** `pieces` as one string expression: adjacent text joins a quasi, each runtime value opens the next. */
function joinPieces(pieces: readonly JsonPiece[]): ExprIR {
  const quasis: string[] = ['']
  const exprs: ExprIR[] = []
  for (const p of pieces) {
    if (typeof p === 'string') quasis[quasis.length - 1] += p
    else {
      exprs.push(p)
      quasis.push('')
    }
  }

  return exprs.length === 0 ? { kind: 'literal', value: quasis[0] as string } : { kind: 'template', quasis, exprs }
}

/**
 * The digest of a runtime `json` body — `bodyDigest({ json })` of `body-key.ts`, over the same text: the JSON with the
 * keys of its object literals sorted. A shape whose keys cannot be read here (a spread) is digested as it is sent.
 */
export function jsonDigest(node: AnyNode, ctx: ParseContext): ExprIR {
  const pieces = jsonPieces(node, ctx)
  const json = pieces === undefined || pieces === DROPPED ? [{ kind: 'json-stringify', arg: ctx.expr(node) } as const] : pieces

  return textDigest(['json:', ...json])
}

/** The digest of a body's tagged text: computed now when all of it is known, else by the runtime's `pyreonDigest`. */
export function textDigest(pieces: readonly JsonPiece[]): ExprIR {
  const text = joinPieces(pieces)

  return text.kind === 'literal'
    ? { kind: 'literal', value: digestText(text.value as string) }
    : { kind: 'call', callee: { kind: 'identifier', name: 'pyreonDigest' }, args: [text] }
}

/**
 * The hash TanStack gives the key `endpoint.query(arg)` builds — `[keyScope?, method, path, { params?, query?, body? }]`,
 * the scope object present only for a body or a non-empty `params` / `query` (`buildKey` in `@pyreon/http`'s `endpoint.ts`) — as
 * a string expression: the text the web's `<queryHash> data is undefined` names. `undefined` when it cannot be spelled
 * natively (a non-literal `keyScope`, a spread or computed key); the caller then keeps its decode error and says so.
 * A runtime value is serialized by the web-identical `JSON.stringify`; one that is `undefined` at runtime, or an
 * object whose keys the web would sort, is the documented narrowing.
 */
export function endpointQueryHash(
  def: QueryHashEndpoint,
  clientScope: string | null | undefined,
  arg: AnyNode | undefined,
  bodyDigest: ExprIR | undefined,
  ctx: ParseContext,
): ExprIR | undefined {
  const scope = def.keyScope !== undefined ? def.keyScope : clientScope
  if (scope === null) return undefined
  const prefix = scope === undefined ? [def.method, def.pathTemplate] : [scope, def.method, def.pathTemplate]
  const pieces: JsonPiece[] = [JSON.stringify(prefix).slice(0, -1)]
  const sections: JsonPiece[][] = []
  // First: the hash has its keys sorted, and `body` sorts before the others. A digest needs no escaping.
  if (bodyDigest !== undefined) sections.push(['"body":"', bodyDigest.kind === 'literal' ? String(bodyDigest.value) : bodyDigest, '"'])
  for (const name of ['params', 'query'] as const) {
    const obj = unwrapTypeLayers(readObjectProp(arg, name)) as AnyNode | undefined
    if (obj === undefined || isNullishLiteral(obj)) continue
    if (obj.type !== 'ObjectExpression') return undefined
    // `isEmpty`: an object with no keys adds no scope entry.
    if (((obj.properties as AnyNode[] | undefined) ?? []).length === 0) continue
    const p = objectPieces(obj, ctx)
    if (p === undefined) return undefined
    sections.push([`${JSON.stringify(name)}:`, ...p])
  }
  if (sections.length > 0) {
    pieces.push(',{')
    sections.forEach((p, i) => pieces.push(...(i === 0 ? [] : [',']), ...p))
    pieces.push('}')
  }
  pieces.push(']')

  return joinPieces(pieces)
}
