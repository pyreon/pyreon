---
title: Query
description: Reactive data fetching powered by TanStack Query with fine-grained signal integration.
---

<ProductPitch id="query" />

<LiveDemo id="query" />

`@pyreon/query` is the Pyreon adapter for [TanStack Query](https://tanstack.com/query). It wraps TanStack Query's observer pattern with Pyreon's fine-grained reactivity signals, so each property (`data`, `error`, `isPending`, etc.) is an independent signal that only triggers updates for the effects that depend on it.

<PackageBadge name="@pyreon/query" href="/docs/query" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/query
```

```bash [bun]
bun add @pyreon/query
```

```bash [pnpm]
pnpm add @pyreon/query
```

```bash [yarn]
yarn add @pyreon/query
```

:::

TanStack Query core is included as a dependency -- you do not need to install `@tanstack/query-core` separately.

## Quick Start

Wrap your app in a `QueryClientProvider`, and read data with `useQuery`:

```tsx
import { Async, For } from '@pyreon/core'
import { defineQueryClient, QueryClient, QueryClientProvider, useQuery } from '@pyreon/query'

const getQueryClient = defineQueryClient(() => new QueryClient())

type User = { id: number; name: string }

async function fetchUsers(): Promise<User[]> {
  const response = await fetch('/api/users')
  if (!response.ok) throw new Error(`The server answered ${response.status}`)

  return response.json()
}

function UserList() {
  const users = useQuery(() => ({ queryKey: ['users'], queryFn: fetchUsers }))

  return (
    <Async
      of={users}
      pending={<p>Loading…</p>}
      error={() => (
        <>
          <p>The users could not be loaded.</p>
          <button onClick={() => users.refetch()}>Try again</button>
        </>
      )}
    >
      {(rows) => (
        <ul>
          <For each={rows} by={(user) => user.id}>
            {(user) => <li>{user.name}</li>}
          </For>
        </ul>
      )}
    </Async>
  )
}

export function App() {
  return (
    <QueryClientProvider client={getQueryClient()}>
      <UserList />
    </QueryClientProvider>
  )
}
```

- `queryKey` names the data. Every component that uses the same key shares one request and one cached result.
- `queryFn` loads it. `fetch` does not fail on an error status such as 500, so check `response.ok` and throw.
- [`<Async>`](/docs/core#async) shows the waiting text, the error or the list. `rows` is a function that returns the data, never `undefined`.
- `isPending()`, `isError()`, `isSuccess()` and `data()` are signals. Each part of the page updates on its own.

A failed request is tried three more times before the error is shown.

Rows keep their elements when the data is loaded again. If a field of a row can change on the server, read it as shown in [Keyed list rendering](/docs/patterns/keyed-lists).

## Setup

### QueryClientProvider

Wrap your app with `QueryClientProvider` to provide a `QueryClient` to all descendant components. If the server renders your app, create the client with `defineQueryClient`, as in the Quick Start: each request then gets [its own cache](#one-client-per-request-on-the-server).

```tsx
// @check
import { mount } from '@pyreon/runtime-dom'
import { QueryClient, QueryClientProvider } from '@pyreon/query'

declare function MyApp(): JSX.Element

const queryClient = new QueryClient()

mount(
  <QueryClientProvider client={queryClient}>
    <MyApp />
  </QueryClientProvider>,
  document.getElementById('app')!,
)
```

`QueryClientProvider` internally:

1. Provides the `QueryClient` to its subtree via `provide()`, so all descendants can read it with `useQueryClient()`.
2. Calls `client.mount()` on mount -- this activates window focus refetching and online/offline handling.
3. Calls `client.unmount()` on unmount -- this unsubscribes `focusManager` and `onlineManager`.

`provideQueryClient(client)` does the same from the body of a component. Call it before the first query hook of that component.

### QueryClient Configuration

```ts
export const getQueryClient = defineQueryClient(() => new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000, // 5 minutes
      gcTime: 10 * 60 * 1000, // 10 minutes (garbage collection)
      retry: 3, // retry failed queries 3 times
      retryDelay: (
        attempt, // exponential backoff
      ) => Math.min(1000 * 2 ** attempt, 30000),
      refetchOnWindowFocus: true, // refetch when tab regains focus
      refetchOnReconnect: true, // refetch when network reconnects
      refetchOnMount: true, // refetch when component mounts
    },
    mutations: {
      retry: 0, // don't retry mutations by default
    },
  },
}))
```

### useQueryClient

Gives you the client from a component, to work with the cache yourself. It throws an error when there is no `QueryClientProvider` above the component.

```tsx
import { useQueryClient } from '@pyreon/query'

export function RefreshButton() {
  const client = useQueryClient()

  return <button onClick={() => client.invalidateQueries({ queryKey: ['posts'] })}>Load the posts again</button>
}
```

[Query Invalidation and Refetching](#query-invalidation-and-refetching) lists what the client can do.

## Queries

The examples from here on load their data with this helper. `fetch` does not fail on an error status such as 500, so the helper throws:

```ts title="src/api.ts"
export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal: signal ?? null })
  if (!response.ok) throw new Error(`The server answered ${response.status}`)

  return response.json()
}
```

### useQuery

Loads data and keeps it in the cache. The result is a set of signals, one for each part: the data, the error, the state of the request.

The options are a function. When a signal that it reads changes, the query loads the data for the new value:

```ts
import { useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { getJson } from './api'

type User = { id: number; name: string }

const userId = signal(1)

const user = useQuery(() => ({
  queryKey: ['user', userId()],
  queryFn: (): Promise<User> => getJson(`/api/users/${userId()}`),
}))
```

<Example file="./examples/query/usequery-fetch-cache-by-key" title="useQuery — fetch + cache by key" />

#### UseQueryResult

| Signal       | Type                                        | Description                                  |
| ------------ | ------------------------------------------- | -------------------------------------------- |
| `data`       | `Signal<TData \| undefined>`                | The resolved data                            |
| `error`      | `Signal<TError \| undefined>`               | The error, if any                            |
| `status`     | `Signal<'pending' \| 'error' \| 'success'>` | Current status                               |
| `isPending`  | `Signal<boolean>`                           | No data yet (initial load)                   |
| `pending`    | `Signal<boolean>`                           | The same signal as `isPending`. Every source for [`<Async>`](#loading-error-and-empty-states) has it |
| `isLoading`  | `Signal<boolean>`                           | First fetch in progress                      |
| `isFetching` | `Signal<boolean>`                           | Any fetch in progress (including background) |
| `isError`    | `Signal<boolean>`                           | Query has errored                            |
| `isSuccess`  | `Signal<boolean>`                           | Query has data                               |
| `result`     | `Signal<QueryObserverResult>`               | Full observer result                         |

| Method      | Description                                    |
| ----------- | ---------------------------------------------- |
| `refetch()` | Manually trigger a refetch. Returns a promise. |

#### All useQuery Options

`queryKey` and `queryFn` are all you need. These are the options that apps use most:

| Option | Default | What it does |
| --- | --- | --- |
| `enabled` | `true` | `false` lets the query wait |
| `staleTime` | `0` | How long data counts as fresh, in milliseconds. Fresh data is not loaded again. |
| `gcTime` | 5 minutes | How long data that no component uses stays in the cache |
| `refetchInterval` | `false` | Loads again every so many milliseconds. A function gets the query and returns the time, or `false` to stop: [Polling](/docs/recipes#polling-auto-refetch) |
| `refetchIntervalInBackground` | `false` | Keeps doing that while the tab is hidden |
| `refetchOnMount` | `true` | Loads old data again when a component starts to use it |
| `refetchOnWindowFocus` | `true` | Loads old data again when the visitor comes back to the tab |
| `refetchOnReconnect` | `true` | Loads old data again when the network is back |
| `retry` | `3` | How often a failed request is tried again. Also `false`, or a function |
| `retryDelay` | 1 s, 2 s, 4 s … up to 30 s | How long to wait before the next try |
| `throwOnError` | `false` | Since 0.62: `true` gives a failure to the nearest `ErrorBoundary`. Also a function: [Errors for a Boundary](#errors-for-a-boundary) |
| `select` | | Picks or changes what the component gets |
| `placeholderData` | | Shown until the data arrives, and not kept in the cache |
| `initialData` | | Put into the cache as if it had been loaded |
| `initialDataUpdatedAt` | now | When `initialData` was loaded, in milliseconds |

"Old" means older than `staleTime`. The other options are those of [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/reference/useQuery).

#### A Query That Follows a Signal

The options are a function, so the query follows the signals that it reads. When `userId` changes, the query loads the other user, or takes it from the cache:

```tsx
import { Async } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'

type User = { id: number; name: string }

async function fetchUser(id: number): Promise<User> {
  const response = await fetch(`/api/users/${id}`)
  if (!response.ok) throw new Error(`The server answered ${response.status}`)

  return response.json()
}

function UserCard() {
  const userId = signal(1)
  const user = useQuery(() => ({
    queryKey: ['user', userId()],
    queryFn: () => fetchUser(userId()),
  }))

  return (
    <>
      <Async of={user} pending={<p>Loading…</p>} error={() => <p>The user could not be loaded.</p>}>
        {(data) => <h2>{data().name}</h2>}
      </Async>
      <button onClick={() => userId.update((id) => id + 1)}>Next user</button>
    </>
  )
}
```

#### Reactive Query Keys

Put every value into the key that changes the answer. Here these are a text and a category:

```tsx
import { Async, For, Show } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { getJson } from './api'

type Result = { id: number; title: string }

export function Search() {
  const text = signal('')
  const category = signal('all')

  const results = useQuery(() => ({
    queryKey: ['search', text(), category()],
    queryFn: ({ signal: abort }): Promise<Result[]> =>
      getJson(`/api/search?${new URLSearchParams({ q: text(), category: category() })}`, abort),
    enabled: text() !== '', // no request before something is typed
    staleTime: 60_000, // the same search again within a minute comes from the cache
  }))

  return (
    <>
      <input type="search" aria-label="Search" value={text()} onInput={(event) => text.set(event.currentTarget.value)} />
      <select aria-label="Category" value={category()} onChange={(event) => category.set(event.currentTarget.value)}>
        <option value="all">All</option>
        <option value="posts">Posts</option>
        <option value="users">Users</option>
      </select>

      <Show when={text() !== ''}>
        <Async
          of={results}
          pending={<p>Searching…</p>}
          error={() => <p>The search did not work. Please try again.</p>}
          empty={<p>Nothing found.</p>}
        >
          {(found) => (
            <ul>
              <For each={found} by={(result) => result.id}>
                {(result) => <li>{result.title}</li>}
              </For>
            </ul>
          )}
        </Async>
      </Show>
    </>
  )
}
```

To keep the old results on the page while the new ones load, add `placeholderData: keepPreviousData`, as in [Offset-Based Pagination](#offset-based-pagination).

#### Conditional/Enabled Queries

With `enabled: false` a query waits. Use it when the query needs something that is not there yet:

```tsx
import { Async, For, Show } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { getJson } from './api'

type Post = { id: number; title: string }

export function UserPosts(props: { userId: number | null }) {
  const posts = useQuery(() => ({
    queryKey: ['posts', { user: props.userId }],
    queryFn: (): Promise<Post[]> => getJson(`/api/users/${props.userId}/posts`),
    enabled: props.userId !== null,
  }))

  return (
    <Show when={props.userId !== null} fallback={<p>Choose a user to see the posts.</p>}>
      <Async
        of={posts}
        pending={<p>Loading…</p>}
        error={() => <p>The posts could not be loaded.</p>}
        empty={<p>No posts yet.</p>}
      >
        {(rows) => (
          <ul>
            <For each={rows} by={(post) => post.id}>
              {(post) => <li>{post.title}</li>}
            </For>
          </ul>
        )}
      </Async>
    </Show>
  )
}
```

A query that waits has no data, so `isPending()` is true, and `<Async>` alone would show "Loading…" until it starts. That is why the `<Show>` is around it. `isLoading()` is true only while the first request is on its way.

#### Data Transformation with select

`select` picks or changes what the component gets. The cache keeps the full answer, so another component can select something else from it:

```ts
import { useQuery } from '@pyreon/query'
import { getJson } from './api'

type User = { id: number; name: string; email: string }

const names = useQuery(() => ({
  queryKey: ['users'],
  queryFn: (): Promise<User[]> => getJson('/api/users'),
  select: (users: User[]) => users.map((user) => user.name),
}))

names.data() // string[] | undefined
```

When the e-mail address of a user changes, `names.data()` stays the same, and nothing on the page is updated.

#### Query Cancellation

Your `queryFn` gets an `AbortSignal`. Pass it on, and a request that nobody needs any more is stopped: when the key changes, or when the last component that uses the query is removed.

```ts
import { useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { getJson } from './api'

type Result = { id: number; title: string }

const text = signal('')

const results = useQuery(() => ({
  queryKey: ['search', text()],
  queryFn: ({ signal: abort }): Promise<Result[]> => getJson(`/api/search?q=${encodeURIComponent(text())}`, abort),
}))
```

## Mutations

### useMutation

Sends a change: create, update or delete. The options are a plain object, because a change starts when you call it and not when a signal changes.

```tsx
import { Show } from '@pyreon/core'
import { useMutation } from '@pyreon/query'

async function archivePost(id: number): Promise<void> {
  const response = await fetch(`/api/posts/${id}/archive`, { method: 'POST' })
  if (!response.ok) throw new Error(`The server answered ${response.status}`)
}

export function ArchiveButton(props: { postId: number }) {
  const archive = useMutation({
    mutationFn: (id: number) => archivePost(id),
    invalidates: [['posts']], // then load every query again whose key starts with 'posts'
  })

  return (
    <>
      <button disabled={archive.isPending()} onClick={() => archive.mutate(props.postId)}>
        {archive.isPending() ? 'Archiving…' : 'Archive'}
      </button>
      <Show when={archive.isError()}>
        <p role="alert">The post could not be archived. Please try again.</p>
      </Show>
    </>
  )
}
```

`mutate()` never throws an error; read it from `isError()` and `error()`, or since 0.62 let [a boundary](#errors-for-a-boundary) show it. When your code has to wait for the answer, use `mutateAsync()`. It returns a promise that fails when the request fails:

```ts
async function archiveAndLeave(id: number) {
  try {
    await archive.mutateAsync(id)
    leave()
  } catch {
    // archive.isError() is true, and the message is on the page.
  }
}
```

#### UseMutationResult

| Signal      | Type                                                  | Description                     |
| ----------- | ----------------------------------------------------- | ------------------------------- |
| `data`      | `Signal<TData \| undefined>`                          | The mutation result data        |
| `error`     | `Signal<TError \| undefined>`                         | The error, if any               |
| `status`    | `Signal<'idle' \| 'pending' \| 'success' \| 'error'>` | Current status                  |
| `isPending` | `Signal<boolean>`                                     | Mutation is in flight           |
| `isSuccess` | `Signal<boolean>`                                     | Mutation succeeded              |
| `isError`   | `Signal<boolean>`                                     | Mutation errored                |
| `isIdle`    | `Signal<boolean>`                                     | Mutation hasn't been called yet |

| Method                             | Description                                                 |
| ---------------------------------- | ----------------------------------------------------------- |
| `mutate(variables, options?)`      | Fire the mutation. Error is captured in signal, not thrown. |
| `mutateAsync(variables, options?)` | Fire the mutation and return a promise. Throws on error.    |
| `reset()`                          | Reset mutation state back to idle.                          |

#### Mutation Callbacks

| Option | When it runs | What it gets |
| --- | --- | --- |
| `onMutate` | before the request | the variables. What it returns is the `context` of the others |
| `onSuccess` | after the server accepted the change | data, variables, context |
| `onError` | after the request failed | error, variables, context |
| `onSettled` | after both | data, error, variables, context |

When one of them returns a promise, the mutation waits for it and stays `isPending()`. [Optimistic Updates](#optimistic-updates) uses three of them together.

#### Per-Call Callbacks

Pass callbacks to `mutate()` for something that only this call needs. They run after those of `useMutation`:

```tsx
import { useMutation } from '@pyreon/query'

async function saveName(name: string): Promise<void> {
  const response = await fetch('/api/me/name', { method: 'PUT', body: name })
  if (!response.ok) throw new Error(`The server answered ${response.status}`)
}

export function SaveButton(props: { name: string; onSaved: () => void }) {
  const save = useMutation({ mutationFn: (name: string) => saveName(name), invalidates: [['me']] })

  return <button onClick={() => save.mutate(props.name, { onSuccess: () => props.onSaved() })}>Save and close</button>
}
```

They do not run when the component has been removed in the meantime. Work that must happen in any case belongs in `useMutation`.

#### Optimistic Updates

Show the change at once, and take it back if the server refuses it:

```tsx
import { useMutation, useQueryClient } from '@pyreon/query'

type Todo = { id: number; title: string; completed: boolean }

async function saveTodo(id: number, update: Partial<Todo>): Promise<Todo> {
  const response = await fetch(`/api/todos/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(update),
  })
  // fetch does not fail on an error status, so throw here: onError needs it.
  if (!response.ok) throw new Error(`The server answered ${response.status}`)

  return response.json()
}

export function TodoItem(props: { todo: Todo }) {
  const client = useQueryClient()
  const save = useMutation({
    mutationFn: (update: Partial<Todo>) => saveTodo(props.todo.id, update),

    onMutate: async (update) => {
      // A refetch that is on its way must not overwrite the change.
      await client.cancelQueries({ queryKey: ['todos'] })

      const previous = client.getQueryData<Todo[]>(['todos'])

      client.setQueryData<Todo[]>(['todos'], (todos) =>
        todos?.map((todo) => (todo.id === props.todo.id ? { ...todo, ...update } : todo)),
      )

      return { previous }
    },

    onError: (_error, _update, context) => {
      if (context?.previous) client.setQueryData(['todos'], context.previous)
    },

    onSettled: () => client.invalidateQueries({ queryKey: ['todos'] }),
  })

  return (
    <label>
      <input
        type="checkbox"
        checked={props.todo.completed}
        disabled={save.isPending()}
        onChange={(event) => save.mutate({ completed: event.currentTarget.checked })}
      />
      {props.todo.title}
    </label>
  )
}
```

In a list, pass the current todo to the row, so that the row also shows a change that was taken back:

```tsx
import { For } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { computed } from '@pyreon/reactivity'
import { getJson } from './api'

export function TodoList() {
  const todos = useQuery(() => ({
    queryKey: ['todos'],
    queryFn: (): Promise<Todo[]> => getJson('/api/todos'),
  }))
  const byId = computed(() => new Map(todos.data()?.map((todo) => [todo.id, todo])))

  return (
    <For each={todos.data() ?? []} by={(todo) => todo.id}>
      {(todo) => <TodoItem todo={byId().get(todo.id) ?? todo} />}
    </For>
  )
}
```

[When an item changes](/docs/patterns/keyed-lists#when-an-item-changes) explains why the row needs it.

#### CRUD Example

Keep the requests of one kind of data together. The components then only call them:

```ts title="src/todos.ts"
import { useMutation, useQuery } from '@pyreon/query'

export type Todo = { id: number; title: string; completed: boolean }

async function send<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`The server answered ${response.status}`)

  return response.status === 204 ? (undefined as T) : response.json()
}

export function useTodos() {
  const invalidates = [['todos']]

  return {
    todos: useQuery(() => ({
      queryKey: ['todos'],
      queryFn: () => send<Todo[]>('GET', '/api/todos'),
    })),
    create: useMutation({
      mutationFn: (title: string) => send<Todo>('POST', '/api/todos', { title, completed: false }),
      invalidates,
    }),
    update: useMutation({
      mutationFn: (todo: Todo) => send<Todo>('PATCH', `/api/todos/${todo.id}`, { completed: todo.completed }),
      invalidates,
    }),
    remove: useMutation({
      mutationFn: (id: number) => send<void>('DELETE', `/api/todos/${id}`),
      invalidates,
    }),
  }
}
```

```tsx title="src/todo-list.tsx"
import { For } from '@pyreon/core'
import { useTodos } from './todos'

export function TodoList() {
  const { todos, create, remove } = useTodos()

  return (
    <>
      <button onClick={() => create.mutate('Water the plants')}>Add</button>
      <ul>
        <For each={todos.data() ?? []} by={(todo) => todo.id}>
          {(todo) => (
            <li>
              {todo.title} <button onClick={() => remove.mutate(todo.id)}>Delete</button>
            </li>
          )}
        </For>
      </ul>
    </>
  )
}
```

With [`@pyreon/http`](/docs/http) you do not write `send` yourself.

### Signing out with a mutation

`resetScope('user')` (from `@pyreon/reactivity`) cancels the fetches and empties the cache of every client, persisted data included. [Data the server sent with the page](#server-rendered-data) that no client has taken yet, or that still streams in, is dropped too. It ends every mutation in flight for good: no callback runs, nothing is retried, and `mutateAsync()` rejects with an `AbortError`, so nothing of the old user is written back. That includes the one that signs out, so do everything in its `mutationFn`:

```tsx
const signOut = useMutation({
  mutationFn: async () => {
    await http.delete('/api/session')
    await resetScope('user')
    await router.replace('/login')
  },
})
```

A mutation that has to live on, because it navigates in `onSuccess` or its `mutateAsync()` is awaited, says so with `perUser: false`.

Data every user of the browser shares stays: pass `perUser: false` to the query, or in `defaultOptions.queries`. See [Signing out](/docs/guides/signing-out).

## Infinite Queries

### useInfiniteQuery

Subscribe to a paginated or infinite-scroll query. Returns all the signals from `useQuery` plus pagination-specific signals and methods.

```ts
import { useInfiniteQuery } from '@pyreon/query'
import { getJson } from './api'

type PostPage = { posts: { id: number; title: string }[]; nextCursor: string | null }

const posts = useInfiniteQuery(() => ({
  queryKey: ['posts'],
  queryFn: ({ pageParam }): Promise<PostPage> => getJson(`/api/posts?cursor=${pageParam}`),
  initialPageParam: '',
  getNextPageParam: (lastPage: PostPage) => lastPage.nextCursor, // null: this was the last page
}))

posts.data()?.pages // the pages loaded so far
posts.hasNextPage() // is there one more?
posts.fetchNextPage() // load it
posts.isFetchingNextPage() // true while it loads
```

`hasPreviousPage()`, `fetchPreviousPage()` and `isFetchingPreviousPage()` do the same in the other direction, with `getPreviousPageParam`.

#### UseInfiniteQueryResult

In addition to all `useQuery` signals, `useInfiniteQuery` returns:

| Signal                   | Type                                       | Description                              |
| ------------------------ | ------------------------------------------ | ---------------------------------------- |
| `data`                   | `Signal<InfiniteData<TData> \| undefined>` | Contains `pages` and `pageParams` arrays |
| `isFetchingNextPage`     | `Signal<boolean>`                          | True while fetching the next page        |
| `isFetchingPreviousPage` | `Signal<boolean>`                          | True while fetching the previous page    |
| `hasNextPage`            | `Signal<boolean>`                          | True if there are more pages to fetch    |
| `hasPreviousPage`        | `Signal<boolean>`                          | True if there are previous pages         |

| Method                | Description                                 |
| --------------------- | ------------------------------------------- |
| `fetchNextPage()`     | Fetch the next page. Returns a promise.     |
| `fetchPreviousPage()` | Fetch the previous page. Returns a promise. |
| `refetch()`           | Refetch all pages.                          |

#### Cursor-Based Pagination

```tsx
import { Async, For, Show } from '@pyreon/core'
import { useInfiniteQuery } from '@pyreon/query'

type Post = { id: number; title: string }
type PostPage = { posts: Post[]; nextCursor: string | null }

async function fetchPosts(cursor: string): Promise<PostPage> {
  const response = await fetch(`/api/posts?cursor=${cursor}`)
  if (!response.ok) throw new Error(`The server answered ${response.status}`)

  return response.json()
}

export function PostList() {
  const posts = useInfiniteQuery(() => ({
    queryKey: ['posts'],
    queryFn: ({ pageParam }) => fetchPosts(pageParam),
    initialPageParam: '',
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  }))

  return (
    <Async of={posts} pending={<p>Loading…</p>} error={() => <p>The posts could not be loaded.</p>}>
      {(list) => (
        <>
          <ul>
            <For each={list().pages.flatMap((page) => page.posts)} by={(post) => post.id}>
              {(post) => <li>{post.title}</li>}
            </For>
          </ul>
          <Show when={posts.hasNextPage()}>
            <button disabled={posts.isFetchingNextPage()} onClick={() => posts.fetchNextPage()}>
              {posts.isFetchingNextPage() ? 'Loading…' : 'Load more'}
            </button>
          </Show>
        </>
      )}
    </Async>
  )
}
```

The next page adds rows, and the ones on the page stay. `empty` of `<Async>` does not help here: the data is an object with `pages`, also when there are no rows. For a text such as "No posts yet", put a `<Show>` with a `fallback` around the list.

#### Infinite Scroll with Intersection Observer

[`useInfiniteScroll`](/docs/hooks#useinfinitescroll) from `@pyreon/hooks` loads the next page when the visitor comes near the end of the list:

```tsx
import { For, Show } from '@pyreon/core'
import { useInfiniteScroll } from '@pyreon/hooks'
import { useInfiniteQuery } from '@pyreon/query'
import { getJson } from './api'

type Post = { id: number; title: string }
type PostPage = { posts: Post[]; nextCursor: string | null }

export function Feed() {
  const feed = useInfiniteQuery(() => ({
    queryKey: ['feed'],
    queryFn: ({ pageParam }): Promise<PostPage> => getJson(`/api/posts?cursor=${pageParam}`),
    initialPageParam: '',
    getNextPageParam: (lastPage: PostPage) => lastPage.nextCursor,
  }))

  const { ref } = useInfiniteScroll(() => void feed.fetchNextPage(), {
    pending: () => feed.isFetching(),
    hasMore: () => feed.hasNextPage() && !feed.isError(), // after an error, the button below takes over
  })

  return (
    <div ref={ref} style="height: 400px; overflow-y: auto">
      <For each={feed.data()?.pages.flatMap((page) => page.posts) ?? []} by={(post) => post.id}>
        {(post) => <article>{post.title}</article>}
      </For>
      <Show when={feed.isFetching()}>
        <p>Loading…</p>
      </Show>
      <Show when={feed.isError()}>
        <button onClick={() => feed.fetchNextPage()}>Could not load more. Try again</button>
      </Show>
    </div>
  )
}
```

For very long lists, [`@pyreon/virtual`](/docs/virtual) keeps only the visible rows on the page.

#### Offset-Based Pagination

For numbered pages, use `useQuery` and put the page in the key. `keepPreviousData` leaves the old page on screen until the next one has arrived:

```tsx
import { For } from '@pyreon/core'
import { keepPreviousData, useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'

type User = { id: number; name: string }
type UserPage = { users: User[]; total: number }

const pageSize = 25

async function fetchPage(page: number): Promise<UserPage> {
  const response = await fetch(`/api/users?offset=${(page - 1) * pageSize}&limit=${pageSize}`)
  if (!response.ok) throw new Error(`The server answered ${response.status}`)

  return response.json()
}

export function UserPages() {
  const page = signal(1)
  const users = useQuery(() => ({
    queryKey: ['users', 'page', page()],
    queryFn: () => fetchPage(page()),
    placeholderData: keepPreviousData, // keeps the old page on screen while the next one loads
  }))

  return (
    <>
      <ul>
        <For each={users.data()?.users ?? []} by={(user) => user.id}>
          {(user) => <li>{user.name}</li>}
        </For>
      </ul>
      <button disabled={page() === 1} onClick={() => page.update((n) => n - 1)}>
        Previous
      </button>
      <button
        disabled={page() * pageSize >= (users.data()?.total ?? 0)}
        onClick={() => page.update((n) => n + 1)}
      >
        Next
      </button>
    </>
  )
}
```

### Reusable query options — `queryOptions()`

Declare a query once and reuse it in hooks and in the imperative client API. `queryOptions` returns its argument unchanged; the returned `queryKey` carries the data type, so the cache reads are typed without a generic:

```ts
import { queryOptions, useQuery, useQueryClient } from '@pyreon/query'

const userQuery = (id: number) =>
  queryOptions({ queryKey: ['user', id], queryFn: () => fetchUser(id) })

const user = useQuery(() => userQuery(userId())) // factory called inside the accessor: stays reactive
const client = useQueryClient()
client.getQueryData(userQuery(1).queryKey)       // User | undefined
client.setQueryData(userQuery(1).queryKey, (u) => u && { ...u, name: 'New' })
```

`infiniteQueryOptions` does the same for paginated queries (the key is tagged with `InfiniteData<TPage, TPageParam>`), and `mutationOptions` declares a `useMutation` options object once, `invalidates` included.

## Parallel Queries

### useQueries

Loads several things at the same time. The result is one signal with an array, in the order of your queries. Each entry is a plain object, so read `user.data` without parentheses:

```ts
import { useQueries } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { getJson } from './api'

type User = { id: number; name: string }

const userIds = signal([1, 2, 3])

const users = useQueries(() =>
  userIds().map((id) => ({
    queryKey: ['user', id],
    queryFn: (): Promise<User> => getJson(`/api/users/${id}`),
  })),
)

users()[0]?.data // the first user, once it has arrived
```

#### Dynamic Parallel Queries

The number of queries may change. A new id loads one more user, and the others stay as they are:

```tsx
import { useQueries } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { getJson } from './api'

type User = { id: number; name: string }

export function Team() {
  const memberIds = signal([1, 2])
  const members = useQueries(() =>
    memberIds().map((id) => ({
      queryKey: ['user', id],
      queryFn: (): Promise<User> => getJson(`/api/users/${id}`),
    })),
  )

  return (
    <>
      <ul>
        {members().map((member) => (
          <li>{member.isError ? 'This user could not be loaded.' : (member.data?.name ?? 'Loading…')}</li>
        ))}
      </ul>
      <button onClick={() => memberIds.update((ids) => [...ids, ids.length + 1])}>Add a member</button>
    </>
  )
}
```

#### Aggregating Parallel Results

Show the page when everything has arrived. The result of `useQueries` is also one source for [`<Async>`](#loading-error-and-empty-states):

```tsx
import { Async } from '@pyreon/core'
import { useQueries } from '@pyreon/query'
import { getJson } from './api'

export function Numbers() {
  const numbers = useQueries(() =>
    ['orders', 'customers'].map((name) => ({
      queryKey: ['count', name],
      queryFn: (): Promise<{ count: number }> => getJson(`/api/${name}/count`),
    })),
  )

  return (
    <Async of={numbers} pending={<p>Loading…</p>} error={() => <p>The numbers could not be loaded.</p>}>
      {(all) => (
        <p>
          {all()[0]?.count} orders from {all()[1]?.count} customers
        </p>
      )}
    </Async>
  )
}
```

| Field | Value |
| --- | --- |
| `data()` | The data of all queries in their order, or `undefined` until every query has data |
| `pending()` | A query has no data yet and did not fail |
| `error()` | While data is missing: what a query without data failed with. After that: what the last reload of any of them failed with. `undefined` when nothing failed |

The data has one entry per query, also for a query that answered an empty list. So `empty` of `<Async>` shows only when there is no query at all.

For queries with names instead of positions, see `defineQueries` in the [reference](/docs/reference/query).

## Loading, Error and Empty States

[`<Async>`](/docs/core#async) from `@pyreon/core` shows a query: a waiting text, an error, an empty list or the content. Its content gets the data as a function that never returns `undefined`:

```tsx
import { Async } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { getJson } from './api'

type User = { id: number; name: string }

export function UserCard() {
  const user = useQuery(() => ({
    queryKey: ['user', 1],
    queryFn: (): Promise<User> => getJson('/api/users/1'),
  }))

  return (
    <Async
      of={user}
      pending={<p>Loading…</p>}
      error={() => (
        <p role="alert">
          The user could not be loaded.{' '}
          <button type="button" onClick={() => user.refetch()}>
            Try again
          </button>
        </p>
      )}
    >
      {(data) => <h2>{data().name}</h2>}
    </Async>
  )
}
```

- **The content stays while the data is loaded again.** It is built once and updates in place, so focus and typed text are kept. It also stays when a reload fails; read `user.error()` in the content to say so.
- **Always pass `error`.** Without it a failed request shows nothing.
- **Call `data()` inside the JSX.** [A read outside it builds the content anew](/docs/core#read-the-data-inside-the-jsx).

### Several Queries

Pass a list. The content waits for all of them and gets one function for each:

```tsx
import { Async, For } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { getJson } from './api'

type User = { id: number; name: string }
type Post = { id: number; title: string }

export function Profile() {
  const user = useQuery(() => ({
    queryKey: ['user', 1],
    queryFn: (): Promise<User> => getJson('/api/users/1'),
  }))
  const posts = useQuery(() => ({
    queryKey: ['posts', { user: 1 }],
    queryFn: (): Promise<Post[]> => getJson('/api/users/1/posts'),
  }))

  return (
    <Async
      of={[user, posts]}
      pending={<p>Loading…</p>}
      error={() => <p role="alert">The profile could not be loaded.</p>}
    >
      {(me, list) => (
        <>
          <h2>{me().name}</h2>
          <ul>
            <For each={list} by={(post) => post.id}>
              {(post) => <li>{post.title}</li>}
            </For>
          </ul>
        </>
      )}
    </Async>
  )
}
```

### Parts That Load on Their Own

An `<Async>` holds back only its own content. Give each part of a page its own, as `UserCard` and `Profile` above have, and put them next to each other:

```tsx
export function Page() {
  return (
    <>
      <UserCard />
      <Profile />
    </>
  )
}
```

The part whose data arrives first shows first, and an error in one part leaves the other one on the page.

## Dependent / Serial Queries

When a query needs the answer of another one, let it wait with `enabled`:

```tsx
import { Async } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { getJson } from './api'

type User = { id: number; name: string; teamId: number }
type Team = { id: number; name: string }

export function UserWithTeam(props: { userId: number }) {
  const user = useQuery(() => ({
    queryKey: ['user', props.userId],
    queryFn: (): Promise<User> => getJson(`/api/users/${props.userId}`),
  }))

  const team = useQuery(() => ({
    queryKey: ['team', user.data()?.teamId],
    queryFn: (): Promise<Team> => getJson(`/api/teams/${user.data()?.teamId}`),
    enabled: user.data() !== undefined, // starts when the user is there
  }))

  return (
    <Async of={user} pending={<p>Loading…</p>} error={() => <p>The user could not be loaded.</p>}>
      {(data) => (
        <>
          <h2>{data().name}</h2>
          <Async of={team} pending={<p>Loading the team…</p>} error={() => <p>The team could not be loaded.</p>}>
            {(theTeam) => <p>Team: {theTeam().name}</p>}
          </Async>
        </>
      )}
    </Async>
  )
}
```

The second request starts only after the first answer, so the page takes as long as both together. If your API can send the team with the user, one query is faster.

## Authenticated Requests

Send a token from the `queryFn`, and put the signed-in user in the `queryKey`:

```tsx
// @check
import { useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'

type Me = { name: string; email: string }

// Wherever your session lives — a store, a context, `useOidc`'s accessToken() / subject().
const session = signal<{ userId: string; token: string } | null>(null)

export function useMe() {
  return useQuery<Me>(() => ({
    queryKey: ['me', session()?.userId ?? 'anonymous'],
    queryFn: () =>
      fetch('https://api.example.com/me', {
        headers: { authorization: `Bearer ${session()?.token ?? ''}` },
      }).then((r) => r.json()),
    enabled: session() !== null,
  }))
}
```

Two details make this correct:

- **The header is built inside `queryFn`,** which runs on every fetch, so each request carries the token that is current at that moment, including after a refresh.
- **The user is in the key.** Signing in, or switching accounts, changes the key, so the query refetches with the new token. It never serves the previous user's cached `/me`.

The same source works unchanged on iOS and Android. The compiler lowers the header value to native code that is evaluated each time the request is built, and the key change re-runs it there exactly as on the web.

A header value has to be a `string`. One that may be `null` (`authorization: session()?.token`) is refused on native with a warning naming the fix — the web would send the literal text `null` — so give it a fallback as above. Avoid putting a token in `useFetch`'s `init.headers`: `useFetch` builds its request once, at setup, so the header would keep the token from that moment (on every target).

## Query Invalidation and Refetching

Use the `QueryClient` to invalidate queries, triggering background refetches:

```ts
const client = useQueryClient()

// Invalidate a specific query
client.invalidateQueries({ queryKey: ['todos'] })

// Invalidate all queries that start with 'user'
client.invalidateQueries({ queryKey: ['user'] })

// Invalidate everything
client.invalidateQueries()

// Invalidate with a predicate
client.invalidateQueries({
  predicate: (query) => query.queryKey[0] === 'todos' && query.state.status === 'error',
})

// Refetch (force immediate refetch, not just mark stale)
client.refetchQueries({ queryKey: ['todos'] })

// Remove queries from cache entirely
client.removeQueries({ queryKey: ['old-data'] })

// Manually set query data (e.g., after a mutation)
client.setQueryData(['todo', 1], {
  id: 1,
  title: 'Updated title',
  completed: true,
})

// Prefetch (fetch into cache without subscribing)
client.prefetchQuery({
  queryKey: ['user', 5],
  queryFn: () => fetchUser(5),
})
```

In a Zero app, a server action can name the keys itself with `ctx.invalidate(['todos'])`, so its callers need no `onSuccess`. See [Refreshing queries after an action](/docs/zero#refreshing-queries-after-an-action).

### Prefetching on Hover

Load the data when the visitor points at a link, and the next page has it when it opens:

```tsx
import { useQueryClient } from '@pyreon/query'
import { getJson } from './api'

type User = { id: number; name: string }

export function UserLink(props: { user: User }) {
  const client = useQueryClient()

  const prefetch = () =>
    client.prefetchQuery({
      queryKey: ['user', props.user.id],
      queryFn: (): Promise<User> => getJson(`/api/users/${props.user.id}`),
      staleTime: 60_000, // no new request while the data is younger than a minute
    })

  return (
    <a href={`/users/${props.user.id}`} onMouseEnter={prefetch} onFocus={prefetch}>
      {props.user.name}
    </a>
  )
}
```

In an app with the router, use its link instead of `<a>`, so that the page is not loaded anew and the cache stays. A route `loader` that fills the cache is loaded ahead by the link itself, see [Prefetch Strategies](/docs/router#prefetch-strategies).

## Global Loading Indicators

### useIsFetching

Returns a signal tracking how many queries are currently in-flight. Useful for global loading indicators.

```ts
import { useIsFetching } from '@pyreon/query'

const fetching = useIsFetching()
// In template: () => fetching() > 0 ? 'Loading...' : ''
```

With filters:

```ts
// Only track queries that match the filter
const fetchingTodos = useIsFetching({ queryKey: ['todos'] })
```

### useIsMutating

Returns a signal tracking how many mutations are currently in-flight.

```ts
import { useIsMutating } from '@pyreon/query'

const mutating = useIsMutating()
// In template: () => mutating() > 0 ? 'Saving...' : ''
```

### Global Loading Bar

One sign for the whole app that something is on its way:

```tsx
import { Show } from '@pyreon/core'
import { useIsFetching, useIsMutating } from '@pyreon/query'

export function LoadingBar() {
  const fetching = useIsFetching()
  const saving = useIsMutating()

  return (
    <Show when={fetching() + saving() > 0}>
      <progress aria-label="Loading" />
    </Show>
  )
}
```

## Error Reset Boundary

### QueryErrorResetBoundary

Gives the components below it one `reset()` that loads every failed query again. A page that shows several queries then needs one "Try again" button:

```tsx
import { Async } from '@pyreon/core'
import { QueryErrorResetBoundary, useQueryErrorResetBoundary } from '@pyreon/query'

const LoadFailed = () => {
  const { reset } = useQueryErrorResetBoundary()

  return <button onClick={reset}>Not loaded. Try again</button>
}

const Profile = () => (
  <QueryErrorResetBoundary>
    <Async of={[user, posts]} pending={<Spinner />} error={() => <LoadFailed />}>
      {(me, list) => <ProfilePage user={me()} posts={list()} />}
    </Async>
  </QueryErrorResetBoundary>
)
```

### useQueryErrorResetBoundary

Returns an object with `reset()`. It also works without a `QueryErrorResetBoundary` around it.

```ts
const { reset } = useQueryErrorResetBoundary()
// reset() refetches all queries where state.status === "error"
```

## Error Handling and Retry Strategies

### Per-Query Retry

```ts
const query = useQuery(() => ({
  queryKey: ['critical-data'],
  queryFn: fetchCriticalData,
  retry: 5, // Retry 5 times
  retryDelay: (
    attempt, // Exponential backoff with jitter
  ) => Math.min(1000 * 2 ** attempt, 30000) + Math.random() * 1000,
}))
```

### Conditional Retry

A request that the server refused is refused again, so retry only when it can help. With [`@pyreon/http`](/docs/http), an error status arrives as an `HttpError`:

```ts
import { HttpError } from '@pyreon/http'

const query = useQuery(() => ({
  queryKey: ['api-data'],
  queryFn: fetchData,
  retry: (failureCount, error) => {
    // 401, 403, 404 and the other 4xx answers do not change by trying again.
    if (error instanceof HttpError && error.status < 500) return false

    return failureCount < 3
  },
}))
```

### Error Handling Patterns

Tell the visitor what they can do. A page that does not exist needs another message than a server that does not answer:

```tsx
import { Async } from '@pyreon/core'
import { createHttp, HttpError } from '@pyreon/http'
import { useQuery } from '@pyreon/query'

type Order = { id: string; total: string }

const api = createHttp({ baseUrl: '/api' })

export function OrderView(props: { id: string }) {
  const order = useQuery(() => ({
    queryKey: ['order', props.id],
    queryFn: () => api.get(`/orders/${props.id}`).json<Order>(),
  }))

  return (
    <Async
      of={order}
      pending={<p>Loading…</p>}
      error={(error) =>
        error instanceof HttpError && error.status === 404 ? (
          <p>There is no order with this number.</p>
        ) : (
          <>
            <p>The order could not be loaded.</p>
            <button onClick={() => order.refetch()}>Try again</button>
          </>
        )
      }
    >
      {(data) => <p>Total: {data().total}</p>}
    </Async>
  )
}
```

### Errors for a Boundary

One `<ErrorBoundary>` can answer for a whole part of the page. With `throwOnError: true` it gets the error of a query, and its `reset` builds the part again, which loads the failed queries again:

```tsx
import { ErrorBoundary } from '@pyreon/core'
import { useQuery } from '@pyreon/query'

type Order = { id: string; total: string }

async function fetchOrders(): Promise<Order[]> {
  const response = await fetch('/api/orders')
  if (!response.ok) throw new Error(`The server answered ${response.status}`)

  return response.json()
}

function Orders() {
  const orders = useQuery(() => ({
    queryKey: ['orders'],
    queryFn: fetchOrders,
    throwOnError: true,
  }))

  return <p>{orders.data()?.length ?? '…'} orders</p>
}

export const Account = () => (
  <ErrorBoundary
    fallback={(_error, reset) => <button onClick={reset}>Not loaded. Try again</button>}
  >
    <Orders />
  </ErrorBoundary>
)
```

Since 0.62. In 0.61 `throwOnError` does nothing, so read `isError()` and `error()` in the component, and load again with `refetch()`.

The boundary gets the error after the last retry. A reload in the background that fails counts too, and the fallback then takes the place of data that was already on the page. A function decides for each error. This one keeps the old data:

```ts
const orders = useQuery(() => ({
  queryKey: ['orders'],
  queryFn: fetchOrders,
  throwOnError: (_error, query) => query.state.data === undefined,
}))
```

- `useInfiniteQuery`, each query of `useQueries` and `useMutation` have the same option. `defaultOptions` of the client sets it for the whole app.
- `mutateAsync()` still fails as well, so a `try` around it works as before.
- Without a boundary around the component, the error goes to `setErrorHandler`, and the component keeps its page.

## On the Server

### One client per request on the server

An app that runs only in the browser serves one user. **An app the server renders (SSR, streaming, ISR, SSG, `zero dev`) serves every visitor from one process,** and a module is evaluated once for all of them. Query work runs on the server: `useQuery` subscribes in setup and TanStack fetches on subscribe, a route loader calls `ensureQueryData`, and `dehydrate(client)` serialises the whole cache.

A single cache for all of them would mix their data:

- **SSR and streaming**: request B rendered what request A's query fetched, whoever sent it. A `['me']` query showed one user's data to the next.
- **Dehydrated state**: `dehydrate(moduleClient)` serialises every query in the cache, so the state shipped to one visitor carried other visitors' queries whatever their keys were, and the browser hydrated them.
- **Route loaders**: `moduleClient.ensureQueryData(['me'])` returned the data an earlier request cached.
- **ISR**: a signed-in request is never cached, but its query still filled the shared client. The next anonymous request for a public page rendered that data, and ISR cached the page and served it to every visitor until it revalidated.
- **SSG**: `prerender` renders 10 pages at a time, so a page could carry data fetched for an earlier page.
- **Memory**: the cache grew for the life of the process (server queries default to `gcTime: Infinity`).

#### A `QueryClient` is request-scoped on the server

`QueryClient` from `@pyreon/query` extends TanStack's. Outside a server request (in a browser, a script, a test) every call runs on the instance itself. **While a server request is active, every method runs on that request's own client**, created on first use and cleared when the request ends, whether it rendered, threw or was aborted. A request is its render, its route loaders and everything they await, and, under `createHandler` / Zero, the handler scope its middleware, API route and server action run in; it is identified by the request itself, not `typeof document`, so a server that registers DOM globals is covered.

The request's client is built from yours without running your constructors again, and it **starts empty**:

- the same `defaultOptions`, and `setQueryDefaults` / `setMutationDefaults` read through to yours (registrations made during the request win);
- your `QueryClient` subclass: its overrides (`defaultQueryOptions`, `fetchQuery`, …) run on **your instance** (so `#private` fields and fields you set at any time work), and inside them `super.fetchQuery(...)` / `this.getQueryCache()` reach the request's client; the subclass constructor never runs again;
- your `QueryCache` / `MutationCache`: the same `config` callbacks, and every event forwarded to your cache (`cache.subscribe(...)` for monitoring keeps working, and a `notify` override sees each event; the entries stay in the request). Extend `QueryCache` / `MutationCache` from `@pyreon/query` to have your other overrides run per request too, the same way as a client subclass;
- **nothing else**: data written to your client outside a request (startup code, a background job, a custom server that opens no request scope) is never rendered by a request, and on a server `dehydrate` outside a request returns an empty state (see [a custom server](#a-custom-server)). The page render is a scope of its own as well: what the request's middleware, API route or server action wrote to the client is not in it; pass data to the page through `ctx.locals`. For public data every request may read, see [public data for every request](#public-data-for-every-request). Writes inside the request stay in the request and never reach your client.

The client's default caches are Pyreon's `QueryCache` / `MutationCache`, request-scoped the same way. `client.getQueryCache()` returns that same object inside and outside a request (as in TanStack), so `const cache = client.getQueryCache()` kept at module scope, or obtained during a request and kept, reads and writes the current request's cache inside a request. A cache from `@tanstack/query-core` that you pass in is left untouched: each request gets its own cache built from it (the same `config`, events forwarded to its listeners), but the object itself is not request-scoped, so a reference to it kept at module scope and used directly reads one cache shared by every request, and inside a request `getQueryCache()` returns that request's own copy (dev mode warns once on a server when you pass one). Import `QueryCache` / `MutationCache` from `@pyreon/query` instead.

Clients can share a cache. Two request-scoped clients on one Pyreon cache share each request's cache, and two `shareAcrossRequests` clients share the one cache. A Pyreon cache is either request-scoped or shared, so giving the same Pyreon cache to a request-scoped client and a `shareAcrossRequests` client throws a `[Pyreon]` error: give the shared client its own caches.

Every path goes through those methods, so all of them see the same per-request cache: hooks, `useQueryClient()`, `useContext(QueryClientContext)`, `HydrationBoundary`, `QueryDevtools`, a route loader calling the client directly, and `dehydrate(client)` / `hydrate(client, state)` (also when imported from `@tanstack/query-core`). Callbacks you pass in during a request (a `removeQueries` / `findAll` predicate, a `setQueriesData` updater, `shouldDehydrateQuery`) see only that request's queries. The instance's own cache is never written during a request. Declare the client once:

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

`defineQueryClient` is a convenience: it creates the client on the first call and returns the same one afterwards, so it is the lazy form of a module-level `export const queryClient = new QueryClient()`, and both are request-scoped the same way. Do not create the client in the layout body: in the browser a layout re-runs when its loader key changes (`/user/1 → /user/2`), when its `errorComponent` replaces it, and on every render under a compat runtime, and the cache would be dropped each time.

#### Route loaders

A loader runs inside the request, so it warms the cache that request's render reads, and the page renders without a loading state:

```ts
import { getQueryClient } from '../lib/query-client'

export const loader = async () => {
  await getQueryClient().query({ queryKey: ['posts'], queryFn: fetchPosts, staleTime: 'static' })
}
```

`staleTime: 'static'` fetches the query if the cache does not have it, and else takes what is there. (TanStack's older `ensureQueryData(options)` keeps working; TanStack 5 marks it deprecated. The two differ when the options have a `select`: `client.query` runs it and returns its result, and rejects if it throws, while `ensureQueryData` ignores it. The cache, and so the page, holds what the `queryFn` returned in both cases.)

Await the query and return nothing:

- The page carries the data to the browser by itself (see [Server-rendered data](#server-rendered-data)). A loader that returns the query's data puts it into the page twice, and dev mode warns.
- When the fetch fails, `client.query` throws. A server render then answers a plain `500`, which ISR does not store; a navigation in the browser shows the route's `errorComponent`. `prefetchQuery` hides the failure: the page renders its loading state with status 200, and ISR stores that for everyone.

#### Public data for every request

A request never starts from data written outside it, so a prefetch at server startup does not reach a page. For data that is the **same for every visitor** (site configuration, navigation, feature flags), there are two supported ways:

**1. A memoised `queryFn`.** Keep the public value in a module-level cache and let each request's query resolve from it: the request still has its own query and cache entry, but no network call is made.

```ts
// src/lib/site-config.ts: the value is the same for every visitor
let siteConfig: Promise<SiteConfig> | undefined

export const siteConfigQuery = {
  queryKey: ['site-config'],
  queryFn: () => (siteConfig ??= loadSiteConfig()), // one fetch per process
  staleTime: Infinity,
}

// any request: a loader or useQuery(() => siteConfigQuery) reads it from memory
export const loader = async () => {
  await getQueryClient().query({ ...siteConfigQuery, staleTime: 'static' })
}
```

Every request reads the same object, so treat it as read-only (or return a copy from the `queryFn`). Reset the memo to refresh it (`siteConfig = undefined`, from a timer or a webhook), and handle a rejected fetch (clear the memo in a `.catch`) so a failure is retried.

**2. A second client for public data only**, created with [`shareAcrossRequests: true`](#shareacrossrequests-sharing-a-whole-client-on-purpose). Every request, and code outside a request, reads and writes its one cache, so a startup prefetch reaches every page. Keep every per-visitor query on your request-scoped client.

```ts
export const getPublicClient = defineQueryClient(() => new QueryClient({ shareAcrossRequests: true }))

// server startup
await getPublicClient().query({ queryKey: ['site-config'], queryFn: loadSiteConfig, staleTime: 'static' })
```

**Never put per-visitor data in either.** Both are shown to every visitor.

#### A custom server

`createHandler` and `renderPage` from `@pyreon/server` send the page's query data themselves ([Server-rendered data](#server-rendered-data)). If you build the document yourself around a bare `renderToString`, run the render **and** `dehydrate` (and any per-visitor prefetch) inside one `runWithRequestContext` from `@pyreon/runtime-server`, so they all use that request's own client:

```ts
import { defineQueryClient, dehydrate, QueryClient, QueryClientProvider } from '@pyreon/query'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'

const getQueryClient = defineQueryClient(
  () => new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } }),
)
const client = getQueryClient() // one module-level client: request-scoped on the server

async function handle(req: Request) {
  const { html, state } = await runWithRequestContext(async () => {
    await client.query({ ...siteConfigQuery, staleTime: 'static' }) // public: resolved from the memo, no fetch
    await client.query({ queryKey: ['me'], queryFn: () => fetchMe(req), staleTime: 'static' }) // this visitor's data
    const html = await renderToString(<QueryClientProvider client={client}><App /></QueryClientProvider>)
    return { html, state: dehydrate(client) } // the request's queries: the state matches the HTML
  })
  return page(html, state)
}
```

`renderToString` inside `runWithRequestContext` joins that request instead of opening its own, so the render, the prefetch and `dehydrate` see one cache.

Two shapes that do not work, and what they do instead:

- **`dehydrate(client)` after `renderToString` returned**, outside the request: there the client is shared by every caller (a background job or a custom server's route on the same server may have fetched `['me']` for another visitor into it), so on a server Pyreon's `dehydrate` returns **an empty state** for a request-scoped client, and dev mode warns. TanStack's own `dehydrate`, which `@pyreon/query` re-exported before 0.56, serialises the whole cache. `dehydrate` imported from `@tanstack/query-core` is not request-aware: import it from `@pyreon/query`.
- **TanStack's bare recipe** (`prefetchQuery` outside any request, then `renderToString`) renders the loading state: the prefetch happened outside the request, and a request never renders what was written there. Dev mode warns when a request misses data the client holds that way, and names the fixes: the recipe above, a memoised `queryFn`, or a `shareAcrossRequests` client for public data.

#### Where there is no request, and what is not covered

Outside a request the client is the instance itself: one cache for every caller there. A request never renders it, and Pyreon's `dehydrate` there returns an empty state, but those callers share it among themselves, and whatever one of them reads and sends (a JSON response, a page string built after the request ended) carries what another wrote:

- **Middleware, API routes and server actions** under `createHandler` (`@pyreon/server`) or Zero are not in this list: each request's run in that request's own handler scope, so they share one per-request client with each other and with no other request (the page render still gets its own, see above).
- **Startup code, jobs, schedulers and a custom server that opens no request scope** share the instance. A query one of them writes for one visitor is returned to the next caller that reads the same key there. Create a client per call there (`new QueryClient()`), or wrap the code in `runWithRequestContext` from `@pyreon/runtime-server`. Dev mode warns the first time each method is used this way on a client (configuration such as `setQueryDefaults`, and removals, never warn).
- **A lost async context.** Isolation follows the request through `AsyncLocalStorage`. A callback that loses it (a native emitter that does not propagate the store) sees no request, and a call there reads and writes the instance. A callback registered by one request and called synchronously by **another** request's code (a listener on a module-level `EventEmitter`) runs in that other request's context and writes into **that** visitor's client.
- **Observers and queries are request objects.** A `QueryObserver` (or `InfiniteQueryObserver`, `QueriesObserver`, a `Query`) created at module scope belongs to the code outside any request that created it: read inside a request, it returns that code's data, and one rebound inside a request (`observer.setOptions(...)`) then carries that request's data into the next. Create them inside the request; the hooks always do, on the request's own client. Dev mode warns when a query created outside a request is used inside one (subscribing, refetching); a plain `observer.getCurrentResult()` runs no Pyreon code and cannot be detected. A `getQueryCache()` reference to a Pyreon cache is safe, at module scope or kept from a request: the cache itself is request-scoped.
- **Objects obtained inside a request and kept past it.** `getQueryCache()` / `getMutationCache()` return your client's own Pyreon caches (the same object inside and outside a request, as in TanStack), which route every call to the current request, and the `client` TanStack passes to a `queryFn` / `mutationFn` is your own instance; those are safe to keep. Other objects a request hands out are that request's own: a `Query` (`cache.find(...)`), a `Mutation`, a `QueryObserver` you build there, the per-request cache built from a plain `@tanstack/query-core` cache (what `getQueryCache()` returns for one inside a request), and what `useQueryClient()` returns when your client is TanStack's own. Kept past the request (in a module variable, a `??=` cache, or the top level of a module your own code first imports during a request, which runs in that request's async context; route modules, islands and actions the framework loads run outside it), later requests read and write what that request wrote. Keep only your client and its Pyreon caches.
- **Two copies of `@pyreon/reactivity` in one server process** turn request isolation off: the request scope `@pyreon/runtime-server` sets is then invisible to `@pyreon/query`, so every call runs on the shared instance. A page then carries no [query data](#server-rendered-data), because the server cannot tell whose it is: the browser fetches every query again, and the server logs one `[Pyreon]` error that names the cause, in production too. The packages pin one version of it, which makes this unlikely; check `npm ls @pyreon/reactivity` (or your bundler's duplicate report) if you see that error.
- **Defaults are shared configuration.** `defaultOptions`, `setQueryDefaults` and `setMutationDefaults` called outside a request apply in every request. Keep data out of them: an `initialData` / `placeholderData` there is shown to every visitor (dev mode warns once per client when a request uses one), and a default `queryFn` that closes over a token runs with that token in every request. Called inside a request, they apply to that request only.
- **`dehydrate` imported from `@tanstack/query-core`** (or `client.getQueryCache().getAll()`) outside a request reads the shared instance. Import `dehydrate` from `@pyreon/query`.
- **A `QueryClient` imported from `@tanstack/query-core`** is not request-scoped. `useQueryClient()` gives hooks a per-request copy of it (dev mode warns), but loaders and `dehydrate(client)` read and write its one shared cache. Import `QueryClient` from `@pyreon/query`.
- **A cache from `@tanstack/query-core` passed to the client** (or a subclass of it): each request gets its own cache built from it, but a reference to the object kept at module scope and used directly reads and writes one cache shared by every request, and a subclass's overrides other than `notify` do not run per request. Dev mode warns once on a server. Import (or extend) `QueryCache` / `MutationCache` from `@pyreon/query`.
- **Subclass state you share yourself**: an override runs on your one instance, so a mutable object in a field (a `Map` you write to) is shared by every request, as it would be anywhere.

#### How the protection reaches the server, and stays out of browsers

The request scoping is server-only code. `@pyreon/query` ships it in its **default entry**, which installs it on `QueryClient`, `QueryCache` and `MutationCache` when the module loads, so a custom server needs no extra import. Browser bundles resolve the package's `browser` export condition and get the same classes, hooks and types without it (about 1.1 KB gzipped less), because no request is ever active in a browser. The package lists its server conditions before `browser`, starting with `pyreon-server`, a condition Pyreon's own tooling sets for code that renders on a server:

| Where `@pyreon/query` is resolved | Entry |
| --- | --- |
| Node and Bun (a custom server with `renderToString`), Deno | default (request-scoped) |
| Vite SSR with `@pyreon/vite-plugin`, dev and build, node and `ssr.target: 'webworker'` targets (the plugin sets `pyreon-server`), including Zero's SSR, SSG, ISR and edge builds | default |
| Vitest with `@pyreon/vite-plugin`, every environment, happy-dom and jsdom included (the plugin sets `pyreon-server` whenever Vitest runs Vite, whatever `--mode`, because a DOM suite may also render on the server; a production build never gets it) | default |
| Cloudflare Workers / Wrangler (`workerd`, `worker`), Vercel Edge (`edge-light`), Netlify Edge (`deno`) | default |
| Vite client builds, esbuild or Bun with a browser target | `browser` |
| A bundler or runner Pyreon does not configure that resolves only browser conditions for server code: Vite SSR `webworker` without `@pyreon/vite-plugin`, esbuild `platform: 'browser'` for a Worker, Rollup with `browser: true`, Jest with `jsdom` | `browser`: fails loudly, see below |

Both entries export the same objects, so `instanceof` holds even if one process loads both.

**If the browser build ends up on a server**, it does not run unprotected. As soon as the process has both the browser build and the server renderer (`@pyreon/runtime-server`), in either load order, every `QueryClient` / `QueryCache` / `MutationCache` method, every hook, `useQueryClient`, `dehydrate`, a `defineQueryClient` getter and the constructor throw `[Pyreon] @pyreon/query's browser build is running on a server…`, inside and outside requests. So every request that uses a client fails, visibly, instead of sharing data. If the default entry is loaded later in the same process, it takes over and everything works, request-scoped. Fix it by adding the `pyreon-server` condition where server code (or a test suite that renders on the server) is bundled: esbuild `conditions: ['pyreon-server', …]`, Rollup `exportConditions: ['pyreon-server']`, Jest `testEnvironmentOptions: { customExportConditions: ['pyreon-server', 'browser'] }`, webpack `resolve.conditionNames`. `diagnoseError` (`@pyreon/compiler`) prints the same advice.

What the backstop does not cover (the same objects the default entry does not cover; see the list above): a plain `@tanstack/query-core` cache, `Query`, `Mutation` or observer that your code holds directly and uses without going through a Pyreon client, and a `QueryClient` constructed from `@tanstack/query-core`. The browser build runs TanStack's code on those, shared by every request, without an error.

#### `shareAcrossRequests`: sharing a whole client on purpose

```ts
export const getCatalogClient = defineQueryClient(() => new QueryClient({ shareAcrossRequests: true }))
```

Every request, and every caller outside a request, then reads and writes that client's one cache. Use it only when every query in that client returns the same data for every visitor and its `queryFn` never authenticates as the visitor: whatever anyone puts in it, every later request renders and dehydrates. Give it its own caches (omit `queryCache` / `mutationCache`): a Pyreon cache cannot also be used by a request-scoped client. It has no effect in a browser.

The hooks of a page use such a client until its request ends. Between requests its queries are not in use:

- **Unused queries.** On a server TanStack keeps a query forever unless it has a `gcTime`, and a query keeps the longest one it was given. When the keys vary (`['product', id]`), set it in the client's `defaultOptions`, or everywhere the query is named (the hook and the loader): the query then leaves the client that long after the last page that used it.
- **A fetch still running when the page is sent** goes on, and the next visitor gets its data.
- **Options that are functions** (`select`, `placeholderData`, …) run in the request of the page that gave them, whichever request fetched the data. `structuralSharing` also runs with the fetch, like the `queryFn`. `enabled` and `staleTime` can also be asked while another page's code scans the client (`invalidateQueries`, `isFetching({ type: 'active' })`), so they must not read the request.
- **Refreshing.** Tell the client in each server process what changed, in a webhook for example, and let it fetch at once: `await client.invalidateQueries({ queryKey, refetchType: 'all' })`. Pages rendered after that show the new data when the fetch succeeds. Without `refetchType: 'all'` the query is only marked, because no page is using it. A page does not wait for a hook, so the next one would still show the old data while it fetches.

A page can also wait for the new data. Use both: `refetchType: 'all'` where the data changes, and a loader with a time as `staleTime`. The loader then waits for the new data. A change that arrives during a query's first fetch shows after the `staleTime`.

```ts
export const loader = async () => {
  await getCatalogClient().query({ ...productsQuery, staleTime: 60_000 })
}
```

The loader waits for an invalidated query (and for one older than the `staleTime`), and pages rendered at the same time share one fetch. Do not use `staleTime: 'static'` here: TanStack takes what is in the cache then, even if it was invalidated. When the fetch fails, the loader throws and the page is a `500`. With `.catch(() => {})` after the `query(…)` call the page shows the old data, and the hook's `error()` says what went wrong.

## Server-rendered data

A page rendered by Zero, or by `createHandler` / `renderPage` from `@pyreon/server`, carries the query data its components rendered. In the browser the app's `QueryClient` starts with it, so the first render shows what the server showed, and data that is still fresh is not fetched again. There is nothing to wire up:

```tsx
// src/routes/users.tsx (server and browser)
import { queryOptions, useQuery } from '@pyreon/query'
import { getQueryClient } from '../lib/query-client'

const usersQuery = queryOptions({ queryKey: ['users'], queryFn: fetchUsers, staleTime: 30_000 })

export const loader = async () => {
  await getQueryClient().query({ ...usersQuery, staleTime: 'static' })
}

export default function Users() {
  const users = useQuery(() => usersQuery)
  return <ul>{() => users.data()?.map((u) => <li>{u.name}</li>)}</ul>
}
```

An app that only calls `mount()` and has no `@pyreon/server` among its dependencies is built without the code that takes this data, so start such a page with `hydrateRoot`, or name `@pyreon/server` in the app's `package.json`.

`staleTime` counts from when the **server** fetched the data. Data that is still fresh is not fetched again; stale data is shown and then refetched, as always. The default `staleTime` is `0`, so set one to save the second request.

On a client navigation to the page the loader runs again. A query fetched by a server loader during a client navigation is not carried yet: the browser fetches it.

### What is sent

A query goes into the page only when **all** of this holds:

- The visitor got the page: status 200, no guard refused it, and no error or `Suspense` fallback is on it. A 404, a redirect or a page with a failed part carries no query data.
- A component **read** the query's data while the page rendered, after it had settled. Calling `users.data()` counts, and so does `<Async of={users}>`, which reads it for you; destructuring `const { data } = useQuery(…)` alone does not. Queries shown together, with `useQueries(…).data()` or `<Async of={[users, posts]}>`, are read once none of them is pending or failed: a page that shows their `pending` sends none of them.
- That component, and the one that called the hook, also run **in the browser**. Nothing inside a `hydrate: 'never'` island does, and neither does the route or a layout of a page that loads only islands (`meta: { hydrate: 'islands' }`). Such a page sends only the queries whose hook a hydrating island calls. To give an island one field of the route's query, pass it as a prop: the browser gets that field and not the rest.

  This counts an island that takes its query key or options from the route through context, too. On a page that loads only islands the data is then sent for nothing: the route does not run in the browser, so it gives the island no context there. Pass the key as a prop.
- That read belongs to **the page**. A `renderToString` or `renderToStream` of your own in the same request (an e-mail in a loader, a preview in a component) is not the page, so a query only it reads stays on the server.
- The query succeeded and was not invalidated or replaced since.
- Its client is request-scoped. A `shareAcrossRequests` client and a plain `@tanstack/query-core` client never send.
- Its key and its data survive JSON unchanged. A `Date`, `Map`, class instance, `NaN` or `BigInt` does not: dev mode names the field, and the browser fetches the query as before. In a key, use the date's ISO string. For data, return plain JSON and convert in `select`, or set `defaultOptions.dehydrate.serializeData` and `defaultOptions.hydrate.deserializeData` on the client.

Only the data, its fetch time and the query's key are sent, never an error or `meta`. The script carries the request's CSP nonce, and a value cannot break out of it.

**The key is sent too, so put nothing private in one**: no access token, session id or cookie value. Read those inside the `queryFn`.

A page stored by SSG or ISR carries what its stored HTML was rendered from, with the fetch time of that render. A page whose render read the visitor's request (`currentRequest()`, `useCookie()`, request locals) is never stored by ISR, so one visitor's query data is not either.

### Choosing with `transfer`

```ts
// Also when only the loader fetched it: the page needs it soon, but does not show it yet.
queryOptions({ queryKey: ['next-page'], queryFn: fetchNextPage, transfer: true })

// Never, whatever another use of the same query says.
queryOptions({ queryKey: ['user-record'], queryFn: fetchUserRecord, transfer: false })
```

:::warning
**The browser gets everything the `queryFn` returned**, not what the page shows and not what `select` keeps. Return only the fields the page needs.

A component that reads the data and then renders "no access" still sends it. That gives nothing away while the `queryFn` has the rights of the visitor: the browser would get the same answer by fetching it. **It does when the `queryFn` can read more on the server than the visitor may**, such as a direct database call or a service token. Check access inside the `queryFn` (or in the guard or loader before it), or set `transfer: false`.
:::

### More than one client

Give each client but one a `transferKey`, the same on the server and in the browser, so each gets its own data. `transferKey: false` sends and receives nothing.

```ts
export const getAdminClient = defineQueryClient(() => new QueryClient({ transferKey: 'admin' }))
```

Two clients with data under the same key send neither, and dev mode says so.

### Dehydrating by hand

Only a document you build yourself around a bare `renderToString` needs this. If an app used the recipe below with Zero or `createHandler` before 0.60, delete it: the page now carries the data already.

Dehydrate inside the request, as in [A custom server](#a-custom-server): after it ends its cache is cleared. Never interpolate a bare `JSON.stringify` into a `<script>`: cached data is user data, so a string containing `</script>` or `<!--<script>` breaks out of the element (XSS), and a `"__proto__"` key becomes the prototype when the literal is evaluated. `stringifyLoaderDataForScript` from `@pyreon/router` neutralises both.

```ts
import { stringifyLoaderDataForScript } from '@pyreon/router'

const script = `<script>window.__PYREON_QUERY_STATE__=${stringifyLoaderDataForScript(state)}</script>`
```

```ts
// entry-client.ts (browser only: hydrate the app's one client before it mounts)
import { hydrate } from '@pyreon/query'
import { getQueryClient } from './lib/query-client'

const dehydratedState = (window as { __PYREON_QUERY_STATE__?: unknown }).__PYREON_QUERY_STATE__
if (dehydratedState) hydrate(getQueryClient(), dehydratedState as never)
```

`<HydrationBoundary state={…}>` does the same from inside the tree: it hydrates the nearest provider's client, which on the server is the request's client. The state belongs to the request or the loader that made it: after a sign-out, give the boundary what the server answers then.

### Custom Dehydration Predicates

```ts
const dehydratedState = dehydrate(queryClient, {
  shouldDehydrateQuery: (query) => {
    // Only dehydrate successful queries
    return query.state.status === 'success'
  },
  shouldDehydrateMutation: defaultShouldDehydrateMutation,
})
```

## How It Works

`@tanstack/react-query`'s reactive granularity is the **observer = the whole component**. It is field-aware _across_ components (its tracked-properties optimization skips a re-render when none of a component's accessed fields changed), but within a single component, a change to _any_ accessed field re-renders the entire component — re-running every field derivation in its body plus a VDOM reconcile. Pyreon's granularity is the **signal**: each field (`data`, `error`, `isPending`, `isFetching`, etc.) is an independent signal, and `batch()` coalesces the subscribe callback's writes into one flush. Only the bindings that read the field that _actually_ changed re-run. This means:

- A component that only reads `query.data()` will not re-run when `isFetching` flips. (react-query matches this across components — see the benchmark below.)
- **Within one component** that reads several fields, flipping `data` re-runs only the `data` binding — the `status` / `isFetching` / `error` bindings do not re-execute (react-query re-runs the whole component body).
- A loading spinner that only reads `query.isPending()` will not re-run when data arrives (it will re-run once to switch from pending to not-pending, but not for the data change itself).
- The `result` signal provides the full observer result for cases where you need multiple fields in one read.

### Benchmark — fine-grained vs `@tanstack/react-query`

Both adapters wrap the **same** `@tanstack/query-core` (pinned to one version tree-wide), so the comparison is fair by construction — it measures the _adapter_ layer, not the query engine. Run it with `bun run --filter=@pyreon/query bench:react-query` (`NODE_ENV=production`, real react-dom@19 in happy-dom, deterministic COUNTS + process-isolated timing). On a data-**only** change to a query (via `setQueryData`, so `status` / `isFetching` / `error` stay put):

| Scenario | Pyreon | `@tanstack/react-query` |
| --- | --- | --- |
| **Cross-component** — one component reads only `status`, one only `data` → flip `data` | `status` skips, `data` re-runs (**1**) | `status` skips, `data` re-renders (**1**) — 🤝 tie (tracked-props) |
| **Intra-component** — one component reads all 8 fields → flip `data` | **0** component re-runs · **1** field-derivation | **1** whole-component re-render · **8** field-derivations + VDOM reconcile |
| **Time to reflect the change in the DOM** | synchronous fine-grained patch | macrotask-batched render + reconcile — Pyreon faster; see [Benchmarks](/docs/benchmarks) for current measurements |
| **Mount a 1-query component → first DOM** | 🤝 tie | 🤝 tie |

The honest reads: react-query is **not** naive — its tracked-props make it field-aware _across_ components (the cross-component row is a genuine tie). Pyreon's structural win is _within_ a component (fine-grained signals vs whole-component re-render) and steady-state per-update latency (synchronous fine-grained patch vs macrotask-batched VDOM reconcile). Mounting is comparable. (See [Benchmarks](/docs/benchmarks) for current measurements; this suite runs in happy-dom — a JavaScript DOM, not a browser — so the counts and ratios are the signal, not absolute times.)

### Lazy signal allocation

Each `useQuery` / `useMutation` / `useInfiniteQuery` exposes 8-13 fine-grained `Signal<T>` fields, but real consumers typically read 1-2. The hooks lazy-allocate each signal on first property access via a slot-bag (`slots.data ??= signal(...)`); the subscribe callback only writes to materialized slots. Same `Signal<T>` identity is preserved across repeat property access (load-bearing for Pyreon's identity-keyed effect tracking).

Real-world impact (5-run median on the perf-dashboard stress journeys):

| Journey | `signalCreate` | `signalWrite` | wall-clock |
| --- | --- | --- | --- |
| `queryMount-1000` | 9000 → **0** | 10006 → **6** (-99.9%) | -15% |
| `queryNotify-10k` | n/a | 20070 → **7** (-100%) | -22% |
| `mutationInvalidate-1000` | 908 → **0** | unchanged | heap -25.8% |

The journey numbers are the EXTREME case (the stress component reads ZERO result fields → zero materialization). Real apps reading 1-3 fields land in the 67-89% range.

## TanStack Query Core Re-exports

The following are re-exported from `@tanstack/query-core` for convenience:

| Export                           | Description                               |
| -------------------------------- | ----------------------------------------- |
| `QueryClient`                    | The query client class                    |
| `QueryCache`                     | Low-level query cache                     |
| `MutationCache`                  | Low-level mutation cache                  |
| `dehydrate`                      | Serialize query cache for SSR             |
| `hydrate`                        | Restore query cache from serialized state |
| `defaultShouldDehydrateQuery`    | Default dehydration predicate             |
| `defaultShouldDehydrateMutation` | Default mutation dehydration predicate    |
| `keepPreviousData`               | Placeholder data strategy                 |
| `hashKey`                        | Hash a query key                          |
| `isCancelledError`               | Check if an error is a cancellation       |
| `CancelledError`                 | Cancellation error class                  |
| `skipToken`                      | Type-safe way to disable a query (`queryFn: skipToken`) |
| `focusManager` / `onlineManager` / `notifyManager` | query-core's focus, online and batching managers |
| `matchQuery` / `matchMutation` / `replaceEqualDeep` | Filter-matching and structural-sharing utilities |
| `isServer`                       | query-core's server-environment flag      |
| `QueryObserver` / `InfiniteQueryObserver` / `MutationObserver` / `QueriesObserver` | Observer classes, for driving query-core directly |

Type re-exports include `QueryKey`, `QueryFilters`, `MutationFilters`, `DehydratedState`, `FetchQueryOptions`, `InvalidateQueryFilters`, `InvalidateOptions`, `RefetchQueryFilters`, `RefetchOptions`, and `QueryClientConfig`.

## Pyreon Adapter Exports

| Export                       | Description                                   |
| ---------------------------- | --------------------------------------------- |
| `QueryClientProvider`        | Context provider component                    |
| `provideQueryClient`         | The same from the body of a component         |
| `QueryClientContext`         | The raw context object                        |
| `useQueryClient`             | Access the nearest QueryClient                |
| `useQuery`                   | Subscribe to a query                          |
| `useMutation`                | Run a mutation                                |
| `useInfiniteQuery`           | Subscribe to a paginated query                |
| `useQueries`                 | Subscribe to multiple queries in parallel     |
| `useIsFetching`              | Signal tracking in-flight query count         |
| `useIsMutating`              | Signal tracking in-flight mutation count      |
| `QueryErrorResetBoundary`    | Error reset boundary component                |
| `useQueryErrorResetBoundary` | Access error reset function                   |
| `defineQueries`              | Named parallel queries: `defineQueries({ user: () => ({…}), posts: () => ({…}) })` returns `{ user, posts }` results |
| `queryOptions` / `infiniteQueryOptions` / `mutationOptions` | Declare a query or mutation once, typed; returns its argument unchanged, with the `queryKey` tagged so `client.getQueryData(opts.queryKey)` is typed. Use as `useQuery(() => userQuery(id()))` |
| `useMutationState`           | `Signal` of mutation states matching a filter (`useMutationState(() => ({ filters, select }))`) |
| `usePrefetchQuery` / `usePrefetchInfiniteQuery` | Prefetch at setup if the key is not cached yet (options function, read once) |
| `HydrationBoundary`          | Hydrate a dehydrated `state` into the client before rendering children, and a new `state` when it changes (its paused mutations only from the first `state` that is not empty) |
| `IsRestoringProvider` / `useIsRestoring` | Reactive "the persisted cache is being restored" flag |
| `useSubscription`            | WebSocket → query cache (see below)           |
| `useSSE`                     | Server-Sent Events → query cache              |
| `useStream`                  | Async-iterable stream (SSE / NDJSON) as reactive state (see below) |

### Subpaths

- **`@pyreon/query/devtools`** — `<QueryDevtools client? initialIsOpen? buttonPosition? position? errorTypes? shadowDOMTarget?>`, the TanStack Query devtools panel.
- **`@pyreon/query/persist`** — `<PersistQueryClientProvider client persistOptions onSuccess? onError?>` (a `QueryClientProvider` that restores the cache on mount and keeps it persisted), `createSyncStoragePersister` / `createAsyncStoragePersister`, the persist engine (`persistQueryClient`, `persistQueryClientRestore`, `persistQueryClientSave`, `persistQueryClientSubscribe`, `experimental_createQueryPersister`, `removeOldestQuery`), and `shouldPersistMutation`.

  **Which mutations are persisted.** TanStack persists a mutation only while it is paused, so a tab that closed while a request was in flight lost it. The provider and the four `persistQueryClient*` functions (same signatures as TanStack's) keep everything TanStack persists, and also keep a mutation while its request is in flight when a later page could send it (`shouldPersistMutation(mutation, client)`):

  - a **paused** mutation is persisted, as in TanStack, whatever its function;
  - an **in-flight** mutation is persisted when it is resumable: its `mutationKey` resolves to a function registered with `client.setMutationDefaults(key, { mutationFn })`, which is what a restored copy runs. A keyless one must run the client's default `mutationFn`, so a keyless `useMutation({ mutationFn: login })` never reaches storage while its request is in flight. A keyed mutation left out gets a dev warning saying why;
  - never one opted out with `meta: { persist: false }`. Opt out any mutation whose variables are secrets (a sign-in): TanStack would store it while it is paused offline, and so does this unless you opt out;
  - never one that cannot be stored: variables that do not survive JSON (a `File`, `Blob`, `Date`, `Map`, class instance, BigInt, `NaN` or cycle) or an `onMutate` context or `meta` that cannot be written. It is left out with a dev warning naming the field, and the rest of the cache is still written. A retry's `failureReason` that cannot be written is stored as a plain `{ name, message }`.

  Precedence is TanStack's: an explicit `persistOptions.dehydrateOptions.shouldDehydrateMutation`, then the client's `defaultOptions.dehydrate.shouldDehydrateMutation`, then this default. Resumable mutations are persisted by default (no opt-in) because registering the function with `setMutationDefaults` is already the step that makes a mutation resumable after a reload.

  **Several tabs.** Each persisted mutation holds a [Web Lock](https://developer.mozilla.org/docs/Web/API/Web_Locks_API) while it is pending, and a page that has persisted one holds an owner lock until a `pagehide` finds it owning none. A mutation lock is never released while storage may still hold that mutation as pending. A page that restores a mutation another live tab is still sending leaves it alone and keeps it in storage; once that tab lets go, the page reads the entry's current owner from storage and takes it over (sending it once) only if that owner is gone. A page that never persisted a mutation holds no lock, so an app that persists only queries keeps the back/forward cache. Without Web Locks (an insecure context, React Native) an in-flight mutation is not persisted at all, as in TanStack, and paused ones are persisted as TanStack does.

  **Delivery is at-least-once.** A request the server received but whose response never reached the closing tab is sent again by the next page. Make mutation endpoints idempotent (send a client-generated id in the variables).

  **Writes.** Besides TanStack's throttled saves, the `/persist` storage persisters write at once when a mutation becomes owned (so a tab that crashes mid-request still leaves it stored), when it settles (its lock is released only after that write has settled, the async persister's included, so a settled mutation is not sent again) and when the page is hidden. If that write fails (a full storage), the mutation stays stored as pending and a later page sends it again (a dev warning says so); a write that never settles keeps its locks for the page's lifetime, after which the next page sends the mutation again. Use the `/persist` persisters: a persister without their immediate write (for example TanStack's own `createSyncStoragePersister` imported directly) is protected only by the owner check, and a page that dies inside its throttle window leaves a settled mutation to be sent again. Writes of mutations that start or settle together coalesce into one; mutations awaited one after another cost two writes each. The async persister starts its write at once but cannot finish it if the page is torn down in the same moment. After `pagehide` the page writes nothing more except the removal of a mutation that succeeds (until `pageshow` brings it back from the back/forward cache, which writes once and then releases what settled meanwhile): teardown aborts in-flight requests, and a mutation that fails that way stays stored, and owned, for the next page. A mutation that fails while the page lives has settled and leaves storage; use `retry` for transient failures. A provider that unmounts still removes the mutations it settles from storage.

  See [Offline and installable apps](/docs/patterns/offline-and-installable-apps) for the whole offline flow.

### Multiplatform

The full client wraps TanStack Query, a JavaScript runtime cache, so `QueryClient` configuration and devtools are web only. `<Async>` is web only too: there, use `<Show>` with `data()`, `isPending()` and `error()`. On iOS and Android (PMTC), these hooks lower to native code:

- **`useQuery`** with a key and a fetcher, to `PyreonQuery` with its loading, error and data state.
- **`useMutation`** over a `@pyreon/http` endpoint in the same file, to `PyreonMutation`. Write `useMutation<T>(ep.mutation())` or `mutationFn: (vars) => ep({ json: vars })`. Each `mutate` and `mutateAsync` builds its request from the values of that moment, see [Sending what the user entered](/docs/http#sending-what-the-user-entered).
- **`useInfiniteQuery<Page>`** with a fixed key and a plain GET `fetch` whose URL contains `pageParam`, to `PyreonInfiniteQuery`.
- **`useStream`** over `openEventStream` or `openNdjsonStream`, to `PyreonStream`.

For another shape, the compiler prints a warning that names the hook.

The native query client is `PyreonQueryCache`. `useQueryClient()` (or `new QueryClient()`) binds it, and invalidation lowers with the web's key semantics:

```tsx
const qc = useQueryClient()
const save = useMutation<User>({
  mutationFn: (user: User) => saveUser({ json: user }),
  onSuccess: () => {
    qc.invalidateQueries({ queryKey: ['users'] }) // every ['users', …] query refetches
  },
})
const add = useMutation<User>({ ...saveUser.mutation(), invalidates: [['users', 'list']] })
```

- A native key is the web key's parts joined with `:` (`['user', id]` → `user:<id>`), so the web's prefix match is "the key, or a key starting with `key:`", and `exact: true` is equality. `invalidateQueries()` with no filter invalidates every query.
- A key part the join cannot hold faithfully is refused with a warning naming it: a string containing `:`, an object, array, boolean or `null` part, and a key that starts with an HTTP method (an `@pyreon/http` endpoint query is keyed natively by its resolved `METHOD:url`, so no web key prefix names it). So are the other filters (`refetchType` other than `'active'`, `type`, `predicate`, `stale`, `fetchStatus`) and every other client method except `clear()` (`setQueryData`, `getQueryData`, …).
- On the web, `invalidateQueries` resolves once the refetches it started have settled, and a `useMutation` option callback that returns it keeps the mutation pending until then. Natively the call starts the refetches and returns, so an awaited or returned invalidation is reported.

`qc.clear()` lowers too. It empties the cache and sends no request, and an answer that is still on its way is dropped. As on the web, a query on screen is cut off from then on: `invalidateQueries` does not reach it until it asks again, with its own `refetch()`, with a new key, or when its screen opens again. For `useInfiniteQuery` that is `fetchNextPage()`, which starts at the first page. One thing differs from the web: natively the data and the error leave the screen at once, and `isPending()` and `isFetching()` are `false`.

```tsx
<Button
  onPress={() => {
    qc.clear()
    posts.refetch()
  }}
>
  Load everything again
</Button>
```

Since 0.62. In 0.61 the native build reports `clear()` as not supported.

Since 0.64, `qc.clear()` also ends the mutations of pages that are no longer there. Such a mutation has no callback any more, unless it says `perUser: false`. One whose page is there settles as usual.

Errors and empty answers read as they do on the web: `q.error()?.message` is `@pyreon/http`'s `HttpError` message (`[Pyreon] GET https://api.example.com/users/1 — HTTP 404`, the URL without its query string) for an endpoint query, and a `204` on an endpoint query fails it with TanStack's own error, `["GET","/users/:id",{"params":{"id":"1"}}] data is undefined`. A `204` on a `useMutation` over an endpoint is a success with no data, so read its `onSuccess` value with `?.`.

## WebSocket Subscriptions — `useSubscription()`

Connect a WebSocket to the query cache for realtime data updates. Auto-reconnects with exponential backoff.

```tsx
import { useSubscription } from '@pyreon/query'

function OrdersDashboard() {
  const sub = useSubscription({
    url: 'wss://api.example.com/ws',
    onMessage: (event, queryClient) => {
      const data = JSON.parse(event.data)
      if (data.type === 'order-updated') {
        queryClient.invalidateQueries({ queryKey: ['orders'] })
      }
      if (data.type === 'order-created') {
        queryClient.setQueryData(['orders', data.order.id], data.order)
      }
    },
  })

  return (
    <div>
      <p>Status: {() => sub.status()}</p>
      {/* sub.status(): 'connecting' | 'connected' | 'disconnected' | 'error' */}
    </div>
  )
}
```

### Subscription Options

| Option                 | Type                           | Default  | Description                                      |
| ---------------------- | ------------------------------ | -------- | ------------------------------------------------ |
| `url`                  | `string \| () => string`       | required | WebSocket URL (can be reactive)                  |
| `protocols`            | `string \| string[]`           | —        | WebSocket sub-protocols                          |
| `onMessage`            | `(event, queryClient) => void` | required | Message handler with query client access         |
| `onOpen`               | `(event) => void`              | —        | Connection opened callback                       |
| `onClose`              | `(event) => void`              | —        | Connection closed callback                       |
| `onError`              | `(event) => void`              | —        | Error callback                                   |
| `reconnect`            | `boolean`                      | `true`   | Auto-reconnect on disconnect                     |
| `reconnectDelayMs`       | `number`                       | `1000`   | Initial reconnect delay (ms), doubles each retry |
| `maxReconnectAttempts` | `number`                       | `10`     | Max reconnect attempts (0 = unlimited)           |
| `enabled`              | `boolean \| () => boolean`     | `true`   | Enable/disable the connection                    |

### Return Value

| Property    | Type                         | Description                     |
| ----------- | ---------------------------- | ------------------------------- |
| `status`    | `Signal<SubscriptionStatus>` | Current connection status       |
| `send`      | `(data) => void`             | Send data through the WebSocket |
| `close`     | `() => void`                 | Close the connection            |
| `reconnect` | `() => void`                 | Manually reconnect              |

### Reactive URL

```tsx
const channel = signal('orders')

useSubscription({
  url: () => `wss://api.example.com/ws/${channel()}`,
  onMessage: (event, qc) => {
    /* ... */
  },
})

// Changing channel automatically reconnects to the new URL
channel.set('inventory')
```

### Conditional Connection

```tsx
const isAuthenticated = computed(() => !!token())

useSubscription({
  url: 'wss://api.example.com/ws',
  enabled: () => isAuthenticated(),
  onMessage: (event, qc) => {
    /* ... */
  },
})
```

## Streams — `useStream()`

`useSSE` wraps the browser's `EventSource`, which is GET-only and cannot send
headers. `useStream` consumes **any** async iterable instead — typically
`openEventStream` / `openNdjsonStream` from `@pyreon/http/stream` — so the
stream can be a POST with auth, validated per event, and mocked in tests.

```tsx
import { openEventStream } from '@pyreon/http/stream'
import { useStream } from '@pyreon/query'

function Feed(props: { room: () => string }) {
  const feed = useStream(
    (ctx) =>
      openEventStream((c) => roomEvents({ params: { room: props.room() }, signal: c.signal, headers: c.headers }), {
        signal: ctx.signal,
        onStatus: ctx.onStatus,
      }),
    { maxEvents: 200 },
  )
  return (
    <p>
      {() => feed.status()}: {() => feed.latest()?.data.text ?? '…'} ({() => feed.events().length} so far)
    </p>
  )
}
```

| Returns | |
| --- | --- |
| `events()` | events since the stream (re)started, oldest first — at most `maxEvents` (default 1000) |
| `latest()` | the most recent event |
| `status()` | `'idle' \| 'connecting' \| 'open' \| 'reconnecting' \| 'closed' \| 'error'` |
| `error()` | what ended the stream, or `undefined` |
| `abort()` / `restart()` | stop it (an input change does not revive it) / open a fresh one |

- The source runs in a **tracking scope**: a signal it reads (`props.room()`
  above) re-opens the stream when it changes — the previous request is aborted
  and its late events are dropped.
- Return **`undefined`** from the source while the inputs are not ready; the
  hook stays `idle`.
- **Unmount aborts** the request.
- `events()` is **bounded** (`maxEvents`) because a stream can run for hours;
  pass `Infinity` only for a stream you know ends.
- `onEvent(event, queryClient)` runs per event — write into the query cache
  from a live feed.

A [Lathe](/docs/lathe)-generated client emits a typed `use<Op>Stream` for every
streaming operation, built on this hook.

## Type Exports

| Type                             | Description                                                |
| -------------------------------- | ---------------------------------------------------------- |
| `UseQueryResult`                 | Return type of `useQuery`                                  |
| `UseMutationResult`              | Return type of `useMutation`                               |
| `UseInfiniteQueryResult`         | Return type of `useInfiniteQuery`                          |
| `UseQueriesOptions`              | Options type for `useQueries`                              |
| `QueryClientProviderProps`       | Props for `QueryClientProvider`                            |
| `QueryErrorResetBoundaryProps`   | Props for `QueryErrorResetBoundary`                        |
| `UseSubscriptionOptions`         | Options for `useSubscription`                              |
| `UseSubscriptionResult`          | Return type of `useSubscription`                           |
| `SubscriptionStatus`             | `'connecting' \| 'connected' \| 'disconnected' \| 'error'` |
| `UseSSEOptions` / `UseSSEResult` / `SSEStatus` | Options, result and status of `useSSE` (`SSEStatus` adds `'failed'`) |
| `UseStreamOptions` / `UseStreamResult` / `StreamSource` / `StreamSourceContext` / `StreamState` | Types for `useStream` |
| `UseMutationStateOptions`        | Options for `useMutationState`                             |
| `UseQueryOptions` / `MutationOptions` | Options for `useQuery` / `useMutation`                |
| `UseQueriesResult` / `QueriesData` | Return type of `useQueries`, and the type of its `data()` |
| `QueryData` / `QueryError`       | Extract the data / error type from a query result         |
| `HydrationBoundaryProps` / `IsRestoringProviderProps` | Props for those components                |

<BenchCallout id="query" />

<ComingFrom id="query" />

<InlineSell id="http" />

<CrossSell id="query" />
