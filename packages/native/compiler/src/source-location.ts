// Where an IR node was written in the source (`line:col`), for a warning raised long after parsing, when the emitter
// meets the node (the struct-literal nil check names the literal it warns about). A side table, so the IR shape and
// the node hashes the synthesized names derive from do not change. Keyed WEAKLY by the node: an entry lives exactly
// as long as its node, so nothing here outlives a compile. A plugin pass runs on a `structuredClone` of the module,
// which `carrySourceLocations` maps entry by entry; a node a pass rebuilds has no entry, and the warning then names
// the function alone.

const locations = new WeakMap<object, string>()
let recorded = false

/** Record that `node` was parsed from `loc` (`line:col`). */
export function recordSourceLocation(node: object, loc: string): void {
  locations.set(node, loc)
  recorded = true
}

/** The `line:col` `node` was parsed from, when it is the parsed node or a clone `carrySourceLocations` mapped. */
export function sourceLocationOf(node: object): string | undefined {
  return locations.get(node)
}

/** Give each node of `to`, a structural clone of `from` (`structuredClone`), the location of its original. */
export function carrySourceLocations(from: unknown, to: unknown): void {
  if (!recorded) return
  const seen = new Set<object>()
  const walk = (a: unknown, b: unknown): void => {
    if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null || seen.has(a)) return
    seen.add(a)
    const loc = locations.get(a)
    if (loc !== undefined) locations.set(b, loc)
    if (a instanceof Map) {
      if (!(b instanceof Map)) return
      for (const [k, v] of a) walk(v, b.get(k))
      return
    }
    if (Array.isArray(a)) {
      if (!Array.isArray(b)) return
      for (let i = 0; i < a.length; i++) walk(a[i], b[i])
      return
    }
    for (const k of Object.keys(a)) walk((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])
  }
  walk(from, to)
}
