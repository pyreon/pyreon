import { batch, type Computed, type ReadonlySignal, type Signal, signal, wrapSignal } from '@pyreon/reactivity'
import { _hasSubscribers } from '@pyreon/reactivity/internal'

/**
 * What a graph knows about each of its ids, followed id by id. The one who writes
 * says which ids it touched, and only their readers run. The other way round, a
 * `computed` per id over the whole list, asks every node and every edge at each
 * step of a drag whether it has changed.
 */
export interface ById<V> {
  /** The value of `id`, to follow, also while there is none. Ask again each time: one that nobody follows may be dropped. */
  of: (id: string) => ReadonlySignal<V>
  /** The value of this id was written. */
  changed: (id: string) => void
  /** Any value may be another one. */
  allChanged: () => void
  /** Ids have left the graph: see {@link forget}. */
  forget: (live: ReadonlyMap<string, unknown>) => void
}

/**
 * Drops what is known by the ids that are not in the graph and that nobody follows. One
 * that is followed stays, because its id may come back. The next reader of a dropped one
 * makes it again.
 */
export function forget(known: Map<string, ReadonlySignal<unknown> & Partial<Pick<Computed<unknown>, 'dispose'>>>, live: ReadonlyMap<string, unknown>): void {
  for (const [id, value] of known) {
    if (live.has(id) || _hasSubscribers(value)) continue
    value.dispose?.()
    known.delete(id)
  }
}

export function byId<V>(valueOf: (id: string) => V): ById<V> {
  const cells = new Map<string, Signal<V>>()

  return {
    of(id) {
      let cell = cells.get(id)
      if (!cell) cells.set(id, (cell = signal(valueOf(id))))

      return cell
    },
    changed: (id) => cells.get(id)?.set(valueOf(id)),
    allChanged() {
      for (const [id, cell] of cells) cell.set(valueOf(id))
    },
    forget: (live) => forget(cells, live),
  }
}

/**
 * `source`, with `after` as a part of every write, and of `trigger()` after a change in
 * place. What `after` brings up to date is so before anybody can read it, also in the
 * middle of a batch.
 */
export function withWrites<T>(source: Signal<T>, after: (next: T, prev: T) => void): Signal<T> {
  const written = wrapSignal(source, {
    set(next) {
      const prev = source.peek()
      if (Object.is(next, prev)) return
      batch(() => {
        source.set(next)
        after(next, prev)
      })
    },
  })
  written.trigger = () =>
    batch(() => {
      source.trigger()
      after(source.peek(), source.peek())
    })

  return written
}

/**
 * `ask()` in a write calls `run` once at the end of the update, when everybody has heard
 * of the write: the rows of an id that left have let go of it.
 */
export function atEndOfUpdate(run: () => void): { ask: () => void; stop: () => void } {
  const asked = signal(0)
  const heard = signal(0)
  // Written while the update tells its readers, `heard` waits behind all of them.
  const stops = [asked.subscribe(() => heard.update((n) => n + 1)), heard.subscribe(run)]

  return {
    ask: () => asked.update((n) => n + 1),
    stop: () => stops.forEach((stop) => stop()),
  }
}

/** A set of ids that is written as a whole: a write tells the ids that came and the ones that went. */
export function idSet(): { ids: Signal<Set<string>>; has: (id: string) => boolean; forget: ById<boolean>['forget'] } {
  const ids: Signal<Set<string>> = withWrites(signal(new Set<string>()), (next, prev) => {
    for (const id of prev) if (!next.has(id)) isIn.changed(id)
    for (const id of next) if (!prev.has(id)) isIn.changed(id)
  })
  const isIn = byId((id) => ids.peek().has(id))

  return { ids, has: (id) => isIn.of(id)(), forget: isIn.forget }
}

export interface ListById<V> {
  list: Signal<V[]>
  /** The item with this id, to follow. */
  of: (id: string) => ReadonlySignal<V | undefined>
  /** The item with this id now. */
  peek: (id: string) => V | undefined
  /**
   * The list, followed for its rows only: a reader runs when an item came, went, moved
   * or is another row (`isSameRow`), and not when one was only replaced in its place.
   */
  rows: () => V[]
  /** The items by id, as they are now. */
  index: ReadonlyMap<string, V>
  forget: ById<V>['forget']
}

/**
 * A list of items that have an id. `idsGone` runs in the write when items may have
 * left. `isSameRow` says whether an item that replaces another one shows in the same row.
 */
export function listById<V>(
  initial: V[],
  idOf: (item: V) => string,
  isSameRow: (a: V, b: V) => boolean,
  idsGone: () => void,
): ListById<V> {
  const index = new Map<string, V>()
  const items = byId((id) => index.get(id))
  const rowsVersion = signal(0)
  // Its own copy: an app may change the array it was given and set a copy of that.
  let known: V[] = []

  const build = (next: V[]): void => {
    index.clear()
    for (const item of next) index.set(idOf(item), item)
    known = next.slice()
  }

  /** The places that hold another item, when the rest is as it was. `null`: some items left or moved. */
  const placesWritten = (next: V[]): number[] | null => {
    // Two items with one id: the last one counts, so the place says nothing.
    if (next.length < known.length || index.size !== known.length) return null
    const places: number[] = []
    const added = new Set<string>()
    for (let i = 0; i < next.length; i++) {
      if (i < known.length) {
        if (next[i] === known[i]) continue
        if (idOf(next[i]!) !== idOf(known[i]!)) return null
      } else {
        const id = idOf(next[i]!)
        if (index.has(id) || added.has(id)) return null
        added.add(id)
      }
      places.push(i)
    }

    return places
  }

  /** Takes the list over. Says whether its rows are others. */
  const takeOver = (next: V[]): boolean => {
    const places = placesWritten(next)
    if (!places) {
      build(next)
      items.allChanged()
      idsGone()

      return true
    }
    let isOtherRow = next.length > known.length
    for (const i of places) {
      const item = next[i]!
      isOtherRow ||= !isSameRow(item, known[i]!)
      known[i] = item
      index.set(idOf(item), item)
      items.changed(idOf(item))
    }

    return isOtherRow
  }

  build(initial)
  const list = withWrites(signal(initial), (next) => {
    if (takeOver(next)) rowsVersion.update((n) => n + 1)
  })

  return {
    list,
    of: items.of,
    peek: (id) => index.get(id),
    rows() {
      rowsVersion()

      return list.peek()
    },
    index,
    forget: items.forget,
  }
}
