import { type Signal, signal } from '@pyreon/reactivity'

/** What Solid takes for a list: nothing at all is an empty one. */
export type List<T> = readonly T[] | undefined | null | false

/** A read of it follows all of a store object at once, and gives the object. Solid has it under this name. */
export const $TRACK = Symbol('solid-track')

/** Follow all places of a list. One of a store has a signal for that, so nobody has to follow each of them. */
export const trackAll = (items: readonly unknown[]): void => void (items as unknown as Record<symbol, unknown>)[$TRACK]

/**
 * The rows for a list. A key keeps its row while it is in the list, one that is there twice has two. `gone` are the rows that
 * are not used any more.
 */
export function matchRows<R extends { key: unknown }>(
  old: readonly R[],
  keys: readonly unknown[],
  create: (key: unknown, at: number) => R,
): { rows: R[]; gone: R[] } {
  const free = new Map<unknown, R[]>()
  for (const row of old) {
    const same = free.get(row.key)
    if (same) same.push(row)
    else free.set(row.key, [row])
  }
  const rows = keys.map((key, at) => free.get(key)?.shift() ?? create(key, at))

  return { rows, gone: [...free.values()].flat() }
}

export interface Row<L> {
  /** What the row belongs to: the item, its `by` key, or a place in the list. */
  key: unknown
  /** What may change while the row stays: its place, or the item at its place. */
  live: Signal<L>
}

/** The rows for a list, each with what is live in it. */
export function matchLiveRows<L, R extends Row<L>>(
  old: readonly R[],
  keys: readonly unknown[],
  lives: readonly L[],
  create: (row: Row<L>, at: number) => R,
): { rows: R[]; gone: R[] } {
  const matched = matchRows(old, keys, (key, at) => create({ key, live: signal(lives[at] as L) }, at))
  for (const [at, row] of matched.rows.entries()) row.live.set(lives[at] as L)

  return matched
}
