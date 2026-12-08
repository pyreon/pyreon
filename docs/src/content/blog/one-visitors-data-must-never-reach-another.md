---
title: "One visitor's data must never reach another"
description: "A query client created at the top of a module is one cache for every visitor your server renders for. We found that shape in our own scaffold, fixed it at the library level in Pyreon 0.56, and kept the server code out of browser bundles. The bug class, the fix, what is still open, and a checklist for your own app in any framework."
date: 2026-12-12
slug: one-visitors-data-must-never-reach-another
tags: [javascript, ssr, security, webdev]
cover: /blog/covers/one-visitors-data-must-never-reach-another.png
---

Here is a line from the starter app Pyreon generated until 0.55:

```ts
const queryClient = new QueryClient({ /* … */ })
```

It sat at the top of the root layout module. In a browser that is exactly right: one tab, one user, one cache. On a server it means something else, and in Pyreon 0.56 it is safe on both.

This post is about why that line is dangerous on a server, in any framework, how we closed it for every Pyreon app at once, and the checks worth running on your own code this week.

## Module scope is per process, not per person

A server evaluates a module once and then serves every request from it. Anything a module creates at its top level (a client, a `Map`, a store, a plain object used as a cache) is shared by everyone the process serves.

Now add query work during server rendering. A header shows the signed-in user:

```tsx
function Header() {
  const me = useQuery(() => ({ queryKey: ['me'], queryFn: fetchMe }))
  return <span>{me.data()?.name}</span>
}
```

On the server, `fetchMe` forwards the visitor's cookie, so it returns whoever sent the request. The key, `['me']`, names nobody. Follow two requests through one module-level client:

1. Alice requests the page. The render fetches `['me']`, gets Alice, and caches it.
2. Bob requests the page while that entry is fresh. The render finds `['me']` in the cache and draws Alice's name into Bob's HTML.

The key is the obvious leak. There are quieter ones:

- **Serialized state.** `dehydrate(client)` serializes every query in the cache, so the state embedded in one visitor's page could carry other visitors' queries whatever their keys were, and the browser hydrated them.
- **Loaders.** A route loader calling `client.ensureQueryData(['me'])` returned what an earlier request cached.
- **Incremental static regeneration.** A signed-in request is never cached, but its queries still filled the shared client. The next anonymous request for a public page could render that data, and ISR would cache the page and serve it to every visitor until it revalidated.
- **Static generation.** A page could carry data fetched for an earlier page of the same build.
- **Memory.** The cache grew for the life of the process.

None of this needs a bug in the query library. It is the meeting of two correct things: a cache that lives as long as its module, and a server that serves many people from one module.

## How we found it

It came from our own review. We filed [#4998](https://github.com/pyreon/pyreon/issues/4998) on 1 December 2026 while reviewing how our libraries fit together: the `create-zero` templates created the client at module scope, and so did the query docs. The tests that came with the fix put two simulated visitors through one client and check that the second never sees what the first wrote. The fix, [#5000](https://github.com/pyreon/pyreon/pull/5000), merged the next morning, and it ships in 0.56.

## The fix: make the common code safe, not the careful code

The textbook answer is "create the client per request". It is correct, and it is advice: every app has to remember it, and every app that copied the old scaffold already had the shared client. We wanted the line people already write to be the safe line.

So in 0.56, a `QueryClient` from `@pyreon/query` is **request-scoped on the server**. While a server request is active, every method call on your client runs on that request's own client, which starts empty and is cleared when the request ends, whether it rendered, threw or was aborted. A request is its render, its route loaders and everything they await, identified by the request itself (not `typeof document`, so a server that registers DOM globals is covered too).

What stays the same is what you configured: default options, query and mutation defaults, your subclass's overrides, your cache `config` callbacks and their listeners. What never crosses a request is data. Hooks, `useQueryClient()`, `HydrationBoundary`, a loader calling the client directly, `dehydrate` and `hydrate` all go through the same methods, so they all see the same per-request cache. A loader that warms a query and the render that reads it still share one fetch.

The scaffold now declares the client like this:

```ts
// src/lib/query-client.ts
import { defineQueryClient, QueryClient } from '@pyreon/query'

export const getQueryClient = defineQueryClient(
  () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } }),
)
```

`defineQueryClient` creates the client on first use and returns the same one afterwards. It is the lazy form of a module-level client, request-scoped the same way. An existing app whose client comes from `@pyreon/query` stops leaking in its renders and loaders by upgrading, with no code change.

Two behaviours change on purpose, both toward "deny by default":

- **`dehydrate` outside a request returns an empty state** on a server, with a development warning. There, the client is shared by every caller, so serializing it could ship someone else's data. A custom server runs the prefetch, the render and `dehydrate` inside one `runWithRequestContext` from `@pyreon/runtime-server`.
- **Data written outside a request is never rendered by one.** A startup prefetch does not reach pages. For data that is the same for every visitor, there are two supported forms: a memoised `queryFn` (each request's query resolves from memory, no network call), or a second client created with `shareAcrossRequests: true` and used only for public data. Never put per-visitor data in either.

## What we chose not to ship

The first version of the fix had a seed API, `prefetchForEveryRequest`, for public data that every request should start with. Round after round of review found the request isolation sound and every new defect in the seed machinery. So we removed it: the security fix shipped without it, smaller and with nothing in it that the reviews had not cleared. Public data goes through the two forms above, which need no new API. If seeds come back, they come back as their own change.

## Server code stays on the server

Request scoping is server code, and a browser never has a request to scope. [#5021](https://github.com/pyreon/pyreon/pull/5021) split `@pyreon/query` into two builds with the same exports, classes and types. The default entry installs the request scoping; the `browser` export condition resolves a build without it. Node, Bun and Deno get the default, edge runtimes get it through `workerd`, `worker`, `edge-light` and `deno`, and a new `pyreon-server` condition, which `@pyreon/vite-plugin` sets for every server environment, picks it for Vite SSR and for test suites that render on the server.

The split fails closed. If a bundler ever hands the browser build to a process that also loads the server renderer, every client method throws `[Pyreon] @pyreon/query's browser build is running on a server`, inside and outside requests. A request that would have shared data fails loudly instead, and the message says which condition to add (`conditions: ['pyreon-server']` for esbuild, `exportConditions` for Rollup, `customExportConditions` for Jest).

## What is still open

A fix you can trust says where it stops. These are documented on the [query docs page](https://pyreon.dev/docs/query) and warned about in development where they can be detected:

- **API routes, server actions and middleware** run before the render, outside the request ([#5012](https://github.com/pyreon/pyreon/issues/5012)). A module-level client used there is one cache for every such caller. Create a client per call there, or wrap the code in `runWithRequestContext`. The change that runs them inside the request scope, so stores and query clients behave the same there as in a render, is in review.
- **Objects obtained inside a request and kept past it.** Your client and its Pyreon caches are safe to keep. A `Query`, a `Mutation` or an observer built during a request is that request's own: kept in a module variable, it carries that request's data into the next.
- **A lost async context.** A callback that loses the request's context reads the shared client.
- **Two copies of `@pyreon/reactivity` in one server process** turn isolation off. `npm ls @pyreon/reactivity` shows whether you have them.

## Check your own app, whatever it is built with

The class is not specific to Pyreon or to query libraries. Here is what we would look for in any server-rendered app:

1. **Search for module-level state in code the server runs.** `new QueryClient(`, `new Map()`, `createStore(`, `let cache =`, a top-level object you write into. For each one, ask: who else does this process serve?
2. **Find cache keys that do not name the user, filled by fetchers that read the request.** `['me']`, `['cart']`, `'settings'`. If the fetcher reads a cookie, a session or a header, the key must be scoped to the request, or the cache must be.
3. **Read what you serialize into the page.** Whatever state you embed for hydration, make sure it holds only what this request wrote, not everything the cache holds.
4. **Look at your full-page cache with a signed-in session.** A personalised request must never fill something an anonymous request renders and the cache stores.
5. **Follow code that runs outside the render.** API routes, middleware, webhooks and jobs share module state too.
6. **Test it with two visitors.** This works against any server, in any language:

```ts
const page = (cookie: string) =>
  fetch('http://localhost:3000/', { headers: { cookie } }).then((r) => r.text())

const alice = await page('session=alice')
const bob = await page('session=bob')

expect(alice).toContain('Alice')
expect(bob).not.toContain('Alice')
```

Run it once with a warm cache and once right after a deploy. A test that fails here is the cheapest place to find this bug.

## Upgrade

Pyreon 0.56 has the fix. Move every `@pyreon/*` package with `pyreon upgrade --to 0.56.0 --write`, then install. If you cannot upgrade yet, create the client inside the root component so every server render gets its own, and never call a module-level client from a route loader or dehydrate it on the server.

Starting fresh? `npm create @pyreon/zero@latest` scaffolds the safe shape. And if you find a shape we missed, [open an issue](https://github.com/pyreon/pyreon/issues): that is how this one got fixed.
