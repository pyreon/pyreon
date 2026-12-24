---
'@pyreon/zero': minor
'@pyreon/server': minor
'@pyreon/router': patch
'@pyreon/runtime-server': patch
---

A stored page (ISR, SSG) is rendered from exactly what its key says.

- For a route with a `search`, the key is the path plus the checked search: `/orders`, `/orders?page=1` and `/orders?utm_source=x` are one page, `/orders?page=2` is another.
- Parameters that a `cacheKey` does not tell apart are not in the address while the page renders. In the browser the page hydrates as it was rendered and then goes to the search of the address bar.
- Pages of addresses with a query take at most a fifth of `maxEntries`, in a store of your own too; the least used goes first. Each process counts the pages it stores and serves, so give the entries of a shared store a lifetime. An address with a query over 512 characters or with more than 32 parameters is rendered and not stored.
- `createISRHandler` around a function that calls your handler does the same, also when the function hands on a copy of the request. It does not ask that function for a compressed page when the page is for the store: compress in front of the cache.
- A page is stored only when the cache can run the app's middleware again for the next visitor. `createISRHandler` around a plain function that calls a handler with middleware stores none of the pages it ran for, and says so once. Write `createISRHandler(wrapServer(handler, fn), options)`: the middleware then runs in front of the cache for every visitor.
- The middleware runs in front of a background render too. When it answers that render itself, the stored page stays, and the log says so with the status.
- With `'path-only'` or a `cacheKey` of your own, a function in `createISRHandler` that is not a page handler (a feed, for example) gets the URL with the parameters the key keeps, and no others.
- A visitor with a `Cookie` or `Authorization` header, whose page is not stored, gets the page of the address they opened. When they leave a page that never ends, the cache lets it go after `revalidateTimeoutMs`.
- `revalidateNow('/posts/[x]')` also finds the page visited as `/posts/%5Bx%5D`, and the other way round; the same for `|` and `!'()*`.
- The code for that is only in a client that needs it. zero sees it in the build. With `@pyreon/server` alone, pass it when you write pages with `prerender()`: `startClient({ App, routes, storedPages })`.
- `startClient` of `@pyreon/server` runs the loaders of the route when the page came without server markup.
- A prerendered page is the page of the empty search. A route whose `search` refuses it has none: the build reports the reason and writes no file.

Upgrade: manual — a function around a handler with middleware goes into `wrapServer` before `createISRHandler`; a `cacheKey` that ignores a parameter the server renders must include it now; a `cacheKey` that only dropped tracking parameters can go where the route has a `search`.
