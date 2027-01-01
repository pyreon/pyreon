---
title: "@pyreon/virtual — API Reference"
description: "Pyreon adapter for TanStack Virtual — element-scoped and window-scoped virtualization"
---

> **Generated** from `virtual`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [virtual](/docs/virtual).

Reactive TanStack Virtual adapter for Pyreon. Signal-driven virtualizer that returns reactive `virtualItems`, `totalSize`, and `isScrolling` signals plus a fine-grained per-index `item(index)` accessor for dynamically-measured lists. Supports element-scoped (`useVirtualizer`) and window-scoped (`useWindowVirtualizer`) variants. Because Pyreon renders without a virtual DOM, a scroll patches only the entering/leaving rows (staying rows do zero work) — where a virtual-DOM adapter re-renders its virtualizer component and reconciles the whole visible window. SSR-safe — window virtualizer checks for browser environment before attaching scroll listeners.

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

DOM virtualization (scroll containers, measured rows). Native lists are lazy by construction: render the rows with a `<For>` directly in a `<Scroll>` (LazyVStack on iOS, LazyColumn on Android), beside a header or a footer if there is one, and no virtualizer is needed. Do not nest that `<For>` deeper inside the `<Scroll>`: Compose rejects a lazy list inside a scrolling Column at measure time.

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- useVirtualizer — element-scoped with reactive virtualItems, totalSize, isScrolling
- useWindowVirtualizer — window-scoped variant with SSR-safe browser checks
- item(index) — fine-grained per-index start/size/lane accessors (dynamic sizing, zero-cost until used)
- Signal-driven count for reactive list lengths; a changed estimateSize applies after instance.measure()
- Fixed-size, known-variable, and dynamic (measureElement) sizing; horizontal + masonry lanes
- scrollToIndex / scrollToOffset for programmatic scrolling
- more: loadMore(query) — infinite lists load the next page near the end; a useInfiniteQuery() result fits as is (structural, no dependency on @pyreon/query); the loader ships only with loadMore
- TanStack Virtual core utilities re-exported for convenience

## Complete example

A full, end-to-end usage of the package:

```tsx
import { useVirtualizer, useWindowVirtualizer } from '@pyreon/virtual'
import { signal } from '@pyreon/reactivity'

// Element-scoped virtualizer — attach to a scrollable container
const items = signal(Array.from({ length: 10000 }, (_, i) => ({ id: i, label: `Item ${i}` })))

const MyList = () => {
  let scrollRef!: HTMLElement

  const virtualizer = useVirtualizer(() => ({
    count: items().length,             // read a signal here → reactive
    getScrollElement: () => scrollRef,
    estimateSize: () => 35,            // px per row
    overscan: 5,                       // render 5 extra items above/below viewport
  }))

  return (
    <div ref={(el) => (scrollRef = el)} style="height: 400px; overflow: auto">
      <div style={() => `height: ${virtualizer.totalSize()}px; position: relative`}>
        <For each={() => virtualizer.virtualItems()} by={(item) => item.index}>
          {(item) => (
            <div
              style={() => `position: absolute; top: ${item.start}px; height: ${item.size}px; width: 100%`}
            >
              {items()[item.index].label}
            </div>
          )}
        </For>
      </div>
    </div>
  )
}

// Window-scoped virtualizer — scrolls with the page
const WindowList = () => {
  const virtualizer = useWindowVirtualizer(() => ({
    count: items().length,
    estimateSize: () => 50,
  }))

  return (
    <div style={() => `height: ${virtualizer.totalSize()}px; position: relative`}>
      <For each={() => virtualizer.virtualItems()} by={(item) => item.index}>
        {(item) => (
          <div style={() => `position: absolute; top: ${item.start}px; height: ${item.size}px`}>
            {items()[item.index].label}
          </div>
        )}
      </For>
    </div>
  )
}
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`useVirtualizer`](#usevirtualizer-hook) | hook | Create an element-scoped virtualizer. |
| [`useWindowVirtualizer`](#usewindowvirtualizer-hook) | hook | Create a window-scoped virtualizer that uses the browser window as the scroll container. |
| [`loadMore`](#loadmore-function) | function | Load the next page of an infinite list: `more: loadMore(query)` with a `@pyreon/query` `useInfiniteQuery()` result as is… |
| [`Virtualizer`](#virtualizer-class) | class | The `@tanstack/virtual-core` engine `useVirtualizer`/`useWindowVirtualizer` build on top of, re-exported for… |

## API

### `useVirtualizer` `hook`

```ts
(options: UseVirtualizerOptions) => UseVirtualizerResult
```

Create an element-scoped virtualizer. Attach to a scrollable container via `getScrollElement`. Returns reactive `virtualItems()`, `totalSize()`, and `isScrolling()` signals; a fine-grained per-index `item(index)` accessor (`start`/`size`/`lane`); plus `instance.scrollToIndex()` / `scrollToOffset()`. The options function tracks the signals it reads: a changed `count` recalculates at once, while a changed `estimateSize` result applies after `instance.measure()` (estimated sizes are cached). Render rows with a keyed `<For by={row => row.index}>` so a scroll patches only the entering/leaving rows — staying rows do zero work.

**Example**

```tsx
const virtualizer = useVirtualizer(() => ({
  count: items().length,          // signal read inside the thunk → reactive
  getScrollElement: () => scrollRef,
  estimateSize: () => 35,
  overscan: 5,
}))

// Fixed-size list: read the captured item directly (start is invariant per index).
<For each={() => virtualizer.virtualItems()} by={(row) => row.index}>
  {(row) => <div style={() => `transform: translateY(${row.start}px)`}>{row.index}</div>}
</For>
```

**Common mistakes**

- Forgetting to set a fixed height on the scroll container — without overflow&#58;auto + a height, the virtualizer has no viewport to measure
- Passing options as a plain object instead of a function — useVirtualizer takes a thunk `() => ({ ... })`, so signal reads inside it (e.g. `count: items().length`) are tracked and the virtualizer updates when the list changes
- Reading virtualItems() outside a reactive scope — captures the initial window only, never updates on scroll
- Rendering virtualItems with an UNKEYED .map() — it re-mounts every visible row on every scroll; a keyed &lt;For by=&#123;row =&gt; row.index&#125;&gt; (or a .map() whose rows carry key=&#123;row.index&#125;, which reconciles the same way) reuses staying rows so only entering/leaving rows touch the DOM
- Reading a captured `<For>` item.start for DYNAMICALLY-measured lists (measureElement) — a staying row is NOT re-rendered when a remeasure above it shifts its position, so it goes stale. Use item(row.index).start() (a per-index signal) instead — required for dynamic sizing, still fine-grained
- Passing a `styled()` scroll container `innerRef` instead of `ref` — a styled component forwards plain `ref` to its DOM node; innerRef is a silent no-op there, so getScrollElement returns null and the list renders ZERO rows

**See also:** `useWindowVirtualizer` · `loadMore`

---

### `useWindowVirtualizer` `hook`

```ts
(options: UseWindowVirtualizerOptions) => UseWindowVirtualizerResult
```

Create a window-scoped virtualizer that uses the browser window as the scroll container. SSR-safe — checks for browser environment before attaching scroll listeners. Same return shape as `useVirtualizer` (virtualItems, totalSize, isScrolling, scrollToIndex). Use for long page-level lists where the entire page scrolls.

**Example**

```tsx
const virtualizer = useWindowVirtualizer(() => ({
  count: items().length,
  estimateSize: () => 50,
}))

<div style={() => `height: ${virtualizer.totalSize()}px; position: relative`}>
  <For each={() => virtualizer.virtualItems()} by={(item) => item.index}>
    {(item) => <div style={() => `position: absolute; top: ${item.start}px`}>Row {item.index}</div>}
  </For>
</div>
```

**Common mistakes**

- Using useWindowVirtualizer inside a scrollable container that is not the window — use useVirtualizer with getScrollElement instead
- Forgetting to position items absolutely inside a relative container with the total height — items overlap or collapse

**See also:** `useVirtualizer`

---

### `loadMore` `function`

```ts
(source: VirtualMoreSource, options?: { threshold?: number }) => LoadMore — VirtualMoreSource is { hasNextPage(): boolean; isFetchingNextPage(): boolean; fetchNextPage(): unknown; isFetching?(): boolean; isError?(): boolean }; pass the result as the `more` option of useVirtualizer / useWindowVirtualizer
```

Load the next page of an infinite list: `more: loadMore(query)` with a `@pyreon/query` `useInfiniteQuery()` result as is (its signals are callable), or any object with the three methods (plus optional `isFetching` / `isError`). The virtualizer calls `fetchNextPage()` when the last VISIBLE item comes within `threshold` items of the end (default 10; items, not rows, with `lanes`). A function rather than a plain option so the loader is in the bundle only when an app pages (the `routerTabs()` pattern): `useVirtualizer` alone does not carry it. The state belongs to the virtualizer, never to the source object, so `loadMore(...)` inside the options accessor is safe even with a source built there. One fetch at a time, and the count is judged only when nothing is fetching (own promise, `isFetchingNextPage()`, `isFetching?.()`), so a loading row in `count` is never mistaken for a page. After a fetch settles: count changed → load again while near the end (short pages fill the viewport); unchanged and failed (rejected, threw, `isError?.()`; without `isError` an unchanged count counts as failed) → stop; unchanged and not failed → again, at most 3 times in a row. Stopped, it starts again when the count changes, the user leaves the end and returns, or someone else fetches (a retry button calling `fetchNextPage()`, a refetch). A refetch, invalidation or new key during a page load is waited for, then judged the same way. A container without a height (it grows with its rows) stops once it has grown past the window, with a dev warning; a hidden list (no area) loads nothing. Client-only: nothing fetches during SSR, and everything is disposed on unmount. `count` must follow the loaded items.

**Example**

```tsx
import { loadMore, useVirtualizer } from '@pyreon/virtual'

const query = useInfiniteQuery(() => ({
  queryKey: ['items'],
  queryFn: ({ pageParam }) => fetchItems(pageParam),
  initialPageParam: 0,
  getNextPageParam: (last, all) => (last.length === 50 ? all.length * 50 : undefined),
}))
const rows = computed(() => query.data()?.pages.flat() ?? [])

const virtual = useVirtualizer(() => ({
  count: rows().length,                       // must follow the loaded rows
  getScrollElement: () => scrollRef(),
  estimateSize: () => 50,
  more: loadMore(query, { threshold: 10 }),   // default threshold
}))
```

**Common mistakes**

- Passing the query itself as `more` (`more: query`) — `more` takes `loadMore(query)`; the raw source is a type error and a dev console error naming loadMore
- Hand-writing an onChange that inspects the last virtual item and calls fetchNextPage — it fires on every scroll frame and needs its own in-flight and failure guards; use `more: loadMore(query)`
- Combining `maxPages` with `more` — once the query holds maxPages pages the count stops changing, so the loader loads 3 more pages and stops, and it never loads earlier pages back on scroll-up
- Leaving `count` fixed (e.g. the server total) while pages load — the distance is measured from the last visible item to `count`, so `count` must be the items loaded so far
- Expecting a failed page to retry automatically — it stops until the count changes, the user scrolls away from the end and back, or the app fetches; show `query.error()` with a retry button that calls `query.fetchNextPage()` (a list shorter than its viewport cannot scroll away)
- A scroll container without a height — it grows with every page, so every page would load; the loader stops once it has grown past the window (read from layout at each automatic load), with a dev warning. Give the container a height

**See also:** `useVirtualizer` · `useWindowVirtualizer`

---

### `Virtualizer` `class`

```ts
class Virtualizer<TScrollElement, TItemElement> — plus config primitives: elementScroll, observeElementOffset, observeElementRect, windowScroll, observeWindowOffset, observeWindowRect, measureElement, defaultKeyExtractor, defaultRangeExtractor
```

The `@tanstack/virtual-core` engine `useVirtualizer`/`useWindowVirtualizer` build on top of, re-exported for single-import convenience and for the rare case of composing a CUSTOM adapter (a different framework's virtualizer, or a non-DOM scroll surface). `useVirtualizer` wires `elementScroll`/`observeElementOffset`/`observeElementRect` as its `scrollToFn`/`observeElementOffset`/`observeElementRect` options; `useWindowVirtualizer` wires the `window*` siblings instead — you almost never call these directly, they exist as the pluggable pieces TanStack's `VirtualizerOptions` accepts. `measureElement` is the DEFAULT dynamic-size measurer (`element.getBoundingClientRect()`-based); `defaultKeyExtractor` returns the item's index; `defaultRangeExtractor` computes the visible-plus-overscan index range from scroll offset. Reach for the raw `Virtualizer` class only when building your own reactive adapter from scratch — `useVirtualizer` already IS that adapter for Pyreon signals.

**Example**

```tsx
// Advanced: composing a custom adapter (rare — useVirtualizer covers the normal case)
import { Virtualizer, observeElementRect, observeElementOffset, elementScroll } from '@pyreon/virtual'

const instance = new Virtualizer({
  count: items.length,
  getScrollElement: () => scrollEl,
  estimateSize: () => 50,
  observeElementRect,
  observeElementOffset,
  scrollToFn: elementScroll,
})
```

**Common mistakes**

- Reaching for the raw `Virtualizer` class in ordinary app code — `useVirtualizer`/`useWindowVirtualizer` already wrap it with Pyreon-signal-native return values; only bypass them when building a genuinely new adapter
- Passing `measureElement` as a size ESTIMATE — it measures the ACTUAL rendered element (`getBoundingClientRect`), so it only makes sense once the element exists in the DOM; `estimateSize` is the pre-render guess

**See also:** `useVirtualizer` · `useWindowVirtualizer`

---

## Package-level notes

> **Note:** Both hooks return reactive signals (`virtualItems()`, `totalSize()`, `isScrolling()`). Always read them inside reactive scopes (JSX thunks, effect, computed) so they update on scroll.

> **Fixed vs dynamic sizing:** For FIXED-size lists, read the captured `<For>` item directly (`row.start`) — a row's `start = index * size` is invariant, so a keyed `<For by={row => row.index}>` reuses it with zero per-scroll work. For DYNAMICALLY-measured lists (`measureElement`), a remeasure above a row shifts its position but the row is NOT re-rendered (same key) — the captured `row.start` goes STALE. Read the reactive per-index `item(row.index).start()` / `.size()` instead: they are signals the adapter updates in place, so a staying row re-positions correctly and only the genuinely-shifted rows patch the DOM. `item()` is zero-cost until first used.

> **Absolute positioning:** Virtual items must be positioned absolutely inside a container whose height equals `totalSize()`. Each item's `start` property gives its pixel offset from the top.

> **Re-exports:** TanStack Virtual core types and utilities (VirtualItem, Virtualizer, measureElement, etc.) are re-exported from `@pyreon/virtual` for single-import convenience.
