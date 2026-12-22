import { _isVNodeLike } from './vnode-mark'

/**
 * JSX in any form: a VNode, a compiled template, or what JSX compiles to on the
 * server (`_ssr` HTML, known by its `withRootAttrs`: core cannot import the
 * server renderer). JSON can carry none of them.
 */
export function _isJsx(v: unknown): boolean {
  return _isVNodeLike(v) || typeof (v as { withRootAttrs?: unknown } | null | undefined)?.withRootAttrs === 'function'
}

/**
 * `value` as JSON, with `null` for the JSX inside it, and the value that has
 * that JSON (`value` itself when it holds none). Throws when the rest is not
 * JSON. The plain call comes first: a replacer makes the engine several times
 * slower, and a VNode always writes the key `children`, so other data pays one
 * scan. (JSX compiled for the server is `null` by its own `toJSON`.)
 */
export function _withoutJsx(value: unknown): readonly [json: string | undefined, data: unknown] {
  try {
    const json = JSON.stringify(value)
    if (json === undefined || !json.includes('"children":')) return [json, value]
  } catch {
    // JSX can hold what JSON cannot (a BigInt, a cycle). If the rest cannot
    // be JSON either, the call below throws.
  }
  const json = JSON.stringify(value, (_key, v: unknown) => (_isJsx(v) ? null : v))

  return [json, JSON.parse(json)]
}

/**
 * Where the first JSX in `data` is (`rows[0].icon`, or `''` for `data` itself),
 * for the development warning of a channel that sends `data` as JSON.
 * `undefined` when there is none.
 */
export function _jsxPath(data: unknown): string | undefined {
  const seen = new Set<object>()
  const find = (v: unknown, path: string): string | undefined => {
    if (typeof v !== 'object' || v === null) return undefined
    if (_isJsx(v)) return path
    // An object with `toJSON` decides itself what the JSON holds.
    if (seen.has(v) || typeof (v as { toJSON?: unknown }).toJSON === 'function') return undefined
    seen.add(v)
    for (const key of Object.keys(v)) {
      const next = Array.isArray(v) ? `${path}[${key}]` : `${path}${path && '.'}${key}`
      const at = find((v as Record<string, unknown>)[key], next)
      if (at !== undefined) return at
    }

    return undefined
  }

  return find(data, '')
}
