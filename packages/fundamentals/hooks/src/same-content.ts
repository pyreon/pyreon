const isPlain = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) return false
  const proto: unknown = Object.getPrototypeOf(value)

  return proto === Object.prototype || proto === Array.prototype || proto === null
}

/**
 * Do two values say the same? Every run of a React component makes its objects, lists and functions anew:
 * `usePrevious(() => ({ query }))`. Taken for a change, each run would ask for the next one, without end. So the content of
 * plain objects and lists counts, and the time of a date. Anything else is the same only when it is identical.
 *
 * `byCode`: a function is the same when its code is. Two filters of one factory, or two signals, have the same code, so this is
 * only for a caller that shows no wrong value when it takes one for the other.
 */
export function sameContent(a: unknown, b: unknown, byCode = false): boolean {
  if (Object.is(a, b)) return true
  if (byCode && typeof a === 'function' && typeof b === 'function') return String(a) === String(b)
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()
  if (!isPlain(a) || !isPlain(b) || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)

  return keys.length === Object.keys(b).length && keys.every((key) => key in b && sameContent(a[key], b[key], byCode))
}
