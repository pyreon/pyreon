/**
 * Island prop codec — roundtrip-preserving JSON encoder + decoder.
 *
 * SSR encodes each island's props into a `data-props` JSON attribute that
 * the client reads + spreads into the hydrated component. The naive
 * `JSON.stringify` path silently loses fidelity:
 *
 *   - `Date` → ISO string (client sees `string`, not `Date`)
 *   - `Map` / `Set` → `{}` (lost entirely)
 *   - `RegExp` → `{}` (lost entirely)
 *   - `BigInt` → throws → falls back to empty props
 *   - Custom class instances → `{}` (lost entirely, silently)
 *
 * This codec preserves the JSON-native shape EXACTLY (so existing apps
 * keep round-tripping their primitives/objects/arrays byte-identically),
 * but for the non-JSON-native types above it embeds a small tag object:
 *
 *   ```
 *   { __pyreon_t: 'd', v: '<iso-string>' }   // Date
 *   { __pyreon_t: 'm', v: [[k, v], ...] }    // Map (entries)
 *   { __pyreon_t: 's', v: [v1, v2, ...] }    // Set (values)
 *   { __pyreon_t: 'r', v: { source, flags }} // RegExp
 *   { __pyreon_t: 'B', v: '<bigint-string>'} // BigInt
 *   { __pyreon_t: 'v', v: { type, props, children, key }} // JSX (`island()` only)
 *   { __pyreon_t: 'e', v: {...} }            // escape: wrap an object
 *                                            // that LITERALLY has a
 *                                            // `__pyreon_t` own-key
 *   ```
 *
 * The decoder reverses the encoding and unwraps the escape. Tags it
 * doesn't recognise pass through verbatim (forward-compatible — older
 * clients won't crash on newer-marker types).
 *
 * **Fails loud (was: silently lost):** instances of custom classes
 * (anything whose prototype is not `Object.prototype` and isn't in the
 * tagged-type set above) throw `IslandPropEncodeError` with the prop key
 * + class name + island name. The server caller catches and either dev-
 * logs or empty-falls-back as a unit — same contract as before for the
 * fallback case, but the error now NAMES the offender instead of hiding.
 *
 * **Functions, symbols, `undefined`**: still dropped silently — that's
 * the documented "not portable across a JSON wire" contract.
 *
 * **JSX in a prop** (`icon={<b>!</b>}`): JSON cannot say that an object is a
 * VNode, and a plain object is text, so elements and fragments get a tag of
 * their own. Only `island()` encodes it, because only the browser decodes its
 * props, from the page the server wrote. A server island's props travel in a
 * URL, so there they are data only and the decoder never makes a VNode. A
 * component cannot be serialized in either.
 *
 * **Cycles, and only cycles**: the "byte-identically" claim above is about
 * SHAPE, and it used to be false in one direction that mattered. Detection
 * tracked every object ever VISITED and never pruned it, so a DAG — one object
 * referenced twice, which `JSON.stringify` serializes perfectly well — was
 * reported as a circular reference. `{ author: user, lastEditor: user }`,
 * `{ current: tags, all: tags }`, a row list whose entries share a lookup
 * object: all ordinary island props, all rejected. And because both callers
 * CATCH (they must not 500 the SSR), the failure was not an error a user saw —
 * production hydrated the island with EMPTY PROPS and only a dev-mode
 * `console.error` said why. Detection now tracks the ANCESTOR PATH: add on
 * descend, DELETE on ascend, so a sibling or a shared reference is not a
 * cycle and only a genuine self-reference throws. Same fix, same reasoning as
 * `@pyreon/router`'s `stringifyLoaderData`, which had this defect first.
 */

import { Fragment, type VNode } from '@pyreon/core'
import { _isVNode } from '@pyreon/core/internal'
import { setOwn, TAG, VALUE } from './island-decode'

// The decoder lives in its own module so the browser's islands runtime can
// import it without the encoder: only `island()` (and the server) encode.
export { decodeIslandProps } from './island-decode'

export class IslandPropEncodeError extends Error {
  constructor(
    message: string,
    public readonly propPath: string,
    public readonly islandName: string,
  ) {
    super(message)
    this.name = 'IslandPropEncodeError'
  }
}

const MAX_DEPTH = 100

type Encoded = unknown // a JSON-safe value

interface Encoding {
  /**
   * The objects on the path from the ROOT to here — never all objects seen
   * (see the cycle note in the module docblock).
   */
  ancestors: Set<object>
  islandName: string
  /** Whether elements and fragments may be encoded (see `encodeIslandProps`). */
  jsx: boolean
}

/**
 * Encode a value to a JSON-safe shape preserving Date / Map / Set /
 * RegExp / BigInt. Drops `undefined` / function / symbol values in
 * objects (mirrors `JSON.stringify` behaviour on those). Throws
 * `IslandPropEncodeError` for class instances, naming the prop path
 * + class.
 *
 * `jsx` encodes elements and fragments too: pass it only when the page's
 * own HTML carries the result. JSX that cannot be encoded becomes `null`, with
 * a dev error.
 */
export function encodeIslandProps(value: unknown, islandName: string, jsx = false): Encoded {
  return walk(value, { ancestors: new Set(), islandName, jsx }, '$', 0)
}

function walk(value: unknown, enc: Encoding, path: string, depth: number): Encoded {
  const { ancestors, islandName } = enc
  if (depth > MAX_DEPTH) {
    throw new IslandPropEncodeError(
      `Maximum prop nesting depth (${MAX_DEPTH}) exceeded at "${path}". This is almost always a structural issue with the data shape.`,
      path,
      islandName,
    )
  }

  if (value === null) return null
  const t = typeof value
  if (t === 'string' || t === 'number' || t === 'boolean') return value
  if (t === 'bigint') return { [TAG]: 'B', [VALUE]: String(value as bigint) }
  // function / symbol / undefined → null (matches JSON.stringify on
  // arrays). Containing objects skip these as own keys BEFORE recursing,
  // so this branch is only reached for array, Map and Set values + as a
  // defensive fallback if a caller hands in a non-portable root.
  if (t === 'function' || t === 'symbol' || t === 'undefined') return null

  // Objects from here on.
  const obj = value as object
  if (ancestors.has(obj)) {
    throw new IslandPropEncodeError(
      `Circular reference at "${path}".`,
      path,
      islandName,
    )
  }
  // ADD on descend / DELETE on ascend, bracketed structurally rather than at
  // each `return`: the body has SIX exits (Date, RegExp, Map, Set, Array, and
  // two for a plain object), and a per-exit delete is the shape that leaves one
  // behind — a Date or RegExp reached the `return` with no recursion at all, so
  // the simple reading ("only containers need to ascend") is wrong and a SHARED
  // Date would have kept throwing.
  ancestors.add(obj)
  try {
    return walkObject(obj, enc, path, depth)
  } finally {
    ancestors.delete(obj)
  }
}

function walkObject(obj: object, enc: Encoding, path: string, depth: number): Encoded {
  if (_isVNode(obj)) return walkVNode(obj, enc, path, depth)
  if (obj instanceof Date) {
    return { [TAG]: 'd', [VALUE]: obj.toISOString() }
  }
  if (obj instanceof RegExp) {
    return { [TAG]: 'r', [VALUE]: { source: obj.source, flags: obj.flags } }
  }
  if (obj instanceof Map) {
    const entries: Array<[Encoded, Encoded]> = []
    let i = 0
    for (const [k, v] of obj) {
      entries.push([
        walk(k, enc, `${path}.<map-key:${i}>`, depth + 1),
        walk(v, enc, `${path}.<map-value:${i}>`, depth + 1),
      ])
      i++
    }
    return { [TAG]: 'm', [VALUE]: entries }
  }
  if (obj instanceof Set) {
    const arr: Encoded[] = []
    let i = 0
    for (const v of obj) {
      arr.push(walk(v, enc, `${path}.<set:${i}>`, depth + 1))
      i++
    }
    return { [TAG]: 's', [VALUE]: arr }
  }
  if (Array.isArray(obj)) {
    const arr: Encoded[] = []
    // `walk` turns a function, a symbol and `undefined` into `null`, as
    // JSON.stringify does in an array.
    for (let i = 0; i < obj.length; i++) arr.push(walk(obj[i], enc, `${path}[${i}]`, depth + 1))

    return arr
  }

  // Plain object check — anything with a prototype other than
  // `Object.prototype` (and not one of the tagged classes above) is a
  // custom class instance. Fail loud naming the constructor.
  const proto = Object.getPrototypeOf(obj)
  if (proto !== null && proto !== Object.prototype) {
    const ctor = (obj as { constructor?: { name?: string } }).constructor
      ?.name
    throw new IslandPropEncodeError(
      `Cannot encode instance of class \`${ctor ?? '<anonymous>'}\` at "${path}". Class instances lose their prototype across the JSON wire; pass an ID + restore on the client, or convert to a plain object on the caller side.`,
      path,
      enc.islandName,
    )
  }

  // Plain object. Walk own enumerable string-keyed props, skipping the
  // same not-portable types `JSON.stringify` skips.
  const result: Record<string, Encoded> = {}
  let hasOwnTag = false
  for (const [key, val] of Object.entries(obj)) {
    if (key === TAG) hasOwnTag = true
    if (typeof val === 'function' || typeof val === 'symbol' || val === undefined) {
      // Silently dropped — JSON.stringify does the same.
      continue
    }
    setOwn(result, key, walk(val, enc, `${path}.${key}`, depth + 1))
  }

  // If the user's plain object literally has `__pyreon_t` as an own key,
  // wrap it in the `'e'` (escape) marker so the decoder doesn't mistake
  // it for a tagged value. The escape wrapping is the only way to
  // round-trip such an object.
  if (hasOwnTag) {
    return { [TAG]: 'e', [VALUE]: result }
  }
  return result
}

/** An element or a fragment; `''` stands for the fragment symbol. */
function walkVNode(vnode: VNode, enc: Encoding, path: string, depth: number): Encoded {
  const { props, children, key } = vnode
  const type = vnode.type === Fragment ? '' : vnode.type
  if (!enc.jsx || typeof type !== 'string') {
    if (process.env.NODE_ENV !== 'production') {
      // oxlint-disable-next-line no-console
      console.error(
        `[Pyreon] island "${enc.islandName}": the JSX at "${path}" was left out of the props. ` +
          (enc.jsx
            ? 'A component cannot be serialized, only elements and fragments can.'
            : 'The props of a server island travel in a URL, so they carry data only.') +
          ' Pass the data and render it inside the island.',
      )
    }

    return null
  }

  // Without the mark it is the plain object that `walk` encodes key by key.
  return { [TAG]: 'v', [VALUE]: walk({ type, props, children, key }, enc, path, depth) }
}
