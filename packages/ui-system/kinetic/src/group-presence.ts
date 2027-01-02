import type { VNode } from '@pyreon/core'
import { _isVNodeLike } from '@pyreon/core/internal'
import type { Signal } from '@pyreon/reactivity'
import { computed, runUntracked, signal } from '@pyreon/reactivity'
import { flattenChildren } from './child-shape'

/** One rendered row of a keyed group: present, or leaving until its animation ends. */
export type PresenceEntry = {
  readonly key: string | number
  /** The element from the render that introduced the key (as `<For>` keeps a row). */
  readonly element: VNode
  /** Drives the row's transition: `false` while it leaves. */
  readonly show: Signal<boolean>
  /** Present at the group's first render (animates on mount only with `appear`). */
  readonly initial: boolean
}

type Keyed = { key: string | number; element: VNode }

// Index fallback for a child with no `key`. A string the user's own keys
// (numbers, ids) do not produce, so the two cannot collide.
const indexKey = (index: number): string => `\u0000kinetic-index:${index}`

const keyedChildren = (children: unknown, warnState: { warned: boolean }): Keyed[] => {
  const out: Keyed[] = []
  const seen = new Set<string | number>()
  const list = flattenChildren(children)
  for (let i = 0; i < list.length; i++) {
    const element = list[i] as VNode
    // A VNode and a compiled keyed element (`_tpl` item) both carry `key`;
    // server raw HTML has none. In a Solid app `key` is a prop like any other.
    const own = element.key ?? (element.props as { key?: string | number } | undefined)?.key ?? null
    const key = own ?? indexKey(i)
    if (seen.has(key)) {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          `[Pyreon] kinetic group: duplicate key "${String(key)}". Give each child a unique \`key\`; the duplicate is skipped.`,
        )
      }
      continue
    }
    if (
      own == null &&
      _isVNodeLike(element) &&
      !warnState.warned &&
      process.env.NODE_ENV !== 'production'
    ) {
      // A VNode and a compiled element carry the key written on them; server
      // raw HTML never does (a keyed root stays a VNode on the server), so it
      // is not asked for one. Without a key the row is tracked by POSITION,
      // which animates the wrong row when a list changes.
      warnState.warned = true
      console.warn(
        '[Pyreon] kinetic group: a child has no `key`, so it is tracked by its position. Give every child of a group a stable `key` (e.g. `<li key={item.id}>`).',
      )
    }
    seen.add(key)
    out.push({ key, element })
  }

  return out
}

/**
 * The order to render after a change: the new children in their new order,
 * with each LEAVING row kept just before the row it preceded last time (the
 * merge react-transition-group uses), so a removed row animates out in place.
 */
const mergeOrder = (previous: PresenceEntry[], next: Keyed[], nextKeys: Set<string | number>): (string | number)[] => {
  const leavingBefore = new Map<string | number, (string | number)[]>()
  let pending: (string | number)[] = []
  for (const entry of previous) {
    if (nextKeys.has(entry.key)) {
      if (pending.length > 0) {
        leavingBefore.set(entry.key, pending)
        pending = []
      }
    } else {
      pending.push(entry.key)
    }
  }
  const order: (string | number)[] = []
  for (const { key } of next) {
    const before = leavingBefore.get(key)
    if (before) order.push(...before)
    order.push(key)
  }
  order.push(...pending)

  return order
}

/**
 * Key-based presence for `<TransitionGroup>` and `kinetic(tag).group()`.
 *
 * Each key keeps ONE row for as long as it is on screen: a new key adds a row
 * that enters, a removed key flips its row's `show` to `false` so it leaves,
 * and `leave(entry)` (called from the row's `onAfterLeave`) drops the row once
 * its animation has finished. A key that comes back while leaving re-enters
 * the same row. Render `entries` with `<For by={(entry) => entry}>`: an entry is
 * the same object for as long as its row stays, so that row is never rebuilt. Not
 * by its key: a key that comes back after its row has left gets a new entry, also
 * when the list has not taken the old row away yet.
 *
 * Must be called during component setup.
 */
export const createGroupPresence = (
  children: () => unknown,
): {
  entries: () => PresenceEntry[]
  leave: (entry: PresenceEntry) => void
} => {
  const byKey = new Map<string | number, PresenceEntry>()
  const warnState = { warned: false }
  const make = (child: Keyed, initial: boolean): PresenceEntry => {
    const entry: PresenceEntry = {
      key: child.key,
      element: child.element,
      show: signal(true),
      initial,
    }
    byKey.set(child.key, entry)
    return entry
  }

  const wanted = computed(() => keyedChildren(children(), warnState))
  let rows = runUntracked(wanted).map((child) => make(child, true))
  const gone = signal(0)

  // The list itself decides here, in its own run, which rows leave and enter: it owns the rows, so what is in a row
  // waits for that, and a row whose data goes together with it rests in time.
  const entries = (): PresenceEntry[] => {
    gone()
    const next = wanted()
    const nextKeys = new Set(next.map((child) => child.key))
    for (const child of next) if (!byKey.has(child.key)) make(child, false)
    for (const entry of byKey.values()) entry.show.set(nextKeys.has(entry.key))
    rows = mergeOrder(rows, next, nextKeys).map((key) => byKey.get(key) as PresenceEntry)

    return rows
  }

  const leave = (entry: PresenceEntry): void => {
    // Re-added while leaving: the row stays and enters again.
    if (entry.show.peek()) return
    if (byKey.get(entry.key) !== entry) return
    byKey.delete(entry.key)
    rows = rows.filter((row) => row !== entry)
    gone.update((n) => n + 1)
  }

  return { entries, leave }
}
