import { type Signal, signal } from '@pyreon/reactivity'

/** What Solid takes for a list: nothing at all is an empty one. */
export type List<T> = readonly T[] | undefined | null | false

export interface Row<L> {
  /** What the row belongs to: the item, its `by` key, or a place in the list. */
  key: unknown
  /** What may change while the row stays: its place, or the item at its place. */
  live: Signal<L>
}

/**
 * The rows for a list. A key keeps its row while it is in the list, one that is
 * there twice has two. `gone` are the rows that are not used any more.
 */
export function matchRows<L, R extends Row<L>>(
  old: readonly R[],
  keys: readonly unknown[],
  lives: readonly L[],
  create: (row: Row<L>, at: number) => R,
): { rows: R[]; gone: R[] } {
  const free = new Map<unknown, R[]>()
  for (const row of old) {
    const same = free.get(row.key)
    if (same) same.push(row)
    else free.set(row.key, [row])
  }
  const rows = keys.map((key, at) => {
    const live = lives[at] as L
    const row = free.get(key)?.shift()
    if (!row) return create({ key, live: signal(live) }, at)
    row.live.set(live)

    return row
  })

  return { rows, gone: [...free.values()].flat() }
}
