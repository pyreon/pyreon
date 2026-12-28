---
title: "How to use TanStack Query with signals, server rendering included"
description: "Use TanStack Query in a signals framework: reactive query keys, mutations that invalidate, server prefetch and hydration, and the mistakes that break each one."
date: 2026-12-24
slug: tanstack-query-with-signals
tags: [javascript, tanstack-query, ssr, webdev]
cover: /blog/covers/tanstack-query-with-signals.png
---

TanStack Query is not tied to React. Its engine, `@tanstack/query-core`, is a `QueryClient` that owns the cache and a `QueryObserver` that reports changes to one query. Every adapter turns those reports into its framework's reactivity. With signals, the adapter writes `data`, `error`, `isFetching` and the other fields into separate signals, so you use it like this: read your own signals inside the query options to make the key follow them, read the result's fields where you render them, and never branch on them with an early return.

This guide shows the setup, a complete component, server prefetch with hydration, and the mistakes that break each step, with the symptom each one produces.

## What an adapter does

```ts
import { QueryClient, QueryObserver } from '@tanstack/query-core'

const client = new QueryClient()
client.mount() // refetch on window focus and on reconnect

const observer = new QueryObserver(client, {
  queryKey: ['todos'],
  queryFn: ({ signal }) => fetch('/api/todos', { signal }).then((r) => r.json()),
})

observer.subscribe((result) => {
  // result.data, result.error, result.status, result.isFetching …
})
```

React's adapter stores `result` and re-renders the component, skipping fields the component never read. A signals adapter writes each field into its own signal: a spinner bound to `isFetching` and a list bound to `data` update independently, and the component function does not run again. That is why the rules below are about *where* you read a field, not about memoising.

## A complete component

With `@pyreon/query`, `useQuery` takes a **function** that returns the options. Signals read inside it are tracked: when they change, the options are re-evaluated and a new key means a new fetch.

```tsx
// src/routes/todos.tsx
import { For, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { keepPreviousData, useMutation, useQuery } from '@pyreon/query'

interface Todo {
  id: number
  title: string
}

type Filter = 'all' | 'open'

// One definition for the component and the server loader, so the keys always match.
export const todosQuery = (filter: Filter) => ({
  queryKey: ['todos', filter],
  queryFn: ({ signal: abort }: { signal: AbortSignal }) =>
    fetch(`/api/todos?filter=${filter}`, { signal: abort }).then((r) => r.json() as Promise<Todo[]>),
})

export default function Todos() {
  const filter = signal<Filter>('all')

  const todos = useQuery(() => ({
    ...todosQuery(filter()),
    placeholderData: keepPreviousData, // keep the old list on screen while the new one loads
    staleTime: 30_000,
  }))

  const addTodo = useMutation({
    mutationFn: (title: string) =>
      fetch('/api/todos', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title }),
      }),
    invalidates: [['todos']], // on success, invalidate every query whose key starts with 'todos'
  })

  return (
    <section>
      <button onClick={() => filter.set(filter() === 'all' ? 'open' : 'all')}>
        Showing: {filter()}
      </button>
      <button onClick={() => addTodo.mutate('Write the guide')} disabled={addTodo.isPending()}>
        Add
      </button>
      <Show when={() => todos.isError()}>
        <p role="alert">{String(todos.error())}</p>
      </Show>
      <Show when={() => todos.isSuccess()} fallback={<p>Loading…</p>}>
        <ul>
          <For each={todos.data() ?? []} by={(todo) => todo.id}>
            {(todo) => <li>{todo.title}</li>}
          </For>
        </ul>
      </Show>
    </section>
  )
}
```

Notes on the choices:

- The `AbortSignal` goes to `fetch`, so switching the filter twice cancels the first request instead of letting it race the second.
- `invalidates` is a `@pyreon/query` addition to TanStack's mutation options. `onSuccess`, `onMutate` for optimistic updates, and the rest of TanStack's options work as upstream documents them.
- `mutate` puts a failure in `addTodo.error()` instead of throwing; use `mutateAsync` to `await` and `catch`.
- `staleTime` defaults to `0` in TanStack Query, which refetches on every mount and window focus. Pick a value per screen.

The component must sit under a `<QueryClientProvider client={…}>`, usually in the root layout (next section).

## Prefetch on the server, start from it in the browser

Goal: the server HTML already has the list, and the browser does not fetch it again on load. **From 0.60 two pieces do it**: the client and the loader. The page then carries the data by itself; 0.56 to 0.59 need two more pieces, at the end of this section. All of it uses `defineQueryClient` and the per-request client on the server, both **from 0.56**; why the per-request part matters is in [One visitor's data must never reach another](https://pyreon.dev/blog/one-visitors-data-must-never-reach-another). On 0.55, a `QueryClient` at module scope is one cache for every visitor the server renders: create the client in the root component's body instead, and do not call a module-level client from a loader or dehydrate it on the server.

**1. Declare the client once** and provide it in the root layout.

```ts
// src/lib/query-client.ts
import { defineQueryClient, QueryClient } from '@pyreon/query'

export const getQueryClient = defineQueryClient(
  () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } }),
)
```

```tsx
// src/routes/_layout.tsx
import { QueryClientProvider } from '@pyreon/query'
import { RouterView } from '@pyreon/router'
import { getQueryClient } from '../lib/query-client'

export function layout() {
  return (
    <QueryClientProvider client={getQueryClient()}>
      <RouterView />
    </QueryClientProvider>
  )
}
```

**2. Warm the cache in the route's loader**, which runs inside the request before the page renders. Add to `src/routes/todos.tsx`:

```ts
import { getQueryClient } from '../lib/query-client'

export const loader = async () => {
  await getQueryClient().query({ ...todosQuery('all'), staleTime: 'static' })
}
```

`staleTime: 'static'` fetches the list only if the cache does not have it.

Await the query and return nothing: what a loader returns is written into the page as loader data, so returning the list would send it twice. If the fetch fails, `client.query` throws: the server answers 500, and a navigation in the browser shows the route's `errorComponent`. `prefetchQuery` would hide the failure and render the loading state.

From 0.60 this is all. `Todos` reads the query while the server renders it, so its data goes into the page, and the browser's client starts with it. `staleTime` counts from when the server fetched it. [Which queries are sent, and which never are](https://pyreon.dev/docs/query#server-rendered-data) is in the docs. In short: only what a component read, on a page that rendered without an error, and `transfer: false` keeps a query on the server.

**On 0.56 to 0.59, write the cache into the page yourself.** Render `<QueryState />` inside the `Todos` page.

```tsx
// src/components/QueryState.tsx
import { dehydrate, useQueryClient } from '@pyreon/query'
import { stringifyLoaderDataForScript } from '@pyreon/router'

export function QueryState() {
  const state = dehydrate(useQueryClient())
  return (
    <script
      dangerouslySetInnerHTML={{ __html: `window.__PYREON_QUERY_STATE__ = ${stringifyLoaderDataForScript(state)}` }}
    />
  )
}
```

`stringifyLoaderDataForScript` escapes the output, which is what makes the raw `dangerouslySetInnerHTML` safe here. A bare `JSON.stringify` is an injection hole: cached data is user data, and a title containing `</script>` closes the element. Do not use the `innerHTML` prop instead: Pyreon sanitizes it in the browser, and a server render refuses it with a `[Pyreon]` error because it cannot sanitize there.

Then hydrate before the app starts:

```ts
// src/entry-client.ts
import { type DehydratedState, hydrate } from '@pyreon/query'
import { startClient } from '@pyreon/zero/client'
import { routes } from 'virtual:zero/routes'
import { getQueryClient } from './lib/query-client'

const state = (window as { __PYREON_QUERY_STATE__?: DehydratedState }).__PYREON_QUERY_STATE__
if (state) hydrate(getQueryClient(), state)

startClient({ routes })
```

`<HydrationBoundary state={…}>` is the in-tree alternative to that entry. Delete both when you upgrade to 0.60, or the page carries the data twice.

## Mistakes and their symptoms

**Changing the filter shows the old list and the network tab stays quiet.** The key does not contain the value the `queryFn` reads, or the signal is read outside the options function (`const f = filter()` above `useQuery`). Read it inside.

**The spinner never goes away, although the request returned 200.** An early `if (todos.isPending()) return <Spinner />` in the component body. A component body runs once, so it stays on that branch. Use `<Show>`.

**A value from the query is `undefined` forever.** `const items = todos.data()` in the component body reads once. Read `todos.data()` in JSX, a `computed` or an `effect`.

**Every navigation shows loading spinners again.** The `QueryClient` is created inside a component or layout body; when that runs again, the cache goes with it. Create it once, in a module, as in step 1.

**The server HTML shows "Loading…" and the browser requests the same data again.** The loader's key differs from the component's (`['todos']` against `['todos', 'all']`), or the loader is missing. Share one options factory, as `todosQuery` does.

**The page has the data and the browser fetches it anyway (0.60).** The query is stale on arrival, because `staleTime` is `0`, or its value would change in JSON, such as a `Date`; dev mode names the field. Return plain JSON and convert in `select`.

**The serialised state is empty, and dev mode warns.** From 0.56, `dehydrate` on a server returns an empty state outside a request, for example when a custom server calls it after `renderToString` returned. Call it during the render, as `QueryState` does, or inside the same `runWithRequestContext` as the render.

## Checklist

- [ ] Signals are read inside the options function, and every value the `queryFn` uses is in the key.
- [ ] Each `queryFn` passes the `AbortSignal` to `fetch`.
- [ ] Loading and error states use `<Show>`, never an early return.
- [ ] Mutations invalidate the keys they change.
- [ ] `staleTime` is set on purpose.
- [ ] One client, declared in a module; on a server, one cache per request.
- [ ] Loader and component share one options factory.
- [ ] Before 0.60: dehydrated state goes through an escaping serialiser.

Every hook and option, including public data shared across requests and custom servers, is on the [query docs page](https://pyreon.dev/docs/query).
