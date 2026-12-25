import { batch, type Signal, signal } from '@pyreon/reactivity'
import type { Atom } from '@tanstack/store'

/**
 * The atom that holds `table.options`. Whoever reads an option through it follows that option, not the whole object:
 * table-core reads single options all over (`table.options.columns` for the context of a header, `enableSorting` for
 * `getCanSort()`), and the object is a new one each time the data changes. With one signal for all of it a header was
 * rendered again with every answer of the server.
 *
 * What it hands out is a view that stays the same object. Read as a whole (a spread, `in`, `Object.keys`), it follows
 * the set of options too.
 */
export function optionsAtom<T>(initial: T & object): Atom<T> {
  let current = initial
  // One per option that somebody has read: as many as there are options, for as long as the table.
  const readers = new Map<PropertyKey, Signal<number>>()
  const names = signal(0)
  const observers = signal(0)
  const wake = (s: Signal<number>): void => s.update((n) => n + 1)

  const view: T & object = new Proxy({} as T & object, {
    get(_, key) {
      let reader = readers.get(key)
      if (reader === undefined) readers.set(key, (reader = signal(0)))
      reader()

      return Reflect.get(current, key)
    },
    // `table.options.meta = …` writes to the options in use, and wakes who reads that one.
    set(_, key, value) {
      const [isNew, before] = [!Object.hasOwn(current, key), Reflect.get(current, key)]
      if (!Reflect.set(current, key, value)) return false
      const reader = readers.get(key)
      batch(() => {
        if (reader !== undefined && !Object.is(before, value)) wake(reader)
        if (isNew) wake(names)
      })

      return true
    },
    has(_, key) {
      names()

      return Reflect.has(current, key)
    },
    ownKeys() {
      names()

      return Reflect.ownKeys(current)
    },
    getOwnPropertyDescriptor: (_, key): PropertyDescriptor | undefined =>
      Object.hasOwn(current, key)
        ? { value: Reflect.get(view, key), configurable: true, enumerable: true, writable: true }
        : undefined,
  })

  return {
    get: () => view,
    set: (next: T | ((prev: T) => T)) => {
      // The options are an object, before and after.
      const value = (typeof next === 'function' ? (next as (prev: T) => T)(view) : next) as T & object
      const before = current
      if (value === before || value === view) return
      current = value
      batch(() => {
        for (const [key, reader] of readers) {
          if (!Object.is(Reflect.get(before, key), Reflect.get(value, key))) wake(reader)
        }
        const keys = Reflect.ownKeys(value)
        if (keys.length !== Reflect.ownKeys(before).length || keys.some((key) => !Object.hasOwn(before, key))) wake(names)
        wake(observers)
      })
    },
    subscribe: ((observer: ((value: T) => void) | { next?: (value: T) => void }) => {
      const next = typeof observer === 'function' ? observer : observer.next?.bind(observer)

      return { unsubscribe: observers.subscribe(() => next?.(view)) }
    }) as Atom<T>['subscribe'],
  }
}
