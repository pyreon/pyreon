---
'@pyreon/router': minor
'@pyreon/server': minor
'@pyreon/zero': minor
---

A route shows its page, its `errorComponent` or its `pendingComponent` by what its loader did, not by the value it returned.

- **The first page is loaded like every other one** (#5466): guards, then loaders, then the page. In an app without a server the loaders of the page it opens on now run by themselves, once, and `await router.isReady()` waits for them. The route shows its `pendingComponent` meanwhile, after `pendingMs` and for at least `pendingMinMs`, or nothing when it has none; its layouts show at once. On a server only `preloadRoute()` runs loaders, as before.
- **A loader that returns nothing has loaded** (#5408). The route shows its page and `useLoaderData()` reads `undefined`: on the server, after hydration and after a click. The `errorComponent` shows only when the loader failed.
- **A refresh that fails keeps the data on the page** (#5429). `router.revalidate()` uses the answers of the loaders that worked, tells `onError` of each failure once and rejects with the first one, for a `loader` as for a server loader. When a navigation, a sign-out or `destroy()` overtakes it, it resolves.
- **A page from the server that came without its data** (its inline script was blocked or dropped on the way) keeps the server's markup until the browser has loaded the data, and hydrates then.

Upgrade: manual — six things to look at:

1. A component with a `loader` is no longer rendered before its first data. Move a loading state that waits for `data()` to be there into the `pendingComponent` of the route.
2. `router.revalidate()` can reject. Handle it; a call without `await` needs a `.catch()`. An `onError` that returns `false` cannot cancel a refresh: the call rejects all the same and the page keeps its data.
3. A test that mounts a route with a `loader` waits for `await router.isReady()` before it looks at the page.
4. An `await router.replace(location.pathname)` at the start, there only to run the loaders of the first page, can go. If it stays, the loaders still run once.
5. `startClient` of `@pyreon/server` in an empty container no longer calls `afterEach` for the first page. If you count page views there, count the first one yourself.
6. `router.isReady()` waits for the loaders of the first page. A guard or a loader that awaits it would wait for itself: take the `await` out.
