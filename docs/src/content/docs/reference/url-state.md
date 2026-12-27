---
title: "@pyreon/url-state — API Reference"
description: "the parameters of the address as writable signals: from a route `search` schema, or from a default; one tick, one history entry"
---

> **Generated** from `url-state`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [url-state](/docs/url-state).

URL cells: a parameter of the address as a writable `Signal`. `useUrlState(search)` gives one cell per key of a route's `search` (`defineSearch` makes it from any synchronous Standard Schema, or a function), so the loader and the form read the address by the same rules; `useUrlState("page", 1)` and `useUrlState({ page: 1, q: "" })` take the type from a default. A cell fits wherever a signal fits: a form control, a query key, `controlled()` of @pyreon/table. All writes of one tick are one navigation and one history entry, `resets: "page"` takes the page number out with every filter change, and back and forward restore every cell. The router of the app is found without setup, also on the server, where a cell shows what the address of the request says. A value from the address that does not fit is the default.

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

the address bar is the web's own surface — history entries, `popstate`, schemas and custom serializers stay web; on native the equivalent is the router's search parameters

**What crosses natively:** `useUrlState(key, default)` with a STRING, NUMBER or BOOLEAN default, bound to the native router's query (PyreonRouter.query / setQueryParam); the codec mirrors the web's `inferSerializer` (JS `ToNumber` for numbers, exact `'true'` match for booleans), and an integer default lowers to Int while a fractional one lowers to Double. An ARRAY default of string, number or boolean literals of ONE type lowers to a list binding over the web's comma format (escaping of `,` and `%` included, one bad element resets the whole list to the default; an Int list holds whole numbers only; an empty array stays strings, as on the web). A `search` schema, several keys in one call, object defaults, a mixed or non-literal array, a non-literal default or key, and the `clearOnDefault` / `debounceMs` / `resets` / custom-serializer options stay web

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- useUrlState(search, options?) — one cell per key of a route `search`, which `defineSearch` makes from any synchronous Standard Schema, or a function
- useUrlState(key, default) and useUrlState(&#123; key: default &#125;) — the type comes from the default (numbers, booleans, text, lists, JSON objects)
- A cell is a writable Signal: form controls, query keys, `controlled()` of @pyreon/table, computed and effects take it as it is
- One tick, one navigation: writes to several cells make one history entry
- `resets` — the parameters a change of this cell removes in the same entry (the page number of a filtered list)
- Finds the router above the component by itself, also on the server: `?page=3` renders page 3 there, per request
- Back, forward and links restore every cell; the page stays mounted, the focus stays in the field
- `replace: false` for a history entry, `debounceMs` for text fields, `clearOnDefault: false` to always write
- A value that does not fit is the default: checked types, no unsafe object keys, at most 8192 characters and 32 levels of JSON

## Complete example

A full, end-to-end usage of the package:

```tsx
import { defineSearch } from '@pyreon/router'
import { useUrlState } from '@pyreon/url-state'
import { s } from '@pyreon/validate'

// The `search` of a route: the loader and the cells read the address by one rule.
// Without a router take `defineSearch` from '@pyreon/url-state'.
export const search = defineSearch(
  s.object({
    q: s.string().default(''),
    status: s.enum(['open', 'paid']).optional(),
    page: s.coerce.number().int().min(1).default(1),
  }),
)

const { q, status, page } = useUrlState(search, { resets: 'page' })
q()                // string, reactive
q.set('hello')     // ?q=hello, and the page number is gone: a filter starts at page 1
status.set('open') // same tick: still ONE navigation and one history entry
page.set(2)        // ?q=hello&status=open&page=2
page.reset()       // back to the default, out of the address

// Without a schema the type comes from the default
const view = useUrlState('view', 'list')
const filters = useUrlState({ min: 0, desc: false })
filters.min.set(10) // ?min=10

// Arrays: comma-separated, or one parameter per element
const tags = useUrlState('tags', [] as string[], { arrayFormat: 'repeat' })
tags.set(['typescript', 'pyreon'])  // ?tags=typescript&tags=pyreon

// A change Back undoes, and a text field that does not write on every key
const sort = useUrlState('sort', 'date', { replace: false })
const term = useUrlState('term', '', { debounceMs: 300 })

// A cell is a Signal: it goes where a signal goes
const list = useQuery(() => ({ queryKey: ['orders', q(), page()], queryFn: () => load(q(), page()) }))
<input value={q()} onInput={(e) => q.set(e.currentTarget.value)} />
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`useUrlState`](#useurlstate-hook) | hook | Parameters of the address as writable signals. |
| [`defineSearch`](#definesearch-function) | function | What the address may hold, for `useUrlState(search)` in an app without a router: from any synchronous Standard Schema… |

## API

### `useUrlState` `hook`

```ts
<S extends DefinedSearch>(search: S, options?: UrlWriteOptions) => UrlCells<S> · <T>(key: string, defaultValue: T, options?: UrlStateOptions<T>) => UrlStateSignal<T> · <T>(defaults: T, options?: UrlStateOptions) => { [K in keyof T]: UrlStateSignal<T[K]> }
```

Parameters of the address as writable signals. With a `search` (what `defineSearch` made of a schema or a function) it gives one cell per key; the whole address is read by it once per change, by the rule of the router: a refused value counts as absent. With a key and a default, or an object of defaults, the type comes from the default: numbers, booleans, text, lists and JSON objects of the same shape. Text that does not fit gives the default. A cell is a `Signal<T>` (`cell()`, `.peek()`, `.set()`, `.update()`, `.subscribe()`) with two more methods: `reset()` goes back to the default, `remove()` takes the parameter out even with `clearOnDefault: false`. A write shows in every cell of the parameter at once; the address follows at the end of the tick with ONE navigation for all writes, `replace` unless one of them asked for `{ replace: false }`. The cell finds the router above the component, else the active one, else the history of the page. On a server the router is the one of the request, so the first HTML shows what its address says. Options: `replace`, `debounceMs`, `clearOnDefault`, `resets`; with a default also `serialize`, `deserialize`, `arrayFormat`, `onChange`.

**Example**

```tsx
// The search of the route (also read by its loader):
const { q, page } = useUrlState(search, { resets: 'page' })
q.set('tea')  // ?q=tea, page 1 again, one history entry

// One parameter:
const view = useUrlState('view', 'list')

// Several, each with its default:
const { min, desc } = useUrlState({ min: 0, desc: false })

// A list as repeated keys:
const tags = useUrlState('tags', [] as string[], { arrayFormat: 'repeat' })
tags.set(['a', 'b'])  // ?tags=a&tags=b
```

**Common mistakes**

- A plain schema or function, `useUrlState(z.object({ … }))`: a type error, and an error in development. Write `const search = defineSearch(z.object({ … }))` and `useUrlState(search)`.
- `{ replace: false }` on a text field: every key press is a history entry. Use it for a page number or a sort, and leave the default for typing.
- Resetting the page number by hand (`q.set(v); page.set(1)`): `resets: "page"` does it in the cell, for every writer of it.
- Reading the parameters with `new URLSearchParams(location.search)` in a hash-routed app: there they live in the fragment (`#/products?page=3`). Read the cell; it asks the router.
- Reading a cell once in the component body: like any signal it has to be read inside JSX, an effect or a computed to follow the address.
- An object default with fields that may be absent: a value from the address must have every key of the default with the same JSON type, at any depth, or the default is used. Leave an optional field out of the default, use `null` for a nullable one, or pass your own `deserialize`. In development `set()` warns when a reload would not show the value again.
- On a server, a cell made at the top level of a module: it belongs to no request, so it shows its default and a write is ignored, with a console error in development. The same holds for a cell made after the first `await` of an async component, and for one made in a function that the component hands on: a `<For>` row, the function child of `<Show>`, a `{() => ...}` in the markup, a `computed`. Give such a row a component of its own. Make a cell in the body of the component that needs it, or in a store.
- A `search` with a required key and no default: when the address has no such key the cells cannot be read, and `useUrlState` throws. On the route itself such an address is the not-found page, so its component never runs.

**See also:** `defineSearch` · `useSearch`

---

### `defineSearch` `function`

```ts
<S extends SearchSchema | SearchReader>(schema: S) => DefinedSearch<InferSearch<S>>
```

What the address may hold, for `useUrlState(search)` in an app without a router: from any synchronous Standard Schema (`s` of `@pyreon/validate`, Zod, Valibot, ArkType) or a function from the search of the address to the typed search. The value brings the code that reads an address, so an app that uses only defaults does not bundle it. In an app with `@pyreon/router` take `defineSearch` from there: what that one makes is the `search` of a route as well.

**Example**

```tsx
import { defineSearch, useUrlState } from '@pyreon/url-state'

const search = defineSearch(z.object({ q: z.string().default(''), page: z.coerce.number().int().min(1).default(1) }))
const { q, page } = useUrlState(search, { resets: 'page' })

// or a function: one string per key in, the typed search out
const range = defineSearch((raw) => ({ min: Number(raw.min) || 0 }))
```

**Common mistakes**

- Its value as the `search` of a route: a type error (it names what a route asks and this one lacks: `read`, `address`, …) and a console error in development. A route takes what `defineSearch` of `@pyreon/router` makes.
- An asynchronous schema or function: `defineSearch(async …)` is a type error, and a schema that answers with a promise refuses every address. Ask a server in a query.

**See also:** `useUrlState`

---

## Package-level notes

> **Note:** The default decides the type: `useUrlState("page", 1)` reads `?page=2` as the number 2, `useUrlState("page", "1")` as text.

> **History:** A write replaces the current history entry, so typing into a filter does not fill the back button. `{ replace: false }` makes an entry. Writes of one tick are one entry, and it is a new one when any of the cells asked for it.

> **Server:** A cell reads the address of the request through the router that renders it: `?page=3` is page 3 in the first HTML. Nothing is kept between requests, and `set()` during a server render changes only that render. Without a router a cell shows its default on the server, and so does one made in a module, which belongs to no request: a write to it is ignored there.

> **Router:** Nothing to connect. A cell made in a component uses the router above it; one made in a module uses the active router. A write is a navigation of that router: guards and blockers can refuse it, and then the cell shows the address again.

> **Several cells of one parameter:** Cells of the same parameter anywhere on the page show the same value in the same tick, before the address has changed. `onChange` runs for a change that came from outside the cell: another cell, a link, back or forward.

> **Input of a stranger:** Anyone can write an address. A value over 8192 characters is refused before it is parsed, JSON deeper than 32 levels or with the key `__proto__`, `constructor` or `prototype` is refused, and refused means the default. Text is still text: escape it where you build HTML, a query or a path from it.
