/** `<For>`, `<Index>`, `<Show>`, `<Switch>` and `<Match>` with the props and children they have in Solid. */
import {
  For as CoreFor,
  h,
  makeReactiveProps,
  Match as CoreMatch,
  nativeCompat,
  type Props,
  type VNode,
  type VNodeChild,
} from '@pyreon/core'
import { runUntracked } from '@pyreon/reactivity'
import { children } from './children'
import { derived, ownContent, runBody } from './owner'
import { isHeld, runHeld } from './resource'
import { type List, matchLiveRows, readLive, type Row, trackAll } from './rows'

/** A value, or a function that returns it. Solid has only the value, which its compiler keeps live. */
type Live<T> = T | (() => T)
type Nothing = undefined | null | false
type Present<T> = Exclude<T, Nothing | 0 | ''>
type Content<A> = VNodeChild | ((value: A) => VNodeChild)

const read = <T>(source: Live<T>): T => (typeof source === 'function' ? (source as () => T)() : source)

/** Where a page waits for its data, a row or a branch waits for that of its own function, as a component does. */
const Waits = /* @__PURE__ */ nativeCompat(({ make }: { make: () => VNodeChild }): VNodeChild => runBody(() => runHeld(make)))

/** What a function in the children makes. It is called once, and nothing follows what it reads itself. */
function call(make: () => VNodeChild): VNodeChild {
  const once = (): VNodeChild => runUntracked(make)

  return isHeld() ? h(Waits, { make: once }) : ownContent(once)
}

// ─── For, Index ──────────────────────────────────────────────────────────────

interface ListProps<T> {
  each: Live<List<T>>
  /** Shown while the list is empty. */
  fallback?: VNodeChild
}

export interface ForProps<T> extends ListProps<T> {
  /**
   * Not in Solid: rows belong to this key instead of the item itself. Use it
   * for items that are new objects each time, such as those of a request. A
   * row that stays keeps the item it was made with.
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
  make: (row: R) => VNodeChild,
): VNodeChild {
  const items = () => read(props.each) || []
  const content = CoreFor({
    each: () => {
      const list = items()
      trackAll(list)

      return runUntracked(() => update(list))
    },
    by: ({ id }) => id,
    // The renderer takes any child for a row, the type of core's `<For>` only an element.
    children: ((row: R) => call(() => make(row))) as (row: R) => VNode,
  })
  if (props.fallback == null) return content
  const isEmpty = derived(() => items().length === 0)

  return [content, () => ownContent(() => (isEmpty() ? props.fallback : null)) as VNode | null]
}

/** Solid's `<For>`: an item keeps its row while it is in the list, and `index()` is its place. */
export function For<T>(props: ForProps<T>): VNodeChild {
  type ItemRow = ShownRow<number> & { item: T }
  let rows: ItemRow[] = []
  let made = 0
  const update = (items: readonly T[]): ItemRow[] => {
    const { by } = props
    const keys = by ? items.map((item) => by(item)) : items
    rows = matchLiveRows(rows, keys, [...items.keys()], (row, at) => ({
      ...row,
      id: by ? (row.key as string | number) : made++,
      item: items[at] as T,
    }))

    return rows
  }

  return rowsOrFallback(props, update, (row) => props.children(row.item, readLive(row)))
}

/** Solid's `<Index>`: a place keeps its row while the list is long enough, and `item()` is what is there. */
export function Index<T>(props: IndexProps<T>): VNodeChild {
  type PlaceRow = ShownRow<T> & { id: number }
  let rows: PlaceRow[] = []
  const update = (items: readonly T[]): PlaceRow[] => {
    rows = matchLiveRows(rows, [...items.keys()], items, (row, id) => ({ ...row, id }))

    return rows
  }

  return rowsOrFallback(props, update, (row) => props.children(readLive(row), row.id))
}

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

interface Chosen {
  branch: MatchProps<unknown>
  value: unknown
}

/** Nothing follows it, as in Solid: props from a spread look for it in all their sources. */
const isKeyed = (branch: MatchProps<unknown>): boolean => runUntracked(() => !!branch.keyed)

/** The content of the first branch with a value. It is made again only when another branch is chosen, or with `keyed` another value. */
function choose(branches: () => readonly MatchProps<unknown>[], fallback: () => VNodeChild): () => VNode | null {
  let last: Chosen | undefined
  const chosen = derived((): Chosen | undefined => {
    for (const branch of branches()) {
      const value = read(branch.when)
      if (!value) continue
      if (last?.branch !== branch || (isKeyed(branch) && last.value !== value)) last = { branch, value }

      return last
    }

    return (last = undefined)
  })

  return () =>
    ownContent(() => {
      const now = chosen()

      return now ? contentOf(now) : (fallback() ?? null)
    }) as VNode | null
}

function contentOf({ branch, value }: Chosen): VNodeChild {
  const child = branch.children as VNodeChild | ((value: unknown) => VNodeChild)
  if (typeof child !== 'function' || child.length === 0) return (child ?? null) as VNodeChild
  if (isKeyed(branch)) return call(() => child(value))

  return call(() => {
    let last = value

    // What reads it inside may run once more before it is taken away.
    return child(derived(() => (last = read(branch.when) || last)))
  })
}

/** Solid's `<Show>`. `when` may also be a function, which keeps it live. */
export function Show<T>(props: ShowProps<T>): VNodeChild {
  const branches = [props as MatchProps<unknown>]

  return choose(() => branches, () => props.fallback)
}

/** A branch of `<Switch>`, which reads it. It is core's own, so both kinds of `<Switch>` know it. */
export const Match = CoreMatch as unknown as <T>(props: MatchProps<T>) => VNodeChild

/** `jsx()` puts the children into the props, `h()` beside them. */
function branchOf({ props, children: beside }: VNode): MatchProps<unknown> {
  const given = beside.length > 0 && !('children' in props) ? { ...props, children: beside.length > 1 ? beside : beside[0] } : props

  return makeReactiveProps(given as Props) as unknown as MatchProps<unknown>
}

/** Solid's `<Switch>`: the first `<Match>` with a value, or the fallback. */
export function Switch(props: { fallback?: VNodeChild; children?: VNodeChild }): VNodeChild {
  const shown = children(() => props.children)
  let last: { match: VNode; branch: MatchProps<unknown> }[] = []
  const branches = derived(() => {
    const matches = shown.toArray().filter((child): child is VNode => (child as VNode | null)?.type === CoreMatch)
    // The same `<Match>` at the same place is the same branch.
    last = matches.map((match, at) => (last[at]?.match === match ? last[at] : { match, branch: branchOf(match) }))

    return last.map(({ branch }) => branch)
  })

  return choose(branches, () => props.fallback)
}
