/** `keys` of `query` as `k=v` pairs, sorted; a key the query lacks is the bare name. */
export function encodeQueryKeys(keys: Iterable<string>, query: Record<string, string>): string {
  let out = ''
  for (const k of [...keys].sort()) {
    const v = Object.hasOwn(query, k) ? query[k] : undefined
    out += `${out === '' ? '' : '&'}${encodeURIComponent(k)}${v === undefined ? '' : `=${encodeURIComponent(v)}`}`
  }

  return out
}
