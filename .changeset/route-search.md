---
'@pyreon/router': minor
'@pyreon/zero': minor
'@pyreon/server': patch
'@pyreon/reactivity': patch
'@pyreon/cli': minor
'@pyreon/compiler': patch
'@pyreon/lint': patch
'@pyreon/mcp': patch
---

One `search` per route. A route says once which parameters its address has, and the loader, the page and its URL cells read the same checked, typed result.

```tsx
// src/routes/orders.tsx
export const search = defineSearch(
  s.object({
    q: s.string().default(''),
    page: s.coerce.number().int().min(1).default(1),
  }),
)
export const loader = (ctx: LoaderContext<typeof search>) => listOrders(ctx.search)
const current = useSearch<typeof search>() // current().page is a number
```

- `defineSearch` of `@pyreon/router` takes any synchronous Standard Schema, or a function. `search` replaces `validateSearch`; `useSearch` replaces `useValidatedSearch`, `lazySearch` replaces `lazyValidateSearch`, and the type `SearchReader` replaces `SearchValidator`.
- A refused value counts as absent: `?page=abc&q=tea` is page 1 of `tea`. An address that the schema refuses even without the refused keys is answered like a path without a route (a catch-all page, else the 404 page), and no loader or component of the route runs. In development the console and the 404 page name the route, the key and the fix.
- The name `search` is special in a route file now, and only what `defineSearch` made counts. A plain function there fails the build and a plain schema makes the page not found; the text says what to write. Any other export of that name is ignored, with a warning in development: give it another name.
- The data of a loader is cached under the checked search, so a parameter the route does not know never runs it again. Such a loader gets `search` and no `query`.
- A change of the search keeps the page mounted, as before.
- `resolveRoute(path, routes)` answers which records serve a path, whatever its query says.
- A route table written by hand takes the same value: `search: defineSearch(schema)`. It brings the code that reads an address, so an app without a `search` does not bundle it.
- A broken escape in an address (`?a=%E0%A4`) reads as the replacement character.
- `useSearchParams` and `useTypedSearchParams` are gone. Read with `useSearch()`, write with a URL cell of `@pyreon/url-state`.

Upgrade: codemod router-search

The steps by hand are in the upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-search-for-a-route
