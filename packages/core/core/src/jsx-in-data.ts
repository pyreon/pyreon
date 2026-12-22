import { _isVNodeLike } from './vnode-mark'

/**
 * JSX in any form: a VNode, a compiled template, or what JSX compiles to on the
 * server (`_ssr` HTML, known by its `withRootAttrs`: core cannot import the
 * server renderer). JSON can carry none of them.
 */
export function _isJsx(v: unknown): boolean {
  return _isVNodeLike(v) || typeof (v as { withRootAttrs?: unknown } | null | undefined)?.withRootAttrs === 'function'
}

/** Whether the `JSON.stringify` call of {@link _withoutJsx} met JSX. Set and read within that one synchronous call. */
let met = false

/** What JSX is in JSON: `null`. JSX compiled for the server has this as its `toJSON`. */
export function _jsxToJson(): null {
  met = true

  return null
}

/**
 * `value` as JSON, with `null` for the JSX inside it, the value that has that
 * JSON (`value` itself when it holds no VNode), and whether there was any JSX.
 * Throws when the rest is not JSON. The plain call comes first: a replacer
 * makes the engine several times slower, and a VNode always writes the key
 * `children`, so other data pays one scan.
 */
export function _withoutJsx(value: unknown): readonly [json: string | undefined, data: unknown, jsx: boolean] {
  met = false
  try {
    const json = JSON.stringify(value)
    if (json === undefined || !json.includes('"children":')) return [json, value, met]
  } catch {
    // JSX can hold what JSON cannot (a BigInt, a cycle). If the rest cannot
    // be JSON either, the call below throws.
  }
  const json = JSON.stringify(value, (_key, v: unknown) => (_isJsx(v) ? _jsxToJson() : v))

  return [json, JSON.parse(json), met]
}

/**
 * Where the first JSX in `data` is (`rows[0].icon`, or `''` for `data` itself),
 * for the development warning of a channel that sends `data` as JSON. An object
 * with `toJSON` is searched as what that returns. `undefined` when there is none.
 */
export function _jsxPath(data: unknown): string | undefined {
  const seen = new Set<object>()
  const find = (v: unknown, path: string): string | undefined => {
    if (_isJsx(v)) return path
    if (typeof v !== 'object' || v === null || seen.has(v)) return undefined
    seen.add(v)
    const own = v as { toJSON?: unknown }
    const json: unknown = typeof own.toJSON === 'function' ? own.toJSON() : v
    if (_isJsx(json)) return path
    if (typeof json !== 'object' || json === null) return undefined
    for (const key of Object.keys(json)) {
      const next = Array.isArray(json) ? `${path}[${key}]` : `${path}${path && '.'}${key}`
      const at = find((json as Record<string, unknown>)[key], next)
      if (at !== undefined) return at
    }

    return undefined
  }

  try {
    return find(data, '')
  } catch {
    // A `toJSON` or getter that throws: the channel's own serializer reports it.
    return undefined
  }
}
