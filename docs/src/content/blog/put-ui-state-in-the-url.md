---
title: "How to put UI state in the URL: shareable filters, tabs and pagination"
description: "Keep filters, search, tabs and pagination in the URL so links and the back button work: what belongs there, the rules, plain-JS code, and the common mistakes."
date: 2026-12-26
slug: put-ui-state-in-the-url
tags: [javascript, webdev, routing, ux]
cover: /blog/covers/put-ui-state-in-the-url.png
---

Store the view's search text, filters, sort order, tab and page number as query parameters, and treat the URL as the source of truth: read it on load, write it when the user changes something, re-read it on back and forward. Leave defaults out, replace the history entry for edits and push only for real navigations, write the URL after the user stops typing, and parse every value with a fallback, because a URL is user input. A copied link then opens the same view, a bookmark restores it, and a reload loses nothing.

## What belongs in the URL?

The test: if the link is pasted into a chat, should the other person see this?

| State | In the URL? | Reason |
| --- | --- | --- |
| Search text, filters, sort | yes | the reason people share a search |
| Page number | yes | "it's on page 3" should be a link |
| Tab, list or grid view | yes | the view the sender meant |
| Open dropdown, hover, focus | no | momentary |
| Unsaved form draft | no | long and private; use storage |
| Tokens, emails, personal data | never | URLs land in logs, history and `Referer` headers |

## The rules, and the reason for each

- **Leave defaults out.** `/products` and `/products?page=1&sort=new` are one view; one view should have one address.
- **Replace for edits, push for navigations.** Typing is not navigation; twenty keystrokes should not be twenty back-button steps. Push only for steps a user wants to go back through, such as the next page.
- **Debounce text input.** Update the screen on every keystroke, write the URL after a pause.
- **Reset the page when filters change.** Page 7 of the old results is not page 7 of the new ones.
- **One history entry per user action.** "Clear filters" changes three parameters and is one action.
- **Parse, check, fall back.** `?page=abc` and hand-edited links will arrive.
- **Follow `popstate`.** Back and forward change the URL without a reload; the view has to follow.

## Plain JavaScript

`URLSearchParams` and the History API cover it. This reads typed values with fallbacks, writes without defaults, keeps parameters it does not own (a campaign tag) and the router's `history.state`, and follows the back button:

```ts
// url-filters.ts
export type Filters = { q: string; sort: 'new' | 'price'; page: number }
export const DEFAULTS: Filters = { q: '', sort: 'new', page: 1 }

export function readFilters(search = location.search): Filters {
  const params = new URLSearchParams(search)
  const sort = params.get('sort')
  const page = Number(params.get('page'))
  return {
    q: params.get('q') ?? DEFAULTS.q,
    sort: sort === 'new' || sort === 'price' ? sort : DEFAULTS.sort,
    page: Number.isInteger(page) && page > 0 ? page : DEFAULTS.page,
  }
}

export function writeFilters(next: Filters, { push = false } = {}) {
  const params = new URLSearchParams(location.search)
  for (const key of Object.keys(DEFAULTS) as (keyof Filters)[]) {
    if (next[key] === DEFAULTS[key]) params.delete(key)
    else params.set(key, String(next[key]))
  }
  const query = params.toString()
  const url = `${location.pathname}${query ? `?${query}` : ''}${location.hash}`
  if (push) history.pushState(history.state, '', url)
  else history.replaceState(history.state, '', url)
}

export function onFiltersChange(render: (filters: Filters) => void) {
  const listener = () => render(readFilters())
  window.addEventListener('popstate', listener)
  return () => window.removeEventListener('popstate', listener)
}
```

What this leaves to you: a debounce timer for the search box, and keeping two components that show the same parameter in step, since `replaceState` fires no event. That bookkeeping is what a URL-state library does.

## With signals: one parameter, one signal

In Pyreon, `@pyreon/url-state` turns the parameters of a route into signals. The route says once, in `search`, which parameters its URL has, with a type and a default for each. `useUrlState(search)` gives one writable signal per parameter: `page()` reads `?page=`, `.set()` writes it, and whatever reads `page()` updates on back and forward. Here a product list keeps four parameters in the URL and fetches with them:

```tsx
// src/routes/products.tsx
import { For, Show } from '@pyreon/core'
import { keepPreviousData, useQuery } from '@pyreon/query'
import { defineSearch } from '@pyreon/router'
import { useUrlState } from '@pyreon/url-state'
import { s } from '@pyreon/validate'

interface Product {
  id: string
  name: string
}

export const search = defineSearch(
  s.object({
    q: s.string().default(''),
    sort: s.enum(['new', 'price']).default('new'),
    view: s.enum(['grid', 'list']).default('grid'),
    page: s.coerce.number().int().min(1).default(1),
  }),
)

export default function Products() {
  const { q } = useUrlState(search, { resets: 'page', debounceMs: 300 }) // URL written after a 300 ms pause
  const { sort } = useUrlState(search, { resets: 'page' })
  const { view } = useUrlState(search)
  const { page } = useUrlState(search, { replace: false }) // Back steps through pages

  const products = useQuery(() => ({
    queryKey: ['products', q(), sort(), page()],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      fetch(`/api/products?q=${encodeURIComponent(q())}&sort=${sort()}&page=${page()}`, { signal }).then(
        (r) => r.json() as Promise<Product[]>,
      ),
    placeholderData: keepPreviousData,
  }))

  const clearFilters = () => {
    q.reset()
    sort.reset()
  }

  return (
    <section class={view()}>
      <input value={q()} onInput={(e) => q.set(e.currentTarget.value)} />
      <select value={sort()} onChange={(e) => sort.set(e.currentTarget.value === 'price' ? 'price' : 'new')}>
        <option value="new">Newest</option>
        <option value="price">Price</option>
      </select>
      <button onClick={() => view.set(view() === 'grid' ? 'list' : 'grid')}>Toggle view</button>
      <button onClick={clearFilters}>Clear filters</button>
      <Show when={() => products.isSuccess()} fallback={<p>Loading…</p>}>
        <ul>
          <For each={products.data() ?? []} by={(p) => p.id}>
            {(p) => <li>{p.name}</li>}
          </For>
        </ul>
      </Show>
      <button disabled={page() === 1} onClick={() => page.set(page() - 1)}>
        Previous
      </button>
      <span>Page {page()}</span>
      <button onClick={() => page.set(page() + 1)}>Next</button>
    </section>
  )
}
```

How the rules map:

- A parameter equal to its default is removed (`clearOnDefault: false` keeps it).
- Writes use `replaceState` unless the parameter has `replace: false`.
- With `debounceMs`, the signal (and the input) update at once; only the URL write waits.
- `resets: 'page'` takes the page number out together with the change, whoever makes it.
- All writes of one event are one history operation, so "Clear filters" is one step.
- A value the schema refuses falls back to its default: `?page=abc` reads as page 1.
- Two components calling `useUrlState(search)` stay in step without a shared store.

Because the query key reads the URL signals, the URL drives the fetch: change a parameter, get a new key and a request. With `@pyreon/router`, the writes go through the router; there is nothing to connect. For a single parameter without a schema there is `useUrlState('page', 1)`, which takes the type from the default.

## Mistakes and their symptoms

**Clicking "Next" on page 1 shows page 11.** The parameter is a string, from `useUrlState('page', '1')` or `s.string()` in the schema, so `page() + 1` concatenates. Use the number `1`, or `s.coerce.number()`.

**The search box writes the URL at the first keystroke despite `debounceMs`.** The same handler writes another parameter that has no `debounceMs`, for example `page.set(1)`, and the writes go out together. Use `resets: 'page'`, which waits with the search.

**Back steps through every pause in the search box.** The search parameter has `replace: false`. Keep push for navigations like the page number.

**`new URLSearchParams(location.search)` is empty, but the address bar shows `?page=3`.** `@pyreon/router` defaults to hash mode, where the query lives in the fragment (`#/products?page=3`). Read parameters through `useUrlState`, which reads the router's address.

**The server HTML shows page 1, then the list changes after load.** The signals were made at module level, outside a component. A module belongs to no request, so on the server they show their defaults. Make them in the component, and `?page=3` renders page 3 on the server as well. When the rows themselves must be in the server HTML (indexed search results), load them in the route loader, which gets the same checked values:

```ts
import type { LoaderContext } from '@pyreon/zero'

export async function loader(ctx: LoaderContext<typeof search>) {
  const { q, sort, page } = ctx.search
  const res = await fetch(
    `https://api.example.com/products?q=${encodeURIComponent(q)}&sort=${sort}&page=${page}`,
    { signal: ctx.signal },
  )
  return (await res.json()) as Product[]
}
```

The result is cached under the checked values: `?page=2` runs the loader again, `?page=02` shares its entry, and `utm_source` never refetches. `view` is one of those values too; a `loaderKey` that names only `q`, `sort` and `page` keeps a change of the view from loading again.

Which render mode a route needs in the first place: [SSR vs SSG vs ISR vs SPA](https://pyreon.dev/blog/ssr-vs-ssg-vs-isr-vs-spa). Fetching with signals in the key: [How to use TanStack Query with signals](https://pyreon.dev/blog/tanstack-query-with-signals).

## Checklist

- [ ] Search, filters, sort, page and tab are in the URL; drafts, hover and personal data are not.
- [ ] Defaults are left out.
- [ ] Edits replace; navigations push.
- [ ] Text input writes the URL after a pause.
- [ ] A filter change resets the page.
- [ ] A multi-parameter change is one history entry.
- [ ] Every value read from the URL is parsed with a fallback.
- [ ] Back and forward update the view.
- [ ] Server-rendered pages that must show the filtered view load it from `ctx.search` in the loader.

All options: [url-state docs](https://pyreon.dev/docs/url-state). A route's `search`, and reading it without writing: [router docs](https://pyreon.dev/docs/router#search).
