/**
 * Whether a merge may go INTO `v`, key by key. Not when `v` is a VNode, which
 * carries the `$$pyreon` mark (`vnode-mark.ts` in `@pyreon/core`): a VNode is
 * one value, so a merge replaces it as a whole. Merging would keep the mark and
 * put data inside it, and a plain object is text, whatever its keys are. The
 * mark is the symbol: data may have a key of that name, and it merges.
 *
 * In this package because every merge in the framework sits above it.
 */
export function _isMergeable(v: object): boolean {
  return typeof (v as { $$pyreon?: unknown }).$$pyreon !== 'symbol'
}

/**
 * What a deep merge goes into: an object literal or `Object.create(null)`.
 * An array, a class instance, a Map, a Date, a DOM element and JSX are replaced.
 */
export function _isPlainRecord(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object') return false
  const proto = Object.getPrototypeOf(v)

  return (proto === null || proto === Object.prototype) && _isMergeable(v)
}
