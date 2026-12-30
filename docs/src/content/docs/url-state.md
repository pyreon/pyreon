---
title: URL State
description: The parameters of the address as writable signals, for filters, tables, queries and the router.
---

<ProductPitch id="urlstate" />

<LiveDemo id="urlstate" />

`@pyreon/url-state` makes the parameters of the address writable signals. Such a **URL cell** goes wherever a signal goes: a form control, the key of a query, the sorting of a table. Reload, back, forward and a shared link show the same page again, and so does the first HTML from the server.

<PackageBadge name="@pyreon/url-state" href="/docs/url-state" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/url-state
```

```bash [bun]
bun add @pyreon/url-state
```

```bash [pnpm]
pnpm add @pyreon/url-state
```

```bash [yarn]
yarn add @pyreon/url-state
```

:::

Peer dependency: `@pyreon/reactivity`. It works with [`@pyreon/router`](/docs/router) and without.

## Quick Start

```tsx
// @check
import { useUrlState } from '@pyreon/url-state'

const page = useUrlState('page', 1)

page()        // 1, or the value of ?page=…
page.set(2)   // ?page=2
page.reset()  // back to 1, out of the address
page.remove() // out of the address, whatever the options say
```

<Example file="./examples/url-state/url-synced-state" title="URL-synced State" />

## The `search` of a Route

A list page has one state and four readers: the filter form, the table, the query and the address bar. Say once what the address may hold, as the [`search` of the route](/docs/router#search). The loader and the cells read the address by that one rule, so they cannot disagree:

```tsx
// src/routes/orders.tsx
import { useQuery } from '@pyreon/query'
import { defineSearch } from '@pyreon/router'
import { controlled, useTable } from '@pyreon/table'
import { useUrlState } from '@pyreon/url-state'
import { s } from '@pyreon/validate'

export const search = defineSearch(
  s.object({
    q: s.string().default(''),
    status: s.enum(['open', 'paid']).optional(),
    sort: s.enum(['date', '-date', 'total', '-total']).default('-date'),
    page: s.coerce.number().int().min(1).default(1),
  }),
)

export default function Orders() {
  const { q, status, sort, page } = useUrlState(search, { resets: 'page' })

  const orders = useQuery(() => ({
    queryKey: ['orders', q(), status(), sort(), page()],
    queryFn: () => listOrders({ q: q(), status: status(), sort: sort(), page: page() }),
  }))

  const state = controlled({ sorting: sort, pagination: { page, size: 20 }, columnFilters: { status } })
  const table = useTable(() => ({ ...state, features, columns, data: orders.data()?.rows ?? [] }))

  return (
    <>
      <input value={q()} onInput={(e) => q.set(e.currentTarget.value)} />
      {/* the table, the pager: table.nextPage() writes ?page=2 */}
    </>
  )
}
```

Any synchronous [Standard Schema](https://standardschema.dev) works (Pyreon's [`s`](/docs/validate), Zod, Valibot, ArkType), and so does a function `(raw) => object`. `useUrlState` takes only what `defineSearch` made. In an app with the router take `defineSearch` from `@pyreon/router`: its value works in the route and in `useUrlState`. Without a router take it from `@pyreon/url-state`. The cells are made when they are first read, one per key the schema gives.

Since 0.62. In 0.61 `@pyreon/url-state` has no `defineSearch`, so write `useUrlState(schema)` in an app without a router.

- **A value the schema refuses counts as absent.** `?page=abc&q=tea` is page 1 with `q` kept.
- Give every key a default, or make it optional. An address without a **required** key is the not-found page of the route.
- A filter that can be off is an optional key (`.optional()`), not an extra value like `'all'`: `undefined` filters nothing in a table and stands nowhere in the address.

The [table page](/docs/table#state-the-page-owns-controlled) has the details of `controlled()`.

## One Parameter

`useUrlState(key, default)` binds one parameter. The type comes from the default:

```tsx
const page = useUrlState('page', 1)        // UrlStateSignal<number>
const active = useUrlState('active', true) // UrlStateSignal<boolean>
const q = useUrlState('q', '')             // UrlStateSignal<string>
const tags = useUrlState('tags', ['a'])    // UrlStateSignal<string[]>
```

An object of defaults binds several at once. Options in the second argument are for all of them:

```tsx
const { sort, desc } = useUrlState({ sort: 'name', desc: false }, { replace: false })
```

### Type Coercion

| Default | Address | Value |
| --- | --- | --- |
| `number` | `?page=42` | `42`. Empty or not a number: the default |
| `boolean` | `?dark=true` | `true` and `1`, `false` and `0`; anything else: the default |
| `string` | `?q=hello` | the text |
| array | `?tags=a,b,c` | `['a', 'b', 'c']`. The elements have the type of the default's first one (`[0]`: numbers), text for an empty default; one that does not fit: the default. See [Array Parameters](#array-parameters) |
| object | `?filter={"a":1}` | JSON with the shape of the default, else the default |

An object from the address must have **every key of the default**, with the same JSON type, at any depth, and array elements like the default's first one:

```tsx
const range = useUrlState('range', { min: 0, max: 100 })
// ?range={"min":5,"max":50}    { min: 5, max: 50 }
// ?range={"min":"5","max":50}  { min: 0, max: 100 }  `min` is text
// ?range={"min":5}             { min: 0, max: 100 }  `max` is missing
```

- A key the default does not have is kept, so leave an **optional** field out of the default.
- `null` in the default accepts any value: use it for a **nullable** field.
- `[]` and `{}` accept any array and any object.
- For any other rule use a schema, or your own [`deserialize`](#custom-serializers).

In development `set()` warns when a reload would not show the value again:

```tsx
const filter = useUrlState<{ a?: string; b?: number }>('filter', { a: '' })
filter.set({ b: 1 })
// [Pyreon] url-state: a reload does not show the value just set for ?filter:
// value.a is missing, the default has string. …
```

Here `a` is optional, so the default should be `{}`. Other values that do not survive: `NaN`, objects in an array, and `[]` in the `repeat` format when the default has elements.

## What an Address May Hold

Anyone can write an address and send it to your visitor, so a value is checked before any code sees it, and one that does not fit is the default. The page renders in every case. These hold for schemas and defaults alike:

- A value over **8192 characters** is refused before it is parsed.
- JSON deeper than **32 levels**, or with a key `__proto__`, `constructor` or `prototype`, is refused.
- The cost of all checks grows with the length of the address and not faster.

A text that passes is still text of a stranger: escape it where you build HTML, a query or a path from it, as with any input.

## Writing

A write shows in the cell, and in every other cell of the parameter, at once. The address follows at the end of the tick with everything else that was written until then: **one navigation, one history entry**.

```tsx
q.set('tea')
status.set('open')
page.set(1)
// one navigation: ?q=tea&status=open
```

A cell is a `Signal`, so `update(fn)`, `peek()` and `subscribe()` work as on any other. To run an effect that reads several cells once instead of once per write, wrap the writes in [`batch`](/docs/reactivity#batch).

### Reset the Page Number: `resets`

A filter change on page 7 has to go back to page 1. `resets` names the parameters a change of the cell takes out, in the same history entry:

```tsx
const { q, status, page } = useUrlState(search, { resets: 'page' })
q.set('tea')  // ?q=tea, no ?page
page.set(2)   // ?q=tea&page=2: a cell never resets itself
```

It holds for every writer of the cell: the form, the table, a button elsewhere. It belongs to the change: with `debounceMs` the page number goes when the filter does, whatever happened in between.

### History Entries: `replace`

By default a write replaces the current history entry, so typing does not fill the back button. `{ replace: false }` makes an entry, and Back undoes the change. When cells with both settings are written in one tick, it is one new entry. Call `useUrlState` twice to give the cells of one schema different options:

```tsx
// Typing: no history entries, and the loader waits for a pause
const { q } = useUrlState(search, { resets: 'page', debounceMs: 200 })
// Steps that Back undoes
const { sort, page } = useUrlState(search, { resets: 'page', replace: false })
```

### Debounced Updates

`debounceMs` waits that long after the last write before the address follows. The cell itself changes at once, so the field stays responsive:

```tsx
const q = useUrlState('q', '', { debounceMs: 300 })

<input value={q()} onInput={(e) => q.set(e.currentTarget.value)} />
```

A query keyed on the cell reads the new value at once; a loader runs when the address follows. When the query should wait, too, debounce what it reads, for example with [`useDebouncedValue`](/docs/hooks).

Browsers limit how often a page may write its address (Safari: 100 times in 10 seconds). A cell keeps a value the browser refused to write, and the address follows with the next write it accepts.

### Defaults in the Address: `clearOnDefault`

A parameter that has its default is not written, so the plain page has the plain address. `clearOnDefault: false` always writes it; `remove()` takes it out even then.

```tsx
const sort = useUrlState('sort', 'name', { clearOnDefault: false })
sort.set('name') // ?sort=name
```

## Array Parameters

```tsx
const tags = useUrlState('tags', [] as string[])
tags.set(['react', 'vue']) // ?tags=react,vue

const repeated = useUrlState('tags', [] as string[], { arrayFormat: 'repeat' })
repeated.set(['react', 'vue']) // ?tags=react&tags=vue
```

The comma format is the shorter one. A `,` inside an element is escaped, so `['a,b', 'c']` reads back as two elements. Use `repeat` when another system reads or writes the address and expects one parameter per element.

## Custom Serializers

`serialize` and `deserialize` give a value your own text. One of them alone is fine, the other comes from the default. Throw in `deserialize` to refuse a text; the cell has its default then. With `arrayFormat: 'repeat'` both work on one element.

```tsx
const range = useUrlState('range', { from: 0, to: 100 }, {
  serialize: (r) => `${r.from}-${r.to}`, // ?range=10-20
  deserialize: (raw) => {
    const match = /^(\d{1,6})-(\d{1,6})$/.exec(raw)
    if (!match) throw new Error('expected 10-20')
    return { from: Number(match[1]), to: Number(match[2]) }
  },
})
```

## Following the Address

Back, forward, a link and `router.push` change the address, and every cell follows. `onChange` runs when the value changed from outside the cell (navigation, or another cell of the same parameter), not for its own `set()`, `reset()` or `remove()`:

```tsx
const q = useUrlState('q', '', {
  onChange: (value) => track('search_restored', { q: value }),
})
```

A cell made in a component or in an effect stops with it. One made in a module lives as long as the page.

Like every signal, a cell is reactive where it is **read**: call it inside JSX, an `effect` or a `computed`. `const current = q()` in a component body keeps the value of that moment.

## Router Integration

There is nothing to connect. A cell made in a component uses the [`@pyreon/router`](/docs/router) above it, one made in a module uses the active router of the page, and without a router it uses `location.search` and `history`. `@pyreon/url-state` does not depend on `@pyreon/router`.

A write is a navigation of that router:

- **The page stays mounted** and does not scroll. A search box keeps its focus on every key, and no view transition runs.
- **The loader runs when what it reads changed.** A route with a `search` is keyed on what that `search` gives.
- **Guards and blockers may refuse it.** The cell then shows the address again. A write during another navigation waits until that one has settled.
- **The parameters live where the router keeps them:** in `location.search`, in the fragment for a hash router (`#/products?page=3`), in the router itself in memory mode. Read the cell, not `location.search`.

## SSR

A cell reads the address of the request, through the router that renders it. `?page=3` is page 3 in the first HTML, and the browser takes over the same page. Nothing is kept between requests, and a write during a server render changes that render only.

**Make the cell in the component that needs it**, or in a store. A module is loaded once for all requests, so on a server a cell made in one belongs to no request: it shows its default, and a write is ignored, with a console error in development. The same holds for a cell made after the first `await` of an async component, and for one made in a function that the component hands on: a `<For>` row, the function child of `<Show>`, a `{() => ...}` in the markup, a `computed`. Give such a row a component of its own. Development says so when the address has a value for the cell. In the browser all of them work.

On a server without a router a cell shows its default.

**Prerendered and cached pages** (`ssg`, `isr`) are rendered once and answered for many addresses. The page hydrates as it was rendered and then goes to the address of the visitor. An island on such a page that hydrates later, for example with `hydrate: 'visible'`, finds the visitor's address already: where its markup shows a parameter, development reports one text mismatch, and the island shows the right value. ISR keeps one page per result of the route's `search`; see [ISR](/docs/zero#isr-incremental-static-regeneration-runtime).

## On iOS and Android

The address bar is the web's own surface, so history entries, schemas, several keys in one call and custom serializers stay web. On iOS and Android (PMTC), `useUrlState(key, default)` with a literal **string, number or boolean** default lowers to the native router's query parameters (`PyreonRouter.query` / `setQueryParam`), with the same coercion as the web (an integer default lowers to an Int, a fractional one to a Double), and an array default of literals of one type to a list. Object defaults and a non-literal key or default stay web. Native writes are immediate and replace the current entry; the options that ask for something else (`serialize`, `deserialize`, `debounceMs` other than 0, `replace: false`, `resets`, `arrayFormat: 'repeat'`, `onChange`) are not applied natively, and the compiler warns about each one by name. `clearOnDefault` only changes the text of the address, never the value read.

## API Reference

### `useUrlState`

```ts
// The cells of a route's `search`
function useUrlState<S extends SearchSchema | SearchReader>(
  search: S,
  options?: UrlWriteOptions,
): UrlCells<S>

// One parameter
function useUrlState<T>(key: string, defaultValue: T, options?: UrlStateOptions<T>): UrlStateSignal<T>

// Several, each with its default
function useUrlState<T extends Record<string, unknown>>(
  defaults: T,
  options?: UrlStateOptions,
): { [K in keyof T]: UrlStateSignal<T[K]> }
```

### `UrlStateSignal<T>`

Extends `Signal<T>` (`cell()`, `peek()`, `set(value)`, `update(fn)`, `subscribe(listener)`).

| Member | Description |
| --- | --- |
| `reset()` | Back to the default |
| `remove()` | Out of the address at once, even with `clearOnDefault: false` |

### Options

`UrlWriteOptions`, for every form:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `replace` | `boolean` | `true` | `false` makes a history entry |
| `resets` | key or keys | | Parameters a change of the cell takes out in the same entry |
| `debounceMs` | `number` | `0` | Wait this long after the last write before the address follows |
| `clearOnDefault` | `boolean` | `true` | `false` keeps the parameter in the address when it has its default |

`UrlStateOptions<T>`, with a default, has these as well:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `serialize` | `(value: T) => string` | from the default | Value to text |
| `deserialize` | `(raw: string) => T` | from the default | Text to value; throw to refuse it |
| `arrayFormat` | `'comma' \| 'repeat'` | `'comma'` | `?tags=a,b` or `?tags=a&tags=b` |
| `onChange` | `(value: T) => void` | | The value changed from outside the cell |

<BenchCallout id="urlstate" />

<ComingFrom id="urlstate" />

<InlineSell id="router" />

<CrossSell id="urlstate" />
