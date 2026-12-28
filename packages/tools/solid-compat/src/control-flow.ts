/** `<For>`, `<Index>`, `<Show>`, `<Switch>` and `<Match>` with the props and children they have in Solid. */
import {
  For as CoreFor,
  Match as CoreMatch,
  nativeCompat,
  type VNode,
  type VNodeChild,
} from '@pyreon/core'
import { computed, runUntracked } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { type List, matchRows, type Row } from './rows'

/** A value, or a function that returns it. Solid has only the value, which its compiler keeps live. */
type Live<T> = T | (() => T)
type Nothing = undefined | null | false
type Present<T> = Exclude<T, Nothing | 0 | ''>
type Content<A> = VNodeChild | ((value: A) => VNodeChild)

const read = <T>(source: Live<T>): T => (typeof source === 'function' ? (source as () => T)() : source)

/** Nothing changes during a render on a server. */
const memo = <T>(fn: () => T): (() => T) => (_requestOwner() ? () => runUntracked(fn) : computed(fn))

// ─── For, Index ──────────────────────────────────────────────────────────────

interface ListProps<T> {
  each: Live<List<T>>
  /** Shown while the list is empty. */
  fallback?: VNodeChild
}

export interface ForProps<T> extends ListProps<T> {
  /**
   * Not in Solid: rows belong to this key instead of the item itself. Use it
   * for items that are new objects each time, such as those of a store or a
   * request. A row that stays keeps the item it was made with.
   */
  by?: (item: T) => string | number
  children: (item: T, index: () => number) => VNodeChild
}

export interface IndexProps<T> extends ListProps<T> {
  children: (item: () => T, index: number) => VNodeChild
}

interface ShownRow<L> extends Row<L> {
  id: string | number
}

/** The rows of a list, or the fallback of an empty one. */
function rowsOrFallback<T, R extends ShownRow<unknown>>(
  props: ListProps<T>,
  update: (items: readonly T[]) => R[],
  children: (row: R) => VNodeChild,
): VNodeChild {
  const items = () => read(props.each) || []
  // The renderer takes any child for a row, the type of core's `<For>` only an element.
  const content = CoreFor({ each: () => update(items()), by: ({ id }) => id, children: children as (row: R) => VNode })
  if (props.fallback == null) return content
  const empty = memo(() => items().length === 0)

  return [content, () => (empty() ? props.fallback : null) as VNode | null]
}

/** Solid's `<For>`: an item keeps its row while it is in the list, and `index()` is its place. */
export const For = /* @__PURE__ */ nativeCompat(function For<T>(props: ForProps<T>): VNodeChild {
  type ItemRow = ShownRow<number> & { item: T }
  let rows: ItemRow[] = []
  let made = 0
  const update = (items: readonly T[]): ItemRow[] => {
    const { by } = props
    const keys = by ? items.map((item) => by(item)) : items
    ;({ rows } = matchRows(rows, keys, [...items.keys()], (row, at) => ({
      ...row,
      id: by ? (row.key as string | number) : made++,
      item: items[at] as T,
    })))

    return rows
  }

  return rowsOrFallback(props, update, ({ item, live }) => {
    const { children } = props

    // A row that shows its place is rendered again when it moves.
    return children.length > 1 ? () => children(item, () => live()) as VNode : children(item, () => live())
  })
})

/**
 * Solid's `<Index>`: a place keeps its row while the list is long enough, and
 * `item()` is what is there. Only a row whose item changed is rendered again.
 */
export const Index = /* @__PURE__ */ nativeCompat(function Index<T>(props: IndexProps<T>): VNodeChild {
  type PlaceRow = ShownRow<T> & { id: number }
  let rows: PlaceRow[] = []
  const update = (items: readonly T[]): PlaceRow[] => {
    ;({ rows } = matchRows(rows, [...items.keys()], items, (row, id) => ({ ...row, id })))

    return rows
  }

  return rowsOrFallback(props, update, ({ id, live }) => () => props.children(() => live(), id) as VNode)
})

// ─── Show, Switch, Match ─────────────────────────────────────────────────────

interface Condition<T> {
  when: Live<T>
}

/** A function as the child gets the value: with `keyed` itself, else a function that returns it. */
type Conditional<T> = Condition<T> &
  (
    | { keyed?: false | undefined; children?: Content<() => Present<T>> }
    | { keyed: true; children?: Content<Present<T>> }
  )

export type ShowProps<T> = Conditional<T> & { fallback?: VNodeChild }
export type MatchProps<T> = Conditional<T>

/** A condition with its content. `shown` changes only when the content has to be made again. */
function branch(props: MatchProps<unknown>, children: () => unknown) {
  const value = memo(() => read(props.when))

  return {
    shown: memo(() => (props.keyed ? value() : !!value())),
    content: () => {
      const child = children()
      if (typeof child !== 'function' || child.length === 0) return (child ?? null) as VNodeChild

      let last = runUntracked(value)
      if (props.keyed) return child(last) as VNodeChild

      // What reads it inside may run once more before it is taken away.
      return child(() => (last = value() || last)) as VNodeChild
    },
  }
}

/** Solid's `<Show>`. `when` may also be a function, which keeps it live. */
export const Show = /* @__PURE__ */ nativeCompat(function Show<T>(props: ShowProps<T>): VNodeChild {
  const { shown, content } = branch(props as MatchProps<unknown>, () => props.children)

  return () => (shown() ? content() : (props.fallback ?? null)) as VNode | null
})

/** A branch of `<Switch>`, which reads it. It is core's own, so both kinds of `<Switch>` know it. */
export const Match = CoreMatch as unknown as <T>(props: MatchProps<T>) => VNodeChild

/** Solid's `<Switch>`: the first `<Match>` with a value, or the fallback. */
export const Switch = /* @__PURE__ */ nativeCompat(function Switch(props: {
  fallback?: VNodeChild
  children?: VNodeChild
}): VNodeChild {
  const branches = ([props.children] as unknown[])
    .flat(Number.POSITIVE_INFINITY)
    .filter((child): child is VNode => (child as VNode | null)?.type === CoreMatch)
    // `jsx()` puts the children into the props, `h()` beside them.
    .map(({ props: given, children: [first, ...more] }) =>
      branch(given as unknown as MatchProps<unknown>, () => given.children ?? (more.length ? [first, ...more] : first)),
    )

  return () => {
    const chosen = branches.find(({ shown }) => shown())

    return (chosen ? chosen.content() : (props.fallback ?? null)) as VNode | null
  }
})
