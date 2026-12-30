import { type Signal, signal } from '@pyreon/reactivity'
import { counted } from './reads'

/** What Solid takes for a list: nothing at all is an empty one. */
export type List<T> = readonly T[] | undefined | null | false

/** A read of it follows all of a store object at once, and gives the object. Solid has it under this name. */
export const $TRACK = Symbol('solid-track')

/** Follow all places of a list. One of a store has a signal for that, so nobody has to follow each of them. */
export const trackAll = (items: readonly unknown[]): void => void (items as unknown as Record<symbol, unknown>)[$TRACK]

/**
 * The rows for a list. A key keeps its row while it is in the list, one that is there twice has two. `end` gets the rows that
 * are not used any more, before `take` gives the ones that are shown, in the order of the list.
 */
export function matchRows<R extends { key: unknown }>(
  old: readonly R[],
  keys: readonly unknown[],
  take: (row: R | undefined, key: unknown, at: number) => R,
  end?: (row: R) => void,
): R[] {
  const free = new Map<unknown, R[]>()
  for (const row of old) {
    const same = free.get(row.key)
    if (same) same.push(row)
    else free.set(row.key, [row])
  }
  const kept = keys.map((key) => free.get(key)?.shift())
  if (end) for (const row of [...free.values()].flat()) end(row)

  return kept.map((row, at) => take(row, keys[at], at))
}

export interface Row<L> {
  /** What the row belongs to: the item, its `by` key, or a place in the list. */
  key: unknown
  /** What may change while the row stays: its place, or the item at its place. */
  live: Signal<L>
}

/** What the app gets for it. */
export const readLive = <L>({ live }: Row<L>): (() => L) => counted(() => live())

/** The rows for a list, each with what is live in it. */
export function matchLiveRows<L, R extends Row<L>>(
  old: readonly R[],
  keys: readonly unknown[],
  lives: readonly L[],
  create: (row: Row<L>, at: number) => R,
  end?: (row: R) => void,
): R[] {
  const take = (row: R | undefined, key: unknown, at: number): R => {
    const live = lives[at] as L
    row?.live.set(live)

    return row ?? create({ key, live: signal(live) }, at)
  }

  return matchRows(old, keys, take, end)
}
