# @pyreon/url-state

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./native-plugin`.

The parameters of the address as writable signals.

```tsx
const { q, page } = useUrlState(search, { resets: 'page' })
q.set('tea') // ?q=tea, and the list starts at page 1 again
```

A URL cell is a `Signal` whose value lives in the address. It goes wherever a signal goes: a form control, the key of a query, the sorting of a table. Reload, back, forward and a shared link show the same page again, and so does the first HTML from the server.

## Install

```bash
bun add @pyreon/url-state @pyreon/reactivity
```

## Three ways to say what is in the address

**The `search` of a route.** `defineSearch` makes it from any synchronous [Standard Schema](https://standardschema.dev) (Pyreon's `s`, Zod, Valibot, ArkType) or a function. The route's loader reads the address by the same rules, so form, loader and table cannot disagree. In an app with the router take `defineSearch` from `@pyreon/router`: its value works in the route and in `useUrlState`. Without a router take it from `@pyreon/url-state`.

```tsx
// src/routes/orders.tsx
export const search = defineSearch(
  s.object({
    q: s.string().default(''),
    status: s.enum(['open', 'paid']).optional(),
    sort: s.enum(['date', '-date', 'total', '-total']).default('-date'),
    page: s.coerce.number().int().min(1).default(1),
  }),
)
export const loader = (ctx: LoaderContext<typeof search>) => listOrders(ctx.search)

export default function Orders() {
  const { q, status, sort, page } = useUrlState(search, { resets: 'page' })
  // …
}
```

**One parameter**, typed by its default:

```ts
const page = useUrlState('page', 1) // number
page()        // 1, or what ?page= says
page.set(2)   // ?page=2
page.reset()  // back to 1, out of the address
```

**Several**, each with its default:

```ts
const { min, desc } = useUrlState({ min: 0, desc: false })
```

## A cell

| Member | |
|---|---|
| `cell()`, `cell.peek()`, `cell.subscribe()` | read, like any signal |
| `cell.set(value)`, `cell.update(fn)` | every cell of the parameter shows it at once; the address follows at the end of the tick |
| `cell.reset()` | back to the default |
| `cell.remove()` | out of the address, even with `clearOnDefault: false` |

`UrlStateSignal<T>` extends `Signal<T>`, so nothing has to be converted:

```tsx
const orders = useQuery(() => ({ queryKey: ['orders', q(), page()], queryFn: () => load(q(), page()) }))
const state = controlled({ sorting: sort, pagination: { page, size: 20 }, columnFilters: { status } }) // @pyreon/table
const table = useTable(() => ({ ...state, features, columns, data: orders.data() ?? [] }))

<input value={q()} onInput={(e) => q.set(e.currentTarget.value)} />
```

## Options

| Option | Default | |
|---|---|---|
| `replace` | `true` | `false` makes a history entry, so Back undoes the change |
| `resets` | | the parameters a change of this cell removes in the same entry, also after `debounceMs`: `resets: 'page'` |
| `debounceMs` | `0` | wait this long after the last write before the address follows; the cell changes at once |
| `clearOnDefault` | `true` | `false` keeps the parameter in the address when it has its default |

With a default (not with a `search`) also:

| Option | |
|---|---|
| `serialize`, `deserialize` | your own text form; one of them alone is fine, the other comes from the default. `deserialize` throws to refuse a text |
| `arrayFormat` | `'comma'` (`?tags=a,b`, the default) or `'repeat'` (`?tags=a&tags=b`, where `serialize` and `deserialize` work on one element) |
| `onChange` | runs when the value changed from outside this cell: another cell, a link, back or forward |

## One tick, one history entry

Every write until the end of the tick goes out in one navigation. It is a new history entry when one of the cells asked for one with `replace: false`.

```ts
q.set('tea')
status.set('open')
page.set(1)
// one navigation: ?q=tea&status=open
```

To run an effect that reads several cells once instead of once per write, use `batch` of `@pyreon/reactivity`, as with other signals.

## Which value a cell has

The text of the address is read by the `search`, or by the type of the default:

| Default | Address | |
|---|---|---|
| `1` | `?page=2` | `2`. Empty and not a number: the default |
| `''` | `?q=hello` | `'hello'` |
| `false` | `?dark=true` | `true`/`1` and `false`/`0`; anything else: the default |
| `['']`, `[0]`, `[false]` | `?ids=1,2` | elements have the type of the default's first one (an empty default: text). One that does not fit: the default |
| `{ min: 0 }` | `?filter=%7B…%7D` | JSON with every key of the default and the same types at any depth, else the default. `null`, `[]` and `{}` in the default accept anything of their kind |

Anyone can write an address, so a value is checked before any code sees it. One that does not fit costs that parameter, never the page: it is the default. Over 8192 characters it is refused before it is parsed; JSON deeper than 32 levels, or with a key `__proto__`, `constructor` or `prototype`, is refused too. With a `search` the rule is the router's: refused keys count as absent and the rest is read once more.

In development `set()` warns when a reload would not show the value again.

```ts
const range = useUrlState('range', { from: day(0), to: day(7) }, {
  serialize: (r) => `${r.from}_${r.to}`,
  deserialize: (raw) => {
    const [from, to] = raw.split('_')
    if (!isDay(from) || !isDay(to)) throw new Error('not a range')
    return { from, to }
  },
})
```

## With a router

Nothing to connect. A cell made in a component uses the [`@pyreon/router`](https://pyreon.dev/docs/router) above it, and a write is a navigation of that router:

- the page stays mounted and does not scroll, so a search box keeps its focus on every key;
- the loader runs again only when what the route's `search` reads has changed;
- guards and blockers may refuse it; the cell then shows the address again;
- the parameters live where the router keeps them: in `location.search`, in the fragment for a hash router (`#/products?page=3`), in the router itself in memory mode. Read the cell, not `location.search`.

A cell made in a module uses the active router of the page. Without a router a cell uses `location.search` and `history`, and keeps the fragment and the state of the entry. `@pyreon/url-state` does not depend on `@pyreon/router`.

## On the server

A cell reads the address of the request through the router that renders it, so `?page=3` is page 3 in the first HTML, and the browser hydrates the same page. Nothing is shared between requests. Without a router a cell shows its default there.

Make the cell in the component that needs it, or in a store. A module is loaded once for all requests, so on a server a cell made in one belongs to no request: it shows its default, and a write is ignored, with a console error in development. The same holds for a cell made after the first `await` of an async component, and for one made in a function that the component hands on: a `<For>` row, the function child of `<Show>`, a `{() => ...}` in the markup, a `computed`. Give such a row a component of its own.

## Documentation

Full docs: [pyreon.dev/docs/url-state](https://pyreon.dev/docs/url-state) (or `docs/src/content/docs/url-state.md` in this repo).

## Native (iOS / Android)

`useUrlState` lowers to a callable native container reading and writing the active router's query. The compile-time half ships in this package (`src/native-plugin/`, declared in `package.json` as `pyreon.native.plugin` and discovered by `pyreon-native`), not in `@pyreon/native-compiler`.

## License

MIT
