---
title: "Data Fetching & Caching"
description: "How to fetch, cache, mutate, and reactively refetch server data in Pyreon with @pyreon/query — the signal-native TanStack Query adapter."
---

Fetch server data, cache it, keep it fresh, and mutate it — with `@pyreon/query`, Pyreon's adapter over TanStack Query. Every result field (`data`, `error`, `isFetching`) is an independent signal, so reading one doesn't subscribe a component to the others, and a refetch patches only the DOM that actually changed.

## When to use it

- You read data from a server/API and want caching, deduplication, background refetch, and stale-while-revalidate for free.
- You mutate server state and want the affected queries to refetch automatically.
- You need infinite/paginated lists, parallel queries, or Suspense-driven loading.

## When **not** to use it

- Purely client-side state with no server round-trip — reach for a plain `signal()` or `@pyreon/store`.
- A one-off fetch with no caching needs — `@pyreon/hooks`' `useFetch` (`{ data, error, isPending, refetch }`) is the thin option.

## Setup

Declare the client with `defineQueryClient` and wrap your app once in a `QueryClientProvider`:

```tsx
import { defineQueryClient, QueryClient, QueryClientProvider } from '@pyreon/query'

// One client for the app. On the server it is request-scoped: each request's
// render and loaders use that request's own cache (see /docs/query).
export const getQueryClient = defineQueryClient(() => new QueryClient())

export function App() {
  return (
    <QueryClientProvider client={getQueryClient()}>
      <Posts />
    </QueryClientProvider>
  )
}
```

## Reading data

`useQuery` takes its options **as a function** — that is the single most important rule in this guide. The function re-runs when any signal it reads changes, so a query keyed on a signal refetches automatically:

```tsx
// @check
import { useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'

const userId = signal(1)

function User() {
  const q = useQuery(() => ({
    queryKey: ['user', userId()],          // reads the signal → refetches on change
    queryFn: async () => {
      const response = await fetch(`/api/users/${userId()}`)
      // fetch does not fail on an error status, so throw here.
      if (!response.ok) throw new Error(`The server answered ${response.status}`)

      return response.json()
    },
  }))

  // Each field is its own signal. Read it in the JSX.
  return <div>{q.isPending() ? 'Loading…' : q.data()?.name}</div>
}
```

Here is a live, runnable query that caches by key and refetches when the key changes:

<Example file="./examples/query/usequery-fetch-cache-by-key" />

## Mutating data

`useMutation` is the exception to the function-options rule — its options are a **plain object** (mutations are imperative, nothing to track). Use `invalidates` to refetch affected queries on success:

```tsx
import { useMutation } from '@pyreon/query'

function AddPost() {
  const create = useMutation({
    mutationFn: (title: string) =>
      fetch('/api/posts', { method: 'POST', body: JSON.stringify({ title }) }),
    invalidates: [['posts']], // refetch every query whose key starts with ['posts']
  })

  return <button onClick={() => create.mutate('Hello')}>Add</button>
}
```

## Other shapes

- **Parallel** — `useQueries(() => [...])`, or the named form `defineQueries({ user: () => opts, posts: () => opts })` for a typed object instead of an array.
- **Infinite** — `useInfiniteQuery(() => ({ queryKey, queryFn, getNextPageParam }))`.
- **Suspense** — `useSuspenseQuery` with a [`QuerySuspense`](/docs/query#querysuspense) around the content. Pass it an `error` with a button that calls `refetch()`.
- **Imperative access** — `useQueryClient()` for the nearest client; global spinners via `useIsFetching()` / `useIsMutating()` (each returns `Signal<number>`).

## Common pitfalls

- **Passing `useQuery` options as an object.** `useQuery({ queryKey, queryFn })` does not compile. The options are a function, `useQuery(() => ({ ... }))`, so that the query follows the signals in it. (`@pyreon/lint`'s `query-options-as-function` rule and MCP `validate` both flag this.)
- **Reading a result field outside a reactive scope.** `const d = q.data()` at component-body top captures one value. Read `q.data()` inside JSX / an `effect` / a `computed` so it tracks.
- **Forgetting the provider.** `useQueryClient()` throws if no `QueryClientProvider` is mounted above.

## Related

- [Query reference](/docs/reference/query) — every export with signatures
- [Query package guide](/docs/query)
- [Reactive context](/docs/patterns/reactive-context)
- [Forms & Validation](/docs/guides/forms)
