import type { Computed, Signal } from '@pyreon/reactivity'
import { computed, signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import { startsOver } from './start-over'

export interface FieldArrayItem<T> {
  /** Stable key for keyed rendering. */
  key: number
  /** Reactive value for this item. */
  value: Signal<T>
}

export interface UseFieldArrayResult<T> {
  /** Reactive list of items with stable keys. */
  items: Signal<FieldArrayItem<T>[]>
  /** Number of items. */
  length: Computed<number>
  /** Append a new item to the end. */
  append: (value: T) => void
  /** Prepend a new item to the start. */
  prepend: (value: T) => void
  /** Insert an item at the given index. */
  insert: (index: number, value: T) => void
  /** Remove the item at the given index. */
  remove: (index: number) => void
  /** Update the value of an item at the given index. */
  update: (index: number, value: T) => void
  /** Move an item from one index to another. */
  move: (from: number, to: number) => void
  /** Swap two items by index. */
  swap: (indexA: number, indexB: number) => void
  /** Replace all items. */
  replace: (values: T[]) => void
  /**
   * All current values as a plain array. Reactive: reads `items()` and each
   * item's `value()`, so a computed/effect over it re-runs on any change.
   * Use `untrack(() => arr.values())` for a one-off snapshot inside an effect.
   */
  values: () => T[]
}

/** Makes the items of one list. Its keys go on after a sign-out: a new row is never taken for an old one. */
function itemMaker<T>(): (value: T) => FieldArrayItem<T> {
  let nextKey = 0

  return (value) => ({ key: nextKey++, value: signal(value) })
}

/** Outside the hook, so that it does not hold the list (see `startsOver`). */
const backTo =
  <T>(initial: T[], makeItem: (value: T) => FieldArrayItem<T>) =>
  (items: Signal<FieldArrayItem<T>[]>): void =>
    items.set(initial.map(makeItem))

/**
 * Manage a dynamic array of form fields with stable keys.
 *
 * @example
 * const tags = useFieldArray<string>([])
 * tags.append('typescript')
 * tags.append('pyreon')
 * // tags.items() — array of { key, value } for keyed rendering
 */
export function useFieldArray<T>(initial: T[] = []): UseFieldArrayResult<T> {
  return _lasting(useFieldArray, null, () => makeFieldArray(initial))
}

function makeFieldArray<T>(initial: T[]): UseFieldArrayResult<T> {
  const makeItem = itemMaker<T>()
  const items = signal<FieldArrayItem<T>[]>(initial.map(makeItem))
  // The rows are what the user typed: a list that stays on the page starts again at a sign-out.
  startsOver(items, backTo(initial, makeItem))
  // Gated: `items` changes identity on every move/swap/edit while the COUNT is
  // unchanged, and a bare computed notifies on each one. The body is a property
  // read, so the laziness `equals` costs us here is worth nothing.
  const length = computed(() => items().length, { equals: Object.is })

  return {
    items,
    length,

    append(value: T) {
      items.update((arr) => [...arr, makeItem(value)])
    },

    prepend(value: T) {
      items.update((arr) => [makeItem(value), ...arr])
    },

    insert(index: number, value: T) {
      items.update((arr) => {
        const next = [...arr]
        next.splice(index, 0, makeItem(value))
        return next
      })
    },

    remove(index: number) {
      items.update((arr) => arr.filter((_, i) => i !== index))
    },

    update(index: number, value: T) {
      const current = items.peek()
      const item = current[index]
      if (item) {
        item.value.set(value)
      }
    },

    move(from: number, to: number) {
      items.update((arr) => {
        const next = [...arr]
        const [item] = next.splice(from, 1)
        if (item) next.splice(to, 0, item)
        return next
      })
    },

    swap(indexA: number, indexB: number) {
      items.update((arr) => {
        const next = [...arr]
        const a = next[indexA]
        const b = next[indexB]
        if (a && b) {
          next[indexA] = b
          next[indexB] = a
        }
        return next
      })
    },

    replace(values: T[]) {
      items.set(values.map(makeItem))
    },

    // Tracked: reads `items()` and every `item.value()`, so a computed/effect
    // over `values()` re-runs on append/remove/move/replace AND on an item's
    // `value.set(...)` / `update(...)` — the same contract as `form.values()`.
    values() {
      return items().map((item) => item.value())
    },
  }
}
