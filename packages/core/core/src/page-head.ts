import { createContext } from './context'

/**
 * What `@pyreon/router` and `@pyreon/head` share about the head of the page, without depending on each other: the title of
 * a route (`meta.title`) is an entry of the head like one that a component makes with `useHead()`.
 */

/** What the view of a route adds to the head. `@pyreon/head`'s entries have this shape. */
export interface _TitleEntry {
  tags: { tag: 'title'; key: string; children: string; route?: string }[]
  isOut?: (() => boolean) | undefined
}

/** The head of the page, as far as a view uses it. `sync` is there when something writes it to the document. */
export interface _TitleHead {
  add(id: symbol, entry: _TitleEntry): void
  remove(id: symbol): void
  /** The title that counts now. */
  titleNow?(): { title?: unknown }
  sync?: (() => void) | undefined
  /** `remove`, `add` and `sync` in one, for an entry that has nothing but a title: what is said anew counts most. */
  retitle?: ((id: symbol, entry: _TitleEntry) => void) | undefined
  /** It does not write yet: the page is still being built. */
  waits?: unknown
}

/** The head around a component. `@pyreon/head` exports it as `HeadContext`. */
export const _HeadContext = /* @__PURE__ */ createContext<_TitleHead | null>(null)

/** Hands the titles of the views that are there already to a head that comes with the first `useHead()` of the app. */
export const _RouteTitles = /* @__PURE__ */ createContext<((head: _TitleHead) => void) | null>(null)

/** Whether the part of the page around is hidden (a tab that is not selected): what it says is not the title of the page. */
export const _HiddenPart = /* @__PURE__ */ createContext<(() => boolean) | null>(null)
