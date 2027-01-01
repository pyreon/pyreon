// Facts about IR nodes kept OUTSIDE the IR, in weak side tables keyed by the node: where a node was written in the
// source (`line:col`, for a warning raised long after parsing, when the emitter meets the node), and the facts the
// parse settles for the emitters (see `irSideTable`). A side table leaves the IR shape, and the node hashes the
// synthesized names derive from, unchanged. Keyed WEAKLY by the node: an entry lives exactly as long as its node, so
// nothing here outlives a compile.
//
// A plugin pass runs on a `structuredClone` of the module, and a clone is a NEW set of nodes: a fact keyed by the
// original is not found for its copy. `cloneIr` maps every registered table entry by entry onto the clone
// (a value that holds nodes of the module is mapped to their copies). A node a pass rebuilds has no entry: the
// location warning then names the function alone, and a parse fact reads as not settled. `locatedAs` gives it the
// place, for an error.

import { writtenLocation } from './source-trace'

type SideTable = WeakMap<object, unknown> | WeakSet<object>

// The registered tables: each is a module-level constant registered once when its module loads, so the list is
// bounded by the number of tables in the source and never grows per compile.
const sideTables: SideTable[] = []

/**
 * Register a weak side table of facts about IR nodes, so a plugin pass's `structuredClone` of the module carries its
 * entries to the copies. Returns the table. Every side table the parse fills and an emitter reads must be registered,
 * or the fact is lost whenever a plugin with an IR pass is loaded (every real build loads the first-party plugins).
 */
export function irSideTable<T extends SideTable>(table: T): T {
  sideTables.push(table)

  return table
}

const locations = irSideTable(new WeakMap<object, string>())

/** `made`, a node that stands for `from`, with every fact recorded about that one. */
export function withFactsOf<T extends object>(from: object, made: T): T {
  for (const table of sideTables) {
    if (!table.has(from)) continue
    if (table instanceof WeakSet) table.add(made)
    else table.set(made, table.get(from))
  }

  return made
}

/** Record that `node` was parsed from `loc` (`line:col`). */
export function recordSourceLocation(node: object, loc: string): void {
  locations.set(node, loc)
}

/** The `line:col` `node` was parsed from, when it is the parsed node or a copy `cloneIr` made. */
export function sourceLocationOf(node: object): string | undefined {
  return locations.get(node)
}

/** Where `node` starts in the source. The line is counted only for an error that names it: every expression has one. */
const offsets = irSideTable(new WeakMap<object, number>())

/** Record that `node` was parsed at `offset` of the source. */
export function recordSourceOffset(node: object, offset: number | undefined): void {
  if (offset !== undefined) offsets.set(node, offset)
}

/** The `line:col` in the file as written where the first of `nodes` that was parsed from `text` starts. */
export function placeIn(text: string, ...nodes: readonly object[]): string | undefined {
  const offset = nodes.map((node) => offsets.get(node)).find((at) => at !== undefined)

  return offset === undefined ? undefined : writtenLocation(text, offset)
}

/** Where the first of `nodes` that has a place stands: `Board.tsx:7:3`. */
export type PlaceOf = (...nodes: readonly object[]) => string

/** `to`, which a pass made out of the node `from`, with the place of `from`: an error about it names that place. */
export function locatedAs<T extends object>(from: object, to: T): T {
  recordSourceOffset(to, offsets.get(from))

  return to
}

/** By error, the offset of the innermost node whose emit threw it. */
const thrownAt = new WeakMap<Error, number>()

/** `cause`, thrown while the expression `node` was emitted. The first one that it passes on its way out is what it is about. */
export function thrownIn<T>(node: object, cause: T): T {
  const offset = offsets.get(node)
  if (cause instanceof Error && offset !== undefined && !thrownAt.has(cause)) thrownAt.set(cause, offset)

  return cause
}

/** By parsed module, the text it was parsed from: the offsets count in it. */
const parsedTexts = new WeakMap<object, string>()

/** Record that `module` was parsed from `text`. */
export function recordParsedText(module: object, text: string): void {
  parsedTexts.set(module, text)
}

/** The `line:col` in the file as written that `cause` is about, when a located node of `module` threw it. */
export function errorLocation(cause: unknown, module: object): string | undefined {
  const offset = cause instanceof Error ? thrownAt.get(cause) : undefined
  const text = parsedTexts.get(module)

  return offset === undefined || text === undefined ? undefined : writtenLocation(text, offset)
}

/**
 * A copy of IR, or of parsed nodes, that shares nothing with it: the one way the compiler copies them. `structuredClone`
 * alone leaves out what stands under a symbol key (`binding.ts`) and in the side tables.
 */
export function cloneIr<T>(value: T): T {
  const copy = structuredClone(value)
  carryIrSideTables(value, copy)

  return copy
}

/** Give each node of `to`, a structural clone of `from` (`structuredClone`), every side-table entry and symbol key of its original. */
function carryIrSideTables(from: unknown, to: unknown): void {
  const copies = new Map<object, object>()
  const walk = (a: unknown, b: unknown): void => {
    if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null || copies.has(a)) return
    copies.set(a, b)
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
    // They hold no nodes, so the copy can have the same value.
    for (const k of Object.getOwnPropertySymbols(a)) (b as Record<symbol, unknown>)[k] = (a as Record<symbol, unknown>)[k]
  }
  walk(from, to)
  // A value that is (or lists) nodes of the module names their copies on the clone; anything else is kept as is.
  const remap = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(remap)
    return typeof v === 'object' && v !== null ? (copies.get(v) ?? v) : v
  }
  for (const [a, b] of copies) {
    for (const table of sideTables) {
      if (table instanceof WeakSet) {
        if (table.has(a)) table.add(b)
      } else if (table.has(a)) {
        table.set(b, remap(table.get(a)))
      }
    }
  }
}
