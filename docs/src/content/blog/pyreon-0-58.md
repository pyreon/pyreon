---
title: "Pyreon 0.58: cookies reach every answer, streamed pages keep their stores, and infinite lists load the next page"
description: "Pyreon 0.58 sends the cookies a request sets on every answer, gives a server loader the same visitor on a client navigation as on a full page load, never caches a page built for one visitor, sends store state on streamed pages, makes router navigation safer and adds loadMore() for infinite lists. What it does for you, plus the upgrade steps with code."
date: 2026-12-17
slug: pyreon-0-58
tags: [javascript, webdev, typescript, release]
cover: /blog/covers/pyreon-0-58.png
---

A visitor clicks "Sign in". Your server action checks the password and sets a session cookie. In Pyreon 0.57 and earlier, if the button called the action directly or through the enhanced `<Form>`, that cookie never reached the browser, and the visitor stayed signed out. In 0.58 it arrives, and so does every other cookie your app sets while it answers a request, whatever ends up answering it.

0.57 gave each server request its own cookies, theme and locale. 0.58 makes sure that what a request sets reaches its visitor, and that what the server builds for one visitor stays with that visitor: a page whose loader reads the request is no longer cached, and store state filled on the server now reaches the browser on streamed pages too. The router gets a round of fixes for navigation and data loading, and `@pyreon/virtual` can load the next page of an infinite list for you. Here is what changed, and the steps to upgrade.

```bash
pyreon upgrade --to 0.58.0 --write
```

## Your visitor's cookies, on every answer

**Cookies set during a request reach the browser, whatever answers it** ([#5180](https://github.com/pyreon/pyreon/pull/5180)). Middleware that rotates a session, a loader or a server action can set a cookie on `ctx.headers`. Before, only a rendered page carried it. The cookie was dropped when anything else answered: a gate's redirect or 401, a loader's `throw redirect()` (so a login loader lost its session), a failed render, a guard's `notFound()`, and a server action's answer to a direct call or to the enhanced `<Form>`. Now each cookie goes out once. An answer that gains a cookie this way is private, so no shared cache keeps it and ISR does not store it. An answer that grants shared caching itself, such as an OG image or a public API feed, is left exactly as it was.

**Two cookies on one page arrive as two cookies.** The Node server that Zero generates kept only the last `Set-Cookie` header of an answer, so a session cookie and a locale cookie set on the same page came out as one. That affected every Node deployment. The same fold is fixed in ISR's uncached answers, the no-JavaScript form re-render and `@pyreon/vite-plugin`'s SSR dev server, and a test now scans the server source for the pattern.

**A server loader sees the same visitor on a client navigation as on a full page load** ([#5143](https://github.com/pyreon/pyreon/pull/5143), [#5175](https://github.com/pyreon/pyreon/pull/5175)). Every client navigation to a route with a server loader fetches its data from `/_pyreon/data`. That request now sends the page's query as written: `?tag=a&tag=b` used to reach the loader as `?tag=b`. The loader's `request` carries the page's URL and the visitor's headers, so `getSession({ request })`, preview mode with its drafts, the visitor's address and Cloudflare's `request.cf` all work as they do on a full page load. Cookies set during that request are saved too, where before they were dropped, and the answer is always `Cache-Control: private, no-store`.

## A page built for one visitor is never cached for the next

**A loader that reads `ctx.request` makes its page per-visitor** ([#5171](https://github.com/pyreon/pyreon/pull/5171)). In 0.57, `currentRequest()` and `useCookie` already marked the page they were read in. A loader got the `Request` object directly, so nothing marked it. Under ISR, an anonymous render of the page was stored, and a signed-in visitor was then served that stored page: no one else's data, but not their own state either. Now reading `ctx.request` during a page render answers with `Cache-Control: private`, and ISR neither stores the page nor serves it from the cache. A loader that never reads it keeps its page cacheable.

**That holds whatever the `cacheKey`.** A page whose render read the visitor (a loader's `ctx.request`, `currentRequest()`, `useCookie`, the session, visitor data in `ctx.locals`) is never stored. The framework cannot know that a custom key covers everything the render read, and the documented key that strips analytics parameters, `cacheKey: (req) => new URL(req.url).pathname`, would otherwise store one user's page for everyone. For pages that really are personal, use `mode: 'ssr'`, or keep the page the same for everyone and personalise a server island. Upgrade step 2 shows how to keep a page cached that only needed the URL.

## Store state reaches the browser on streamed pages

**Stores filled on the server no longer restart on a streamed page** ([#5163](https://github.com/pyreon/pyreon/pull/5163)). Before, only string rendering wrote store state into the page. A page rendered with `mode: 'stream'` sent none, so every store started from its initial value in the browser, and hydration rendered different text from the server's. Now both modes send it. A stream writes it after the shell, after each late Suspense boundary and at the end, each time with only the top-level fields that changed. The browser patches exactly those fields, so a late write never resets a field the visitor changed after hydration.

A store whose state cannot be serialized (a `BigInt`, a cycle) is reported by its id and left out, and the other stores are still sent. Every script carries the request's CSP nonce, `ssr: false` stores are never sent, and an app that does not use `@pyreon/store` writes nothing and ships nothing extra.

## Navigation and data loading you can rely on

- **A guard and a loader read a URL the same way** ([#5143](https://github.com/pyreon/pyreon/pull/5143)). A repeated query key now keeps its first value, as `URLSearchParams.get()` does. Before, `route.query` kept the last one, so with `/t?role=admin&role=x` a guard read `x` while a server loader that parsed `request.url` read `admin`. The Swift and Kotlin routers changed the same way, so a URL gives the same `query` on the web and on a device. See upgrade step 3.
- **A guarded layout never renders before its guard's redirect** ([#5140](https://github.com/pyreon/pyreon/pull/5140)). On a single-page app's first load, a refused route's components mounted for one render before the redirect. And until the first navigation is approved, `useRoute()` carries the URL but no `meta` and no matched records, so a document title outside `<RouterView>` no longer shows a denied route's title.
- **`loading()` always returns to `false`** ([#5140](https://github.com/pyreon/pyreon/pull/5140)). A throw from a route `redirect` function, a blocker, route middleware or the commit, or a lazy route component loading inside `<RouterView>`, used to leave it at `true`.
- **A deploy no longer strands a navigation** ([#5143](https://github.com/pyreon/pyreon/pull/5143)). A guard, route middleware or lazy loader whose chunk is stale after a deploy now loads the target as a full page, where it used to cancel the navigation without a word.
- **A failed request is never silent.** A `revalidate()` the server refuses (a guard's 403, a sign-in page instead of data) no longer leaves the old data on screen, and a link whose navigation fails is reported once through `onError` (or the console) instead of as an unhandled promise rejection.

## Infinite lists in one option

**`useVirtualizer` loads the next page for you** ([#5142](https://github.com/pyreon/pyreon/pull/5142)). Pass `more: loadMore(query)`, and the virtualizer calls `fetchNextPage()` when the last visible item comes within `threshold` items of the end (10 by default):

```tsx
import { useInfiniteQuery } from '@pyreon/query'
import { computed } from '@pyreon/reactivity'
import { loadMore, useVirtualizer } from '@pyreon/virtual'

const query = useInfiniteQuery(() => ({
  queryKey: ['feed'],
  queryFn: ({ pageParam }) => fetchItems(pageParam),
  initialPageParam: 0,
  getNextPageParam: (last) => last.next,
}))
const rows = computed(() => query.data()?.pages.flatMap((p) => p.items) ?? [])

const virtual = useVirtualizer(() => ({
  count: rows().length,
  getScrollElement: () => scrollEl,
  estimateSize: () => 50,
  more: loadMore(query),
}))
```

`loadMore` takes any object with `hasNextPage()`, `isFetchingNextPage()` and `fetchNextPage()`, so a `useInfiniteQuery()` result fits as it is, and `@pyreon/virtual` does not depend on `@pyreon/query`. It runs one fetch at a time and keeps loading short pages until the viewport is full. It never retries in a loop: after a failed fetch it waits until the item count changes, the user scrolls away from the end and back, or your app fetches (a retry button that calls `query.fetchNextPage()`). Nothing is fetched during a server render, and a list that does not import `loadMore` does not ship it. It replaces the hand-written `onChange` that inspected the last virtual item. The [virtual docs](https://pyreon.dev/docs/virtual) cover the options.

## Server actions return what their type says

**A direct call in the browser returns its failure** ([#5159](https://github.com/pyreon/pyreon/pull/5159)). `defineAction(schema, handler)` is typed to return the handler's result or an `ActionFailure`, and on the server it did. In the browser, the same call threw on every non-2xx answer, so the schema's field errors were lost. Now a `fail()` the handler returned, the schema's 422 included, resolves the call with the `ActionFailure`, as on the server:

```ts
import { isActionFailure, isRedirectError } from '@pyreon/zero/actions'

async function save() {
  try {
    const result = await createPost({ title: title() })
    if (isActionFailure(result)) return errors.set(result.data.fields)
    // saved: result is the handler's value
  } catch (e) {
    if (isRedirectError(e)) return
    show((e as Error).message)
  }
}
```

Errors the action did not produce (a middleware refusal, a network failure, a proxy's error page) still reject, with the HTTP status in the message. A redirect follows one rule for every caller: a path in your app goes through the router, `base` included, and a target that cannot be navigated to, such as `javascript:`, is never followed. A sign-in gate in front of an action now takes the visitor to the sign-in page, on your origin or an identity provider's, where a cross-origin redirect used to fail as "Failed to fetch". See upgrade step 4.

## Smaller fixes

- **Hot reload keeps the signals in your `.ts` stores** ([#5134](https://github.com/pyreon/pyreon/pull/5134)). `export const count = signal(0)` in `src/stores/app.ts` used to reset on every edit of that file. Top-level signals in your app's `.ts`, `.mts`, `.js` and `.mjs` modules now keep their value, as they do in components. A signal inside an object (`{ items: signal([]) }`) still resets, so declare it at the top level.
- **`useHead` entries take a `key`** ([#5131](https://github.com/pyreon/pyreon/pull/5131), [#5188](https://github.com/pyreon/pyreon/pull/5188)). Two components can each add an inline script (`script: [{ key: 'consent', children: '…' }]`) and both are kept, in string rendering, streaming and the browser. A `meta` named `title` no longer replaces the page's `<title>`. Two `<link>` entries are one tag only when `rel`, `href`, `hreflang`, `type`, `media` and `sizes` all match, so an `en-US` alternate is no longer lost next to an `x-default` on the same URL.
- **A new check for forms** ([#5134](https://github.com/pyreon/pyreon/pull/5134)). An element that sets `id` and also spreads `form.register('email')` breaks either its `<label for>` or focus-on-error, because `register()` returns its own `id`. `pyreon doctor`, the MCP `validate` tool and the new lint rule `pyreon/no-id-with-register-spread` (in `recommended`, which now has 145 rules) report it and suggest `<label {...form.labelProps('email')}>` instead.
- **Markdown keeps its spaces** ([#5188](https://github.com/pyreon/pyreon/pull/5188)). In `@pyreon/zero-content`, a soft line break next to a link, emphasis or inline code renders as one space, as CommonMark specifies: `it.⏎[Read more]` used to render as `it.Read more`.
- **Plain Mode rewrites reads in more places** ([#5127](https://github.com/pyreon/pyreon/pull/5127)), on both compiler backends: destructuring and parameter defaults, computed keys, decorators, class fields and static blocks.
- **Native (experimental): fewer false build problems** ([#5145](https://github.com/pyreon/pyreon/pull/5145), [#5177](https://github.com/pyreon/pyreon/pull/5177), [#5192](https://github.com/pyreon/pyreon/pull/5192)). The native compiler turns the same `.tsx` into SwiftUI and Jetpack Compose. It no longer warns about a write inside a `forEach` or `map` callback that is correct (`items.forEach((i) => out.push(i)); return out`). A helper function with no parameters is emitted as a function, not as a SwiftUI view that does not compile. A call of a callback parameter (`cb()`) keeps its parentheses: before, the callback never ran on Android and the Swift did not build. An inferred type now fits every `return` and every value written to it, or the compiler names the problem instead of emitting code that fails to build.

## Still open

These are known and filed, not yet fixed:

- Store state is sent on page loads, string and streamed, but not yet with a client navigation's data ([#5164](https://github.com/pyreon/pyreon/issues/5164)).
- In the browser, guards that call `push()` on each other still loop ([#5146](https://github.com/pyreon/pyreon/issues/5146)). Return the path from the guard instead; returned redirects are capped at 10.
- `corsMiddleware` headers do not reach the answers of API routes ([#5179](https://github.com/pyreon/pyreon/issues/5179)).
- From the 0.57 list: `setUrlRouter` during a server render ([#5133](https://github.com/pyreon/pyreon/issues/5133)), and in `zero dev` an error handler registered in middleware does not hear the page's errors ([#5135](https://github.com/pyreon/pyreon/issues/5135); production is correct).

## Upgrading

Run `pyreon upgrade --to 0.58.0 --write` (without `--write` it prints the plan), then install. Pyreon is pre-1.0, so a breaking change ships as a minor release. These are the steps that may need your hands.

**1. `@pyreon/feature`: `useStore()` is removed.** Its `items` and `loading` signals were never filled by the feature, so the client-side cache it documented was always empty, and `select(id)` found nothing unless you copied the rows in by hand. The `FeatureStore` type is gone too. Use `useList()` for the data and a plain signal for the selection:

```tsx
// before
const { store } = Posts.useStore()
store.select(id)
store.selected()?.title
store.clear()

// after
import { computed, signal } from '@pyreon/reactivity'

const list = Posts.useList()
const selectedId = signal<string | null>(null)
const selected = computed(() => list.data()?.find((p) => p.id === selectedId()))
selectedId.set(id)
selected()?.title
selectedId.set(null)
```

`store.items()` becomes `list.data()` and `store.loading()` becomes `list.isPending()`. For the full record, `Posts.useById(selectedId)` takes the signal and stays idle while it is `null`; it is its own query (`GET <api>/:id`). To share the selection across components, keep the id signal in a `defineStore` or a context.

**2. Loaders that read `ctx.request`.** A page whose loader, layout loader or server loader reads `ctx.request` is no longer stored by ISR, under any `cacheKey`. Destructuring it (`({ request }) => …`), spreading the context and passing it on (`getSession({ request })`) all count as a read. If the loader only needed the URL, read `params` and `query` instead, and the page stays cached:

```ts
// before: reads the request for the URL, so the page is now per-visitor
export const loader = async (ctx) => getPost(new URL(ctx.request!.url).searchParams.get('id'))

// after: the page stays cached
export const loader = async ({ query }) => getPost(query.id)
```

For preview, pass the loader's context itself: `export const loader = (ctx) => getCollection('blog', ctx)` (or `isPreview(ctx)`). It checks the preview flag without reading the request, so a public blog stays cached. The old `({ request }) => getCollection('blog', { request })` still gives the right answer but makes the page per-visitor. A session-keyed `cacheKey` no longer caches personalised pages: serve them with `mode: 'ssr'`, or check the visitor in route middleware and personalise a server island. Code that copies a loader context should copy its property descriptors (`Object.defineProperties({}, Object.getOwnPropertyDescriptors(ctx))`) rather than spread it.

**3. A repeated query key gives its first value.** `route.query`, `useRoute().query`, `to.query` in guards, a loader's `query` and `validateSearch`'s input now read `admin` from `?role=admin&role=x`, where they read `x`. To read every value, use `parseQueryMulti` from `@pyreon/router` (or `URLSearchParams.getAll()`). The Swift and Kotlin routers changed the same way.

**4. Direct action calls.** Code that wrapped a direct call in `try`/`catch` to read a validation failure checks `isActionFailure(result)` on the resolved value instead, as in the example above. A call whose action redirects inside your app now navigates and then rejects with the redirect error, as on the server: code that shows the error adds `if (isRedirectError(e)) return` first. A cross-origin caller needs `X-Zero-Action` in the allowed headers and `X-Zero-Action-Answer` in the exposed headers (`corsMiddleware({ allowedHeaders, exposedHeaders })`). A proxy or host that answers `/_zero/actions/*` itself must pass Zero's answers through with their `X-Zero-Action-Answer` header.

**5. A custom client that read `window.__PYREON_STORE_STATE__`.** `renderPage` no longer writes that global. Import `@pyreon/store` in the client entry instead (it reads the new transfer scripts itself), or, on a fully custom server, keep writing `dehydrateStores()` yourself and call `hydrateStores()` in the client.

**6. Router code that runs before the first navigation is approved.** Code that reads `useRoute()().meta` or `matched` outside `<RouterView>` now sees an empty `meta` and no records until the first navigation passes its guards. A guard that navigates should return the path instead of calling `router.push()`.

**7. Lint.** `pyreon/no-id-with-register-spread` is in the `recommended` preset, so `pyreon-lint` may now warn about an `id` next to a `register()` spread. Drop the `id` and label the field with `<label {...form.labelProps('email')}>`, as the warning says.

## Try it

```bash
npm create @pyreon/zero@latest
```

Every change above links to its pull request or issue, with the tests behind it. The full changelog is on the [releases page](https://github.com/pyreon/pyreon/releases). If your upgrade does not go as described here, [open an issue](https://github.com/pyreon/pyreon/issues) and tell us.
