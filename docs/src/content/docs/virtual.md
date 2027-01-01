---
title: Virtual
description: Show lists and grids with thousands of rows and keep only the visible ones in the page.
---

<ProductPitch id="virtual" />

<LiveDemo id="virtual" />

`@pyreon/virtual` shows long lists and big grids. Only the rows that the reader can see are in the page, so a list with 10,000 rows has a few dozen elements. It is the Pyreon adapter for [TanStack Virtual](https://tanstack.com/virtual).

- **`useVirtualizer`** for a list in a box that scrolls
- **`useWindowVirtualizer`** for a list that scrolls with the page

You need it for hundreds or thousands of rows. A shorter list works with [`<For>`](/docs/patterns/keyed-lists) alone.

<PackageBadge name="@pyreon/virtual" href="/docs/virtual" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/virtual
```

```bash [bun]
bun add @pyreon/virtual
```

```bash [pnpm]
pnpm add @pyreon/virtual
```

```bash [yarn]
yarn add @pyreon/virtual
```

:::

TanStack Virtual comes with the package. Its functions and types are exported from `@pyreon/virtual` too.

## Basic Usage

```tsx title="src/NameList.tsx"
// @check
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { useVirtualizer } from '@pyreon/virtual'

export function NameList(props: { names: string[] }) {
  const box = signal<HTMLElement | null>(null)

  const virtual = useVirtualizer(() => ({
    count: props.names.length,
    getScrollElement: () => box(),
    estimateSize: () => 35, // the height of a row in pixels
    overscan: 5, // rows above and below the visible part
  }))

  return (
    <div ref={(el) => box.set(el)} style={{ height: '400px', overflow: 'auto' }}>
      <div style={{ height: `${virtual.totalSize()}px`, position: 'relative' }}>
        <For each={virtual.virtualItems()} by={(row) => row.index}>
          {(row) => {
            const place = virtual.item(row.index)
            return (
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: `${place.size()}px`,
                  transform: `translateY(${place.start()}px)`,
                }}
              >
                {props.names[row.index]}
              </div>
            )
          }}
        </For>
      </div>
    </div>
  )
}
```

Every virtual list has these four parts:

1. **A box with a height** that scrolls. Without a height nothing scrolls, and all rows count as visible.
2. **An inner element as tall as all rows together**, `virtual.totalSize()`. It gives the scrollbar the right length.
3. **The visible rows** from `virtual.virtualItems()`. The key is `row.index`, the position in your list.
4. **The place of a row** from `virtual.item(row.index)`: `start()` is the distance from the top, `size()` is the height.

### Fine-Grained Rows with `<For>` and `item()`

A row of a `<For>` is [built once for each key](/docs/patterns/keyed-lists). When the reader scrolls, only the rows that come in are built, and the rows that stay are left alone.

`row.start` and `row.size` are therefore the numbers from the moment when the row was built. If a row above turns out to be taller than its estimate, all rows below it must move, and `row.start` does not follow. `virtual.item(row.index).start()` does. The same goes for the content: read it by position in the JSX, `{props.names[row.index]}` or `{items()[row.index]?.name}`, and the row shows the current item after the list changes.

<Example file="./examples/virtual/virtual-scrolling-10-000-rows" title="Virtual Scrolling (10,000 rows)" />

## Variable Size Items

### Known Variable Sizes

If you know the height of each row, return it from `estimateSize`:

```tsx
const heights = [50, 80, 35, 120, 60]

const virtual = useVirtualizer(() => ({
  count: heights.length,
  getScrollElement: () => box(),
  estimateSize: (index) => heights[index] ?? 50,
}))
```

### Dynamic Measurement with measureElement

If the content decides the height, let the virtualizer measure the rows. There are three differences to the first example: the row has `data-index` and a `ref`, and it has no `height`.

```tsx title="src/CommentList.tsx"
// @check
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { useVirtualizer } from '@pyreon/virtual'

interface Comment {
  id: number
  author: string
  text: string
}

export function CommentList(props: { comments: Comment[] }) {
  const box = signal<HTMLElement | null>(null)

  const virtual = useVirtualizer(() => ({
    count: props.comments.length,
    getScrollElement: () => box(),
    estimateSize: () => 80, // a guess until the row is measured
    overscan: 5,
  }))

  return (
    <div ref={(el) => box.set(el)} style={{ height: '400px', overflow: 'auto' }}>
      <div style={{ height: `${virtual.totalSize()}px`, position: 'relative' }}>
        <For each={virtual.virtualItems()} by={(row) => row.index}>
          {(row) => (
            <div
              data-index={row.index}
              ref={(el) => virtual.instance.measureElement(el)}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtual.item(row.index).start()}px)`,
              }}
            >
              <strong>{props.comments[row.index]?.author}</strong>
              <p>{props.comments[row.index]?.text}</p>
            </div>
          )}
        </For>
      </div>
    </div>
  )
}
```

- `data-index` tells the virtualizer which row it measures.
- The position must come from `virtual.item(row.index).start()`. With `row.start` the rows overlap as soon as one of them is taller than the estimate.
- A margin on the row itself is not measured. Use padding, or the `gap` option for space between the rows.

### Expandable Items with Remeasurement

A measured row is measured again when its height changes, so a row can open and close. You do not have to tell the virtualizer:

```tsx title="src/FaqList.tsx"
// @check
import { For, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { useVirtualizer } from '@pyreon/virtual'

interface Question {
  title: string
  answer: string
}

export function FaqList(props: { questions: Question[] }) {
  const box = signal<HTMLElement | null>(null)
  const open = signal<number | null>(null)

  const virtual = useVirtualizer(() => ({
    count: props.questions.length,
    getScrollElement: () => box(),
    estimateSize: () => 50,
  }))

  return (
    <div ref={(el) => box.set(el)} style={{ height: '500px', overflow: 'auto' }}>
      <div style={{ height: `${virtual.totalSize()}px`, position: 'relative' }}>
        <For each={virtual.virtualItems()} by={(row) => row.index}>
          {(row) => (
            <div
              data-index={row.index}
              ref={(el) => virtual.instance.measureElement(el)}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtual.item(row.index).start()}px)`,
              }}
            >
              <button
                type="button"
                aria-expanded={open() === row.index}
                onClick={() => open.update((old) => (old === row.index ? null : row.index))}
              >
                {props.questions[row.index]?.title}
              </button>
              <Show when={open() === row.index}>
                <div style={{ padding: '10px' }}>{props.questions[row.index]?.answer}</div>
              </Show>
            </div>
          )}
        </For>
      </div>
    </div>
  )
}
```

Keep the open row in a signal outside the row, as here. A row that scrolls out of view is removed, and its own signals with it.

### Rendering Different Item Types

Rows can look different. Choose the content by the type of the item, and give each type its own estimate:

```tsx
interface ListItem {
  type: 'header' | 'item' | 'separator'
  text: string
}

const estimates = { header: 60, item: 45, separator: 20 }

const virtual = useVirtualizer(() => ({
  count: items().length,
  getScrollElement: () => box(),
  estimateSize: (index) => estimates[items()[index]?.type ?? 'item'],
}))

function RowContent(props: { item: ListItem | undefined }) {
  return (
    <Switch fallback={<p>{props.item?.text}</p>}>
      <Match when={props.item?.type === 'header'}>
        <h3>{props.item?.text}</h3>
      </Match>
      <Match when={props.item?.type === 'separator'}>
        <hr />
      </Match>
    </Switch>
  )
}
```

In the row, write `<RowContent item={items()[row.index]} />`.

### Estimate Size Matters

The scrollbar and the first positions come from `estimateSize`. If the estimate is far from the real height, the content jumps while the rows are measured. Use the typical height, not the smallest one, and different estimates for different kinds of rows.

## Window-Based Virtualization

### useWindowVirtualizer

The list scrolls with the page, so there is no box and no `getScrollElement`:

```tsx title="src/ArticleList.tsx"
// @check
import { For, onMount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { useWindowVirtualizer } from '@pyreon/virtual'

export function ArticleList(props: { titles: string[] }) {
  const list = signal<HTMLElement | null>(null)
  const top = signal(0) // the space above the list

  onMount(() => {
    const el = list()
    if (el) top.set(el.getBoundingClientRect().top + window.scrollY)
  })

  const virtual = useWindowVirtualizer(() => ({
    count: props.titles.length,
    estimateSize: () => 35,
    overscan: 5,
    scrollMargin: top(),
  }))

  return (
    <div
      ref={(el) => list.set(el)}
      style={{ height: `${virtual.totalSize()}px`, position: 'relative' }}
    >
      <For each={virtual.virtualItems()} by={(row) => row.index}>
        {(row) => (
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              height: '35px',
              transform: `translateY(${virtual.item(row.index).start() - top()}px)`,
            }}
          >
            {props.titles[row.index]}
          </div>
        )}
      </For>
    </div>
  )
}
```

`scrollMargin` is the distance from the top of the page to the list. `start()` counts from the top of the page, so take the same distance off again. The list has its position [in `onMount`](/docs/core#focus-and-measure) (since 0.62; in 0.61 one microtask later). If nothing stands above the list, you can leave out both.

Use `useWindowVirtualizer` when the list is the main content of the page. Use `useVirtualizer` for a list in a panel, a dialog or a sidebar, or when a page has several lists that scroll on their own.

### Window Virtualizer Defaults

| Option                 | Default                                  |
| ---------------------- | ---------------------------------------- |
| `getScrollElement`     | the window                               |
| `observeElementRect`   | `observeWindowRect`                      |
| `observeElementOffset` | `observeWindowOffset`                    |
| `scrollToFn`           | `windowScroll`                           |
| `initialOffset`        | `window.scrollY`                         |

You can replace each of them. All of them are safe on the server.

## Horizontal Virtualization

Set `horizontal: true`. Then `estimateSize` is a width, `totalSize()` is the width of the whole list, and `start()` counts from the left:

```tsx
function ColumnStrip() {
  const box = signal<HTMLElement | null>(null)

  const virtual = useVirtualizer(() => ({
    count: 10000,
    getScrollElement: () => box(),
    estimateSize: () => 150,
    horizontal: true,
  }))

  return (
    <div ref={(el) => box.set(el)} style={{ width: '600px', overflow: 'auto' }}>
      <div style={{ width: `${virtual.totalSize()}px`, height: '200px', position: 'relative' }}>
        <For each={virtual.virtualItems()} by={(column) => column.index}>
          {(column) => (
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                height: '100%',
                width: '150px',
                transform: `translateX(${virtual.item(column.index).start()}px)`,
              }}
            >
              Column {column.index}
            </div>
          )}
        </For>
      </div>
    </div>
  )
}
```

`useWindowVirtualizer` has the same option.

## Grid Virtualization (Rows + Columns)

A grid has two virtualizers with the same box: one for the rows and one for the columns.

```tsx title="src/VirtualGrid.tsx"
// @check
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { useVirtualizer } from '@pyreon/virtual'

export function VirtualGrid() {
  const box = signal<HTMLElement | null>(null)

  const rows = useVirtualizer(() => ({
    count: 10000,
    getScrollElement: () => box(),
    estimateSize: () => 40,
  }))

  const columns = useVirtualizer(() => ({
    count: 50,
    getScrollElement: () => box(),
    estimateSize: () => 120,
    horizontal: true,
  }))

  return (
    <div ref={(el) => box.set(el)} style={{ height: '500px', width: '800px', overflow: 'auto' }}>
      <div
        style={{
          height: `${rows.totalSize()}px`,
          width: `${columns.totalSize()}px`,
          position: 'relative',
        }}
      >
        <For each={rows.virtualItems()} by={(row) => row.index}>
          {(row) => (
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                height: '40px',
                transform: `translateY(${rows.item(row.index).start()}px)`,
              }}
            >
              <For each={columns.virtualItems()} by={(column) => column.index}>
                {(column) => (
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '120px',
                      height: '40px',
                      transform: `translateX(${columns.item(column.index).start()}px)`,
                    }}
                  >
                    {row.index}, {column.index}
                  </div>
                )}
              </For>
            </div>
          )}
        </For>
      </div>
    </div>
  )
}
```

The number of cells in the page is the number of visible rows times the number of visible columns.

## Gaps and Padding

`gap` is the space between two rows. `paddingStart` and `paddingEnd` are the space before the first row and after the last one. All are in pixels, and `totalSize()` contains them:

```tsx
const virtual = useVirtualizer(() => ({
  count: 100,
  getScrollElement: () => box(),
  estimateSize: () => 50,
  gap: 10,
  paddingStart: 20,
  paddingEnd: 30,
}))
// totalSize() is 100 * 50 + 99 * 10 + 20 + 30 = 6040
```

## Scroll To

The methods are on `virtual.instance`:

```ts
virtual.instance.scrollToIndex(500)
virtual.instance.scrollToIndex(500, { align: 'center' })
virtual.instance.scrollToOffset(1000) // pixels
virtual.instance.scrollToOffset(0, { behavior: 'smooth' }) // back to the top
```

| Align      | Behavior                                                   |
| ---------- | ---------------------------------------------------------- |
| `"auto"`   | Scrolls the minimum amount to make the item visible        |
| `"start"`  | Aligns the item to the start (top/left) of the container   |
| `"center"` | Centers the item in the container                          |
| `"end"`    | Aligns the item to the end (bottom/right) of the container |

Search and scroll to the result:

```tsx
const showResult = (text: string) => {
  const index = items().findIndex((item) => item.name.includes(text))
  if (index >= 0) virtual.instance.scrollToIndex(index, { align: 'center' })
}
```

## Infinite Scrolling Pattern

Pass `more: loadMore(source)`, and the list loads the next page when the reader comes near the end.

### Infinite Query + Virtualization

The result of `useInfiniteQuery` from [`@pyreon/query`](/docs/query) is such a source:

```tsx title="src/ItemFeed.tsx"
// @check
import { For, Show } from '@pyreon/core'
import { useInfiniteQuery } from '@pyreon/query'
import { computed, signal } from '@pyreon/reactivity'
import { loadMore, useVirtualizer } from '@pyreon/virtual'

interface Item {
  id: number
  name: string
}

const pageSize = 50

async function fetchItems(offset: number): Promise<Item[]> {
  const response = await fetch(`/api/items?offset=${offset}&limit=${pageSize}`)
  if (!response.ok) throw new Error(`The server answered with ${response.status}`)
  return response.json()
}

export function ItemFeed() {
  const box = signal<HTMLElement | null>(null)

  const query = useInfiniteQuery(() => ({
    queryKey: ['items'],
    queryFn: ({ pageParam }) => fetchItems(pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage: Item[], allPages: Item[][]) =>
      lastPage.length === pageSize ? allPages.length * pageSize : undefined,
  }))

  const items = computed(() => query.data()?.pages.flat() ?? [])

  const virtual = useVirtualizer(() => ({
    count: items().length,
    getScrollElement: () => box(),
    estimateSize: () => 50,
    overscan: 5,
    more: loadMore(query),
  }))

  return (
    <div>
      <div ref={(el) => box.set(el)} style={{ height: '500px', overflow: 'auto' }}>
        <div style={{ height: `${virtual.totalSize()}px`, position: 'relative' }}>
          <For each={virtual.virtualItems()} by={(row) => row.index}>
            {(row) => (
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: '50px',
                  transform: `translateY(${virtual.item(row.index).start()}px)`,
                }}
              >
                {items()[row.index]?.name}
              </div>
            )}
          </For>
        </div>
      </div>
      <Show when={query.isFetching()}>
        <p>Loading…</p>
      </Show>
      <Show when={query.isError()}>
        <p role="alert">
          The items could not be loaded.{' '}
          <button type="button" onClick={() => query.fetchNextPage()}>
            Try again
          </button>
        </p>
      </Show>
    </div>
  )
}
```

`count` must be the number of items that are loaded. With `useInfiniteQuery`, the query loads the first page itself. The list asks for the next one when the user comes near the end, or when the rows do not fill the box yet.

### Your own source

A source is an object with three methods, and two more that are optional. A signal is a function, so you can use it as a method:

```ts
interface VirtualMoreSource {
  hasNextPage(): boolean
  isFetchingNextPage(): boolean
  fetchNextPage(): unknown
  isFetching?(): boolean // any request, also a refetch
  isError?(): boolean // the last request failed
}
```

```tsx
import { loadMore, useVirtualizer } from '@pyreon/virtual'

const items = signal<string[]>([])
const isLoading = signal(false)
const hasMore = signal(true)

const source = {
  hasNextPage: hasMore,
  isFetchingNextPage: isLoading,
  fetchNextPage: async () => {
    isLoading.set(true)
    try {
      const page = await fetchPage(items().length)
      if (page.length === 0) hasMore.set(false)
      else items.update((old) => [...old, ...page])
    } finally {
      isLoading.set(false)
    }
  },
}

const virtual = useVirtualizer(() => ({
  count: items().length,
  getScrollElement: () => box(),
  estimateSize: () => 50,
  more: loadMore(source, { threshold: 20 }),
}))
```

### What `loadMore` does

- **When it loads.** When the last visible item is within `threshold` items of the end. The default is 10. It counts items, not rows: with `lanes: 4`, 10 items are two and a half rows. The end of an empty list is always in view, so with a source of your own the first page loads by itself.
- **One request at a time.** Nothing starts while `isFetchingNextPage()` or `isFetching()` is true, or while the promise of `fetchNextPage()` is pending. The list looks at the number of items only when nothing is loading, so a loading row or a list that is empty during a refetch does no harm.
- **Short pages.** It loads further pages until the box is full or `hasNextPage()` is false.
- **After an error it stops.** An error is a rejected promise, an exception, or `isError()` that is true afterwards. A source without `isError` counts a request that brings no new items as failed. With `isError`, a request that succeeds without new items is repeated at most 3 times in a row.
- **It starts again** when the number of items changes, when the reader scrolls away from the end and back, or when another request of the source ends, for example from a retry button or a `refetch()`. A list that is shorter than its box cannot scroll, so give the reader a retry button.
- **The box needs a height.** If it grows with every page, all rows are always visible and every page would load. The loader notices a box that has grown larger than the window, stops, and warns in a development build. A box with a fixed height or a `max-height` within the window is fine, and so is a list that scrolls with the window.
- **Hidden lists** (`display: none`) load nothing until they are shown.
- **On the server** nothing loads. When the component is removed, everything stops.

You can call `loadMore(...)` inside the options. Its state belongs to the list, so nothing starts twice. If you show other data in the same list, for example another tab, it goes on when the number of items changes. `more: query` without `loadMore` is a type error.

Do not use `maxPages` of the query together with `more`. At `maxPages` pages the number of items stays the same, so the loader stops after 3 more pages, and it does not load the earlier pages again when the reader scrolls up.

## Integration with @pyreon/query

For a list that arrives in one request, keep the box in the page all the time and show the loading and error text next to it. Then the virtualizer always finds its box:

```tsx title="src/ProductList.tsx"
// @check
import { For, Show } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { useVirtualizer } from '@pyreon/virtual'

interface Product {
  id: number
  name: string
}

async function fetchProducts(): Promise<Product[]> {
  const response = await fetch('/api/products')
  if (!response.ok) throw new Error(`The server answered with ${response.status}`)
  return response.json()
}

export function ProductList() {
  const box = signal<HTMLElement | null>(null)
  const query = useQuery<Product[]>(() => ({ queryKey: ['products'], queryFn: fetchProducts }))

  const virtual = useVirtualizer(() => ({
    count: query.data()?.length ?? 0,
    getScrollElement: () => box(),
    estimateSize: () => 50,
    overscan: 5,
  }))

  return (
    <div>
      <Show when={query.isPending()}>
        <p>Loading…</p>
      </Show>
      <Show when={query.isError()}>
        <p role="alert">The products could not be loaded.</p>
      </Show>
      <div ref={(el) => box.set(el)} style={{ height: '500px', overflow: 'auto' }}>
        <div style={{ height: `${virtual.totalSize()}px`, position: 'relative' }}>
          <For each={virtual.virtualItems()} by={(row) => row.index}>
            {(row) => (
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: '50px',
                  transform: `translateY(${virtual.item(row.index).start()}px)`,
                }}
              >
                {query.data()?.[row.index]?.name}
              </div>
            )}
          </For>
        </div>
      </div>
    </div>
  )
}
```

## Accessibility Considerations

### ARIA Attributes

Only the visible rows are in the page, so a screen reader cannot count the list. Tell it the number of items and the position of each row:

```tsx
<div
  ref={(el) => box.set(el)}
  role="list"
  aria-label="Products"
  tabIndex={0}
  style={{ height: '500px', overflow: 'auto' }}
>
  <div style={{ height: `${virtual.totalSize()}px`, position: 'relative' }}>
    <For each={virtual.virtualItems()} by={(row) => row.index}>
      {(row) => (
        <div
          role="listitem"
          aria-setsize={items().length}
          aria-posinset={row.index + 1}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: `${virtual.item(row.index).size()}px`,
            transform: `translateY(${virtual.item(row.index).start()}px)`,
          }}
        >
          {items()[row.index]?.name}
        </div>
      )}
    </For>
  </div>
</div>
```

`tabIndex={0}` on the box lets readers scroll it with the keyboard. For a table or a grid, use `aria-rowcount` on the `table`, `grid` or `treegrid` element and `aria-rowindex` on the elements with `role="row"`.

### Keyboard Navigation

If the reader can choose a row with the arrow keys, keep the chosen row in view with `scrollToIndex`:

```tsx
const active = signal(0)

const goTo = (index: number) => {
  active.set(Math.max(0, Math.min(index, items().length - 1)))
  virtual.instance.scrollToIndex(active())
}

const onKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'ArrowDown') goTo(active() + 1)
  else if (e.key === 'ArrowUp') goTo(active() - 1)
  else if (e.key === 'Home') goTo(0)
  else if (e.key === 'End') goTo(items().length - 1)
  else return
  e.preventDefault()
}
```

### Focus Management

A row that scrolls out of view is removed, and with it the focus in this row. The list does not bring the focus back. If the focus matters, keep it on the box and mark the active row with `aria-activedescendant`, or set the focus again when the row returns.

## Options in Detail

### Reactive Options

The options are a function, so the virtualizer follows every signal that you read in it. The heights that it knows are kept. After a change of `estimateSize`, call `measure()` to forget them:

```tsx
const count = signal(100)
const rowHeight = signal(50)

const virtual = useVirtualizer(() => ({
  count: count(),
  getScrollElement: () => box(),
  estimateSize: () => rowHeight(),
}))

count.set(200) // totalSize() is now 200 * 50 = 10000

rowHeight.set(100)
virtual.instance.measure() // totalSize() is now 200 * 100 = 20000
```

Do not read a signal here that changes on every scroll. The virtualizer would work out everything again each time.

### Enabled/Disabled State

With `enabled: false`, `virtualItems()` is an empty list and `totalSize()` is `0`:

```tsx
const virtual = useVirtualizer(() => ({
  count: 1000,
  getScrollElement: () => box(),
  estimateSize: () => 35,
  enabled: isOpen(),
}))
```

### The onChange Callback

`onChange` runs after the visible rows or the scroll state change:

```tsx
const virtual = useVirtualizer(() => ({
  count: 1000,
  getScrollElement: () => box(),
  estimateSize: () => 35,
  onChange: (instance) => console.log('Visible rows:', instance.range),
}))
```

In a component you rarely need it: `virtualItems()`, `totalSize()` and `isScrolling()` are signals.

### Server Rendering

The server does not know the height of the box, so it renders no rows. Give it one with `initialRect: { width: 400, height: 400 }`, and the first rows are part of the HTML.

### Performance Tips

- **Set `overscan` to 3 to 5.** The default is 1. More rows above and below mean fewer empty areas while the reader scrolls fast, and more elements in the page.
- **Prepare expensive content outside the row**, for example `const prepared = computed(() => items().map(prepare))`, and read `{prepared()[row.index]}` in the row. A row that comes back into view is built again.
- **Give the real height if you know it.** Then the rows do not have to be measured.

### Lifecycle

The virtualizer starts to watch the box when the component is mounted and stops when it is removed. You do not have to clean up.

## API Reference

### useVirtualizer(options)

`options` is a function that returns the options below. The result has the type `UseVirtualizerResult`.

### useWindowVirtualizer(options)

The same without `getScrollElement`. The result has the type `UseWindowVirtualizerResult`.

### UseVirtualizerResult

| Property       | Type                                     | Description                                             |
| -------------- | ---------------------------------------- | ------------------------------------------------------- |
| `virtualItems` | `Signal<VirtualItem[]>`                  | The rows to render                                      |
| `totalSize`    | `Signal<number>`                         | The height of all rows, or the width with `horizontal`  |
| `item`         | `(index) => { start(); size(); lane() }` | The current place of one row                            |
| `isScrolling`  | `Signal<boolean>`                        | Whether the reader is scrolling                         |
| `instance`     | `Virtualizer`                            | The TanStack Virtual object with its [methods](#instance-methods) |

### UseVirtualizerOptions

| Option                 | Type                                  | Default                 | Description                                              |
| ---------------------- | ------------------------------------- | ----------------------- | -------------------------------------------------------- |
| `count`                | `number`                              | _required_              | Number of items                                          |
| `getScrollElement`     | `() => Element \| null`               | _required_              | The box that scrolls                                     |
| `estimateSize`         | `(index: number) => number`           | _required_              | Height of a row in pixels, or its width                  |
| `overscan`             | `number`                              | `1`                     | Rows to render before and after the visible ones         |
| `horizontal`           | `boolean`                             | `false`                 | Scroll from left to right                                |
| `lanes`                | `number`                              | `1`                     | Columns next to each other. `item(index).lane()` tells you the column of an item |
| `gap`                  | `number`                              | `0`                     | Space between items                                      |
| `paddingStart`         | `number`                              | `0`                     | Space before the first item                              |
| `paddingEnd`           | `number`                              | `0`                     | Space after the last item                                |
| `scrollMargin`         | `number`                              | `0`                     | Space between the start of the scroll area and the list  |
| `enabled`              | `boolean`                             | `true`                  | Turns the virtualizer off                                |
| `more`                 | `LoadMore`                            | --                      | `loadMore(source, { threshold? })`, see [Infinite Scrolling](#infinite-scrolling-pattern) |
| `onChange`             | `(instance, sync) => void`            | --                      | Runs after a change. `sync` is true while the reader scrolls |
| `initialRect`          | `{ width, height }`                   | `0` for both            | Size of the box before it is measured, for server rendering |
| `getItemKey`           | `(index: number) => Key`              | the index               | Key under which a measured height is remembered          |
| `rangeExtractor`       | `(range: Range) => number[]`          | `defaultRangeExtractor` | Chooses the items to render                              |
| `measureElement`       | `(el, entry, instance) => number`     | `measureElement`        | Measures an element                                      |
| `observeElementRect`   | `(instance, cb) => () => void`        | `observeElementRect`    | Watches the size of the box                              |
| `observeElementOffset` | `(instance, cb) => () => void`        | `observeElementOffset`  | Watches the scroll position                              |
| `scrollToFn`           | `(offset, options, instance) => void` | `elementScroll`         | Scrolls the box                                          |

### VirtualItem Properties

| Property | Type                         | Description                                           |
| -------- | ---------------------------- | ----------------------------------------------------- |
| `index`  | `number`                     | The position in your list                             |
| `key`    | `string \| number \| bigint` | The key from `getItemKey`                             |
| `start`  | `number`                     | Distance from the start in pixels                     |
| `end`    | `number`                     | `start + size`                                        |
| `size`   | `number`                     | Height in pixels, estimated or measured               |
| `lane`   | `number`                     | The column with `lanes`                               |

In a row of a `<For>`, only `index` stays correct. Take the other values from `virtual.item(row.index)`.

### Instance Methods

| Method                             | Description                                             |
| ---------------------------------- | ------------------------------------------------------- |
| `scrollToIndex(index, options?)`   | Scrolls to an item                                      |
| `scrollToOffset(offset, options?)` | Scrolls to a position in pixels                         |
| `measureElement(el)`               | Measures an element and watches its size                |
| `measure()`                        | Forgets all measured sizes                              |
| `getVirtualItems()`                | The rows now. Does not follow changes                   |
| `getTotalSize()`                   | The total size now. Does not follow changes             |

### TanStack Virtual Core Re-exports

Functions: `Virtualizer`, `defaultKeyExtractor`, `defaultRangeExtractor`, `observeElementOffset`, `observeElementRect`, `observeWindowOffset`, `observeWindowRect`, `elementScroll`, `windowScroll`, `measureElement`.

Types: `VirtualizerOptions`, `VirtualItem`, `Range`, `Rect`, `ScrollToOptions`.

Types of this package:

| Type                 | Description                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------- |
| `UseVirtualizerOptions` / `UseVirtualizerResult` | Options and result of `useVirtualizer` |
| `UseWindowVirtualizerOptions` / `UseWindowVirtualizerResult` | Options and result of `useWindowVirtualizer` |
| `VirtualItemMeasurement` | The result of `item(index)` |
| `ItemRegistry`       | The object behind `item(index)` |
| `LoadMore` / `LoadMoreOptions` / `VirtualMoreSource` | The result of `loadMore`, its second and its first argument |

## Multiplatform

### On iOS and Android

`@pyreon/virtual` virtualizes DOM scroll containers and is web only. Native lists are lazy by construction: render the rows with a `<For>` directly in a `<Scroll>` (it becomes a `LazyVStack` on iOS and a `LazyColumn` on Android) and no virtualizer is needed. Since 0.64 a header or a footer may stand beside it in the `<Scroll>`. Do not put the `<For>` deeper inside the `<Scroll>`: Compose rejects a lazy list inside a scrolling column at measure time.

<BenchCallout id="virtual" />

<ComingFrom id="virtual" />

<InlineSell id="table" />

<CrossSell id="virtual" />
