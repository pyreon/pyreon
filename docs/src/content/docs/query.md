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
import { For, Match, Switch } from '@pyreon/core'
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
    <Switch>
      <Match when={users.isPending()}>
        <p>Loading…</p>
      </Match>
      <Match when={users.isError()}>
        <p>The users could not be loaded.</p>
        <button onClick={() => users.refetch()}>Try again</button>
      </Match>
      <Match when={users.isSuccess()}>
        <ul>
          <For each={users.data() ?? []} by={(user) => user.id}>
            {(user) => <li>{user.name}</li>}
          </For>
        </ul>
      </Match>
    </Switch>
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
- `isPending()`, `isError()`, `isSuccess()` and `data()` are signals. Each part of the page updates on its own.

A failed request is tried three more times before `isError()` becomes true.

Rows keep their elements when the data is loaded again. If a field of a row can change on the server, read it as shown in [Keyed list rendering](/docs/patterns/keyed-lists).

## Setup

### QueryClientProvider

Wrap your app with `QueryClientProvider` to provide a `QueryClient` to all descendant components. If the server renders your app, create the client with `defineQueryClient`, as in the Quick Start: each request then gets [its own cache](#one-client-per-request-on-the-server).

```tsx
// @check
import { defineComponent } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { QueryClient, QueryClientProvider } from '@pyreon/query'

declare function MyApp(): JSX.Element

const queryClient = new QueryClient()

const App = defineComponent(() => {
  return () => (
    <QueryClientProvider client={queryClient}>
      <MyApp />
    </QueryClientProvider>
  )
})

mount(<App />, document.getElementById('app')!)
```

`QueryClientProvider` internally:

1. Provides the `QueryClient` to its subtree via `provide()`, so all descendants can read it with `useQueryClient()`.
2. Calls `client.mount()` on mount -- this activates window focus refetching and online/offline handling.
3. Calls `client.unmount()` on unmount -- this unsubscribes `focusManager` and `onlineManager`.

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

Returns the nearest `QueryClient` from context. Throws if called outside a `QueryClientProvider`.

```ts
import { useQueryClient } from '@pyreon/query'

function MyComponent() {
  const client = useQueryClient()

  // Use client for imperative operations:
  client.invalidateQueries({ queryKey: ['posts'] })
  client.prefetchQuery({ queryKey: ['user', 1], queryFn: fetchUser })
  client.setQueryData(['user', 1], updatedUser)
  client.getQueryData(['user', 1])
  client.removeQueries({ queryKey: ['stale-data'] })

  // ...
}
```

## Queries

### useQuery

Subscribe to a query. Returns fine-grained reactive signals for data, error, and status.

Options are passed as a function so reactive signals (e.g., a signal-based query key) can be read inside. When a signal changes, the observer updates and refetches automatically.

```ts
import { useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'

const userId = signal(1)

const query = useQuery(() => ({
  queryKey: ['user', userId()],
  queryFn: () => fetch(`/api/users/${userId()}`).then((r) => r.json()),
}))
```

<Example file="./examples/query/usequery-fetch-cache-by-key" title="useQuery — fetch + cache by key" />

#### UseQueryResult

| Signal       | Type                                        | Description                                  |
| ------------ | ------------------------------------------- | -------------------------------------------- |
| `data`       | `Signal<TData \| undefined>`                | The resolved data                            |
| `error`      | `Signal<TError \| null>`                    | The error, if any                            |
| `status`     | `Signal<'pending' \| 'error' \| 'success'>` | Current status                               |
| `isPending`  | `Signal<boolean>`                           | No data yet (initial load)                   |
| `isLoading`  | `Signal<boolean>`                           | First fetch in progress                      |
| `isFetching` | `Signal<boolean>`                           | Any fetch in progress (including background) |
| `isError`    | `Signal<boolean>`                           | Query has errored                            |
| `isSuccess`  | `Signal<boolean>`                           | Query has data                               |
| `result`     | `Signal<QueryObserverResult>`               | Full observer result                         |

| Method      | Description                                    |
| ----------- | ---------------------------------------------- |
| `refetch()` | Manually trigger a refetch. Returns a promise. |

#### All useQuery Options

The options function receives all TanStack Query options. Here are the most commonly used:

```ts
const query = useQuery(() => ({
  // Required
  queryKey: ['user', userId()], // Unique cache key (array)
  queryFn: (
    { signal }, // Fetcher function
  ) => fetch(`/api/users/${userId()}`, { signal }).then((r) => r.json()),

  // Timing
  staleTime: 5 * 60 * 1000, // Data considered fresh for 5 minutes
  gcTime: 10 * 60 * 1000, // Keep unused data in cache for 10 minutes
  refetchInterval: 30_000, // Poll every 30 seconds
  refetchIntervalInBackground: false, // Stop polling when tab is hidden

  // Behavior
  enabled: true, // Set to false to disable auto-fetching
  retry: 3, // Number of retries on failure
  retryDelay: (
    attempt, // Custom retry delay
  ) => Math.min(1000 * 2 ** attempt, 30000),
  refetchOnWindowFocus: true, // Refetch when tab regains focus
  refetchOnReconnect: true, // Refetch when network reconnects
  refetchOnMount: true, // Refetch when component mounts

  // Data transformation
  select: (data) => data.user, // Transform/select from cached data

  // Placeholder
  placeholderData: previousData, // Show while fetching
  initialData: cachedUser, // Seed the cache immediately
  initialDataUpdatedAt: Date.now(), // When initialData was last fetched
}))
```

#### A Query That Follows a Signal

The options are a function, so the query follows the signals that it reads. When `userId` changes, the query loads the other user, or takes it from the cache:

```tsx
import { Show } from '@pyreon/core'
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
      <Show when={user.isSuccess()} fallback={<p>Loading…</p>}>
        <h2>{user.data()?.name}</h2>
      </Show>
      <button onClick={() => userId.update((id) => id + 1)}>Next user</button>
    </>
  )
}
```

#### Reactive Query Keys

When signals are used inside the options function, the query automatically refetches when those signals change:

```tsx
const SearchResults = defineComponent(() => {
  const searchTerm = signal('')
  const category = signal('all')
  const page = signal(1)

  const query = useQuery(() => ({
    queryKey: ['search', searchTerm(), category(), page()],
    queryFn: () =>
      fetch(`/api/search?q=${searchTerm()}&cat=${category()}&page=${page()}`).then((r) => r.json()),
    // Don't search until user types something
    enabled: searchTerm().length > 0,
    // Keep showing old results while new ones load
    placeholderData: (prev: SearchResult | undefined) => prev,
    staleTime: 60_000, // Results are fresh for 1 minute
  }))

  return () => (
    <div>
      <input
        type="text"
        placeholder="Search..."
        onInput={(e) => {
          searchTerm.set(e.currentTarget.value)
          page.set(1) // Reset to page 1 on new search
        }}
      />
      <select onChange={(e) => category.set(e.currentTarget.value)}>
        <option value="all">All</option>
        <option value="posts">Posts</option>
        <option value="users">Users</option>
      </select>
      {() => {
        if (query.isPending()) return <Spinner />
        if (query.isError()) return <ErrorMessage error={query.error()} />
        return (
          <div>
            <ResultsList results={query.data()?.items} />
            <Pagination
              page={() => page()}
              total={query.data()?.totalPages}
              onPageChange={(p: number) => page.set(p)}
            />
          </div>
        )
      }}
    </div>
  )
})
```

#### Conditional/Enabled Queries

```tsx
const UserPosts = defineComponent((props: { userId: () => number | null }) => {
  const query = useQuery(() => ({
    queryKey: ['posts', props.userId()],
    queryFn: () => fetch(`/api/users/${props.userId()}/posts`).then((r) => r.json()),
    // Only fetch when userId is available
    enabled: props.userId() !== null,
  }))

  return () => {
    if (!props.userId()) return <p>Select a user to see their posts</p>
    if (query.isPending()) return <Spinner />
    return <PostList posts={query.data()} />
  }
})
```

#### Data Transformation with select

```tsx
const query = useQuery(() => ({
  queryKey: ['users'],
  queryFn: () => fetch('/api/users').then((r) => r.json()),
  // Only subscribe to the names -- other data changes won't trigger updates
  select: (data: User[]) => data.map((u) => u.name),
}))

// query.data() is Signal<string[] | undefined>
```

#### Query Cancellation

TanStack Query passes an `AbortSignal` to your query function. Pass it to `fetch` to support automatic cancellation when the query key changes or the component unmounts:

```tsx
const query = useQuery(() => ({
  queryKey: ['search', term()],
  queryFn: ({ signal }) => fetch(`/api/search?q=${term()}`, { signal }).then((r) => r.json()),
}))
```

When `term()` changes, the previous fetch is automatically aborted before the new one starts.

## Mutations

### useMutation

Run a mutation (create, update, delete). Returns reactive signals for state plus `mutate` and `mutateAsync` functions.

```ts
import { useMutation, useQueryClient } from '@pyreon/query'

const client = useQueryClient()

const mutation = useMutation({
  mutationFn: (data: { title: string }) =>
    fetch('/api/posts', {
      method: 'POST',
      body: JSON.stringify(data),
    }).then((r) => r.json()),
  onSuccess: () => {
    client.invalidateQueries({ queryKey: ['posts'] })
  },
})

// Fire and forget (errors captured in signal)
mutation.mutate({ title: 'New Post' })

// Or await the result
try {
  const result = await mutation.mutateAsync({ title: 'New Post' })
} catch (err) {
  // handle error
}
```

#### UseMutationResult

| Signal      | Type                                                  | Description                     |
| ----------- | ----------------------------------------------------- | ------------------------------- |
| `data`      | `Signal<TData \| undefined>`                          | The mutation result data        |
| `error`     | `Signal<TError \| null>`                              | The error, if any               |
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

```ts
const mutation = useMutation({
  mutationFn: updateUser,
  onMutate: (variables) => {
    // Called before the mutation function fires
    console.log('Updating user:', variables)
    // Return context for onError
    return { previousUser: client.getQueryData(['user', variables.id]) }
  },
  onSuccess: (data, variables, context) => {
    // Called on success
    console.log('User updated:', data)
    client.invalidateQueries({ queryKey: ['user', variables.id] })
  },
  onError: (error, variables, context) => {
    // Called on error
    console.error('Update failed:', error)
    // Roll back optimistic update using context from onMutate
    if (context?.previousUser) {
      client.setQueryData(['user', variables.id], context.previousUser)
    }
  },
  onSettled: (data, error, variables, context) => {
    // Called on both success and error
    console.log('Mutation settled')
  },
})
```

#### Per-Call Callbacks

You can also pass callbacks to individual `mutate` calls. These run after the mutation-level callbacks:

```ts
mutation.mutate(
  { id: 1, name: 'Updated Name' },
  {
    onSuccess: (data) => {
      // Runs after the mutation-level onSuccess
      showToast('User updated successfully!')
    },
    onError: (error) => {
      showToast(`Update failed: ${error.message}`)
    },
  },
)
```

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
const todos = useQuery(() => ({ queryKey: ['todos'], queryFn: fetchTodos }))
const byId = computed(() => new Map(todos.data()?.map((todo) => [todo.id, todo])))

const TodoList = () => (
  <For each={todos.data() ?? []} by={(todo) => todo.id}>
    {(todo) => <TodoItem todo={byId().get(todo.id) ?? todo} />}
  </For>
)
```

[When an item changes](/docs/patterns/keyed-lists#when-an-item-changes) explains why the row needs it.

#### CRUD Example

```tsx
function useTodos() {
  const client = useQueryClient()

  const todosQuery = useQuery(() => ({
    queryKey: ['todos'],
    queryFn: () => fetch('/api/todos').then((r) => r.json()),
  }))

  const createTodo = useMutation({
    mutationFn: (title: string) =>
      fetch('/api/todos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, completed: false }),
      }).then((r) => r.json()),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['todos'] })
    },
  })

  const updateTodo = useMutation({
    mutationFn: (update: { id: number; completed: boolean }) =>
      fetch(`/api/todos/${update.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ completed: update.completed }),
      }).then((r) => r.json()),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['todos'] })
    },
  })

  const deleteTodo = useMutation({
    mutationFn: (id: number) => fetch(`/api/todos/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['todos'] })
    },
  })

  return { todosQuery, createTodo, updateTodo, deleteTodo }
}
```

## Infinite Queries

### useInfiniteQuery

Subscribe to a paginated or infinite-scroll query. Returns all the signals from `useQuery` plus pagination-specific signals and methods.

```ts
import { useInfiniteQuery } from '@pyreon/query'

const query = useInfiniteQuery(() => ({
  queryKey: ['posts'],
  queryFn: ({ pageParam }) => fetch(`/api/posts?cursor=${pageParam}`).then((r) => r.json()),
  initialPageParam: 0,
  getNextPageParam: (lastPage) => lastPage.nextCursor,
}))

// Access pages
query.data()?.pages // array of page results
query.data()?.pageParams // array of page params

// Pagination controls
query.hasNextPage()
query.hasPreviousPage()
query.fetchNextPage()
query.fetchPreviousPage()
query.isFetchingNextPage()
query.isFetchingPreviousPage()
```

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
import { For, Show } from '@pyreon/core'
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
    <>
      <ul>
        <For each={posts.data()?.pages.flatMap((page) => page.posts) ?? []} by={(post) => post.id}>
          {(post) => <li>{post.title}</li>}
        </For>
      </ul>
      <Show when={posts.hasNextPage()}>
        <button disabled={posts.isFetchingNextPage()} onClick={() => posts.fetchNextPage()}>
          {posts.isFetchingNextPage() ? 'Loading…' : 'Load more'}
        </button>
      </Show>
    </>
  )
}
```

#### Infinite Scroll with Intersection Observer

```tsx
const InfiniteScroll = defineComponent(() => {
  const query = useInfiniteQuery(() => ({
    queryKey: ['feed'],
    queryFn: ({ pageParam }) => fetch(`/api/feed?page=${pageParam}`).then((r) => r.json()),
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) => (lastPage.hasMore ? allPages.length + 1 : undefined),
  }))

  return () => (
    <div class="feed">
      {() =>
        query
          .data()
          ?.pages.flatMap((page) =>
            page.items.map((item: FeedItem) => <FeedCard key={item.id} item={item} />),
          )
      }

      {/* Sentinel element -- triggers fetchNextPage when scrolled into view */}
      {() =>
        query.hasNextPage() && (
          <div
            ref={(el: HTMLDivElement) => {
              const observer = new IntersectionObserver(([entry]) => {
                if (entry.isIntersecting && !query.isFetchingNextPage()) {
                  query.fetchNextPage()
                }
              })
              observer.observe(el)
              onCleanup(() => observer.disconnect())
            }}
            class="loading-sentinel"
          >
            {() => query.isFetchingNextPage() && <Spinner />}
          </div>
        )
      }
    </div>
  )
})
```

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
import { queryOptions, infiniteQueryOptions, mutationOptions, useQuery, useQueryClient } from '@pyreon/query'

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

Subscribe to multiple queries in parallel. Returns a single signal containing the array of results, index-aligned with the input array.

```ts
import { useQueries } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'

const userIds = signal([1, 2, 3])

const results = useQueries(() =>
  userIds().map((id) => ({
    queryKey: ['user', id],
    queryFn: () => fetch(`/api/users/${id}`).then((r) => r.json()),
  })),
)

// results() is QueryObserverResult[]
results()[0]?.data // first user
results()[1]?.data // second user
```

#### Dynamic Parallel Queries

When the query array changes (e.g., new IDs are added), the observer automatically subscribes to new queries and unsubscribes from removed ones:

```tsx
const UserCards = defineComponent(() => {
  const selectedIds = signal<number[]>([1, 2])

  const results = useQueries(() =>
    selectedIds().map((id) => ({
      queryKey: ['user', id],
      queryFn: () => fetch(`/api/users/${id}`).then((r) => r.json()),
      staleTime: 5 * 60 * 1000,
    })),
  )

  return () => (
    <div class="user-cards">
      {() =>
        results().map((result, i) => {
          if (result.isPending) return <CardSkeleton key={selectedIds()[i]} />
          if (result.isError) return <CardError key={selectedIds()[i]} error={result.error} />
          return <UserCard key={selectedIds()[i]} user={result.data} />
        })
      }
    </div>
  )
})
```

#### Aggregating Parallel Results

```tsx
const Dashboard = defineComponent(() => {
  const results = useQueries(() => [
    { queryKey: ['stats', 'revenue'], queryFn: fetchRevenue },
    { queryKey: ['stats', 'users'], queryFn: fetchUserCount },
    { queryKey: ['stats', 'orders'], queryFn: fetchOrderCount },
  ])

  return () => {
    const allResults = results()
    const isAnyLoading = allResults.some((r) => r.isPending)
    const isAnyError = allResults.some((r) => r.isError)

    if (isAnyLoading) return <DashboardSkeleton />
    if (isAnyError) return <DashboardError />

    return (
      <div class="dashboard-grid">
        <StatCard title="Revenue" value={allResults[0]?.data} />
        <StatCard title="Users" value={allResults[1]?.data} />
        <StatCard title="Orders" value={allResults[2]?.data} />
      </div>
    )
  }
})
```

## Suspense Queries

### useSuspenseQuery

Like `useQuery`, but `data` is typed as `Signal<TData>` (never `undefined`). Use inside a `QuerySuspense` boundary, which guarantees children only render after the query succeeds.

```ts
import { useSuspenseQuery, QuerySuspense } from '@pyreon/query'

const userQuery = useSuspenseQuery(() => ({
  queryKey: ['user', 1],
  queryFn: () => fetch('/api/users/1').then((r) => r.json()),
}))

// userQuery.data() is Signal<User>, not Signal<User | undefined>
```

#### UseSuspenseQueryResult

Same as `UseQueryResult` except:

| Signal | Type            | Description                                    |
| ------ | --------------- | ---------------------------------------------- |
| `data` | `Signal<TData>` | Always defined inside a QuerySuspense boundary |

### useSuspenseInfiniteQuery

Like `useInfiniteQuery` but with non-undefined `data` typing. Use inside a `QuerySuspense` boundary.

```ts
const postsQuery = useSuspenseInfiniteQuery(() => ({
  queryKey: ['posts'],
  queryFn: ({ pageParam }) => fetchPosts(pageParam),
  initialPageParam: 0,
  getNextPageParam: (lastPage) => lastPage.nextCursor,
}))

// postsQuery.data() is Signal<InfiniteData<PostsPage>>, never undefined
```

### QuerySuspense

A Pyreon-native suspense boundary for queries. Shows a fallback while any query is pending, and optionally renders an error fallback.

```tsx
import { QuerySuspense, useSuspenseQuery } from '@pyreon/query'

const UserCard = defineComponent(() => {
  const user = useSuspenseQuery(() => ({
    queryKey: ['user', 1],
    queryFn: fetchUser,
  }))

  return () => (
    <QuerySuspense
      query={user}
      fallback={<Spinner />}
      error={(err) => <p>Failed: {String(err)}</p>}
    >
      {() => <h1>{user.data().name}</h1>}
    </QuerySuspense>
  )
})
```

#### Multiple Queries

You can gate on multiple queries -- children render only when all succeed:

```tsx
const Dashboard = defineComponent(() => {
  const userQuery = useSuspenseQuery(() => ({
    queryKey: ['user'],
    queryFn: fetchUser,
  }))
  const postsQuery = useSuspenseQuery(() => ({
    queryKey: ['posts'],
    queryFn: fetchPosts,
  }))

  return () => (
    <QuerySuspense
      query={[userQuery, postsQuery]}
      fallback={<DashboardSkeleton />}
      error={(err) => <DashboardError error={err} />}
    >
      {() => (
        <div class="dashboard">
          <UserHeader user={userQuery.data()} />
          <PostList posts={postsQuery.data()} />
        </div>
      )}
    </QuerySuspense>
  )
})
```

#### Nested Suspense Boundaries

```tsx
function App() {
  return () => (
    <div class="layout">
      {/* Header loads independently */}
      <QuerySuspense
        query={headerQuery}
        fallback={<HeaderSkeleton />}
        error={() => <p role="alert">The header could not be loaded.</p>}
      >
        {() => <Header data={headerQuery.data()} />}
      </QuerySuspense>

      <div class="content">
        {/* Sidebar loads independently */}
        <QuerySuspense
          query={sidebarQuery}
          fallback={<SidebarSkeleton />}
          error={() => <p role="alert">The sidebar could not be loaded.</p>}
        >
          {() => <Sidebar items={sidebarQuery.data()} />}
        </QuerySuspense>

        {/* Main content loads independently */}
        <QuerySuspense
          query={contentQuery}
          fallback={<ContentSkeleton />}
          error={() => <p role="alert">The page could not be loaded.</p>}
        >
          {() => <MainContent data={contentQuery.data()} />}
        </QuerySuspense>
      </div>
    </div>
  )
}
```

#### QuerySuspenseProps

| Prop       | Type                             | Description                                                          |
| ---------- | -------------------------------- | -------------------------------------------------------------------- |
| `query`    | `AnyQueryLike \| AnyQueryLike[]` | Query result(s) to gate on                                           |
| `fallback` | `VNodeChild`                     | Rendered while any query is pending                                  |
| `error`    | `(err: unknown) => VNodeChild`   | Rendered when a query fails. Always pass it                          |
| `children` | `VNodeChild`                     | Rendered when all queries have succeeded                             |

Without `error`, the `fallback` stays on the page when a request fails, and an `ErrorBoundary` around it does not notice ([#5496](https://github.com/pyreon/pyreon/issues/5496)). A button in `error` can start the request again:

```tsx
const profile = (
  <QuerySuspense
    query={user}
    fallback={<p>Loading…</p>}
    error={() => (
      <p role="alert">
        The profile could not be loaded.{' '}
        <button type="button" onClick={() => user.refetch()}>
          Try again
        </button>
      </p>
    )}
  >
    {() => <h1>{user.data().name}</h1>}
  </QuerySuspense>
)
```

## Dependent / Serial Queries

Use the `enabled` option to create query chains where one query depends on the result of another:

```tsx
const UserProfile = defineComponent((props: { userId: number }) => {
  // First query: fetch the user
  const userQuery = useQuery(() => ({
    queryKey: ['user', props.userId],
    queryFn: () => fetch(`/api/users/${props.userId}`).then((r) => r.json()),
  }))

  // Second query: fetch the user's team -- depends on user data
  const teamQuery = useQuery(() => ({
    queryKey: ['team', userQuery.data()?.teamId],
    queryFn: () => fetch(`/api/teams/${userQuery.data()!.teamId}`).then((r) => r.json()),
    // Only run when we have the teamId from the first query
    enabled: userQuery.data()?.teamId != null,
  }))

  // Third query: fetch team members -- depends on team data
  const membersQuery = useQuery(() => ({
    queryKey: ['members', teamQuery.data()?.id],
    queryFn: () => fetch(`/api/teams/${teamQuery.data()!.id}/members`).then((r) => r.json()),
    enabled: teamQuery.data()?.id != null,
  }))

  return () => (
    <div>
      {() => {
        if (userQuery.isPending()) return <p>Loading user...</p>
        if (userQuery.isError()) return <p>Error loading user</p>

        return (
          <div>
            <h1>{userQuery.data()?.name}</h1>
            {() => {
              if (teamQuery.isPending()) return <p>Loading team...</p>
              return <p>Team: {teamQuery.data()?.name}</p>
            }}
            {() => {
              if (membersQuery.isPending()) return <p>Loading members...</p>
              return (
                <ul>
                  {membersQuery.data()?.map((m: User) => (
                    <li key={m.id}>{m.name}</li>
                  ))}
                </ul>
              )
            }}
          </div>
        )
      }}
    </div>
  )
})
```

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

### Prefetching on Hover

```tsx
const UserLink = defineComponent((props: { userId: number; name: string }) => {
  const client = useQueryClient()

  const prefetch = () => {
    client.prefetchQuery({
      queryKey: ['user', props.userId],
      queryFn: () => fetchUser(props.userId),
      staleTime: 5 * 60 * 1000,
    })
  }

  return () => (
    <a href={`/users/${props.userId}`} onMouseEnter={prefetch} onFocus={prefetch}>
      {props.name}
    </a>
  )
})
```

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

```tsx
const GlobalLoadingBar = defineComponent(() => {
  const fetching = useIsFetching()
  const mutating = useIsMutating()

  return () => (
    <Show when={() => fetching() > 0 || mutating() > 0}>
      <div class="global-loading-bar">
        <div class="progress-bar" />
      </div>
    </Show>
  )
})
```

## Error Reset Boundary

### QueryErrorResetBoundary

One button that loads all failed parts of a page again. `reset()` starts every query again whose last request failed:

```tsx
import { QueryErrorResetBoundary, useQueryErrorResetBoundary } from '@pyreon/query'

function RetryAll() {
  const { reset } = useQueryErrorResetBoundary()

  return (
    <button type="button" onClick={() => reset()}>
      Load the failed parts again
    </button>
  )
}

const page = (
  <QueryErrorResetBoundary>
    <Orders />
    <Messages />
    <RetryAll />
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

```tsx
const DataComponent = defineComponent(() => {
  const query = useQuery(() => ({
    queryKey: ['data'],
    queryFn: fetchData,
  }))

  return () => {
    // Pattern 1: Inline error handling
    if (query.isError()) {
      const error = query.error()
      if (error instanceof NotFoundError) {
        return <NotFoundPage />
      }
      return (
        <div class="error">
          <p>Failed to load data: {String(error)}</p>
          <button onClick={() => query.refetch()}>Retry</button>
        </div>
      )
    }

    if (query.isPending()) return <Spinner />
    return <DataView data={query.data()} />
  }
})
```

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
  await getQueryClient().ensureQueryData({ queryKey: ['posts'], queryFn: fetchPosts })
  return null
}
```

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
export const loader = () => getQueryClient().ensureQueryData(siteConfigQuery)
```

Every request reads the same object, so treat it as read-only (or return a copy from the `queryFn`). Reset the memo to refresh it (`siteConfig = undefined`, from a timer or a webhook), and handle a rejected fetch (clear the memo in a `.catch`) so a failure is retried.

**2. A second client for public data only**, created with [`shareAcrossRequests: true`](#shareacrossrequests-sharing-a-whole-client-on-purpose). Every request, and code outside a request, reads and writes its one cache, so a startup prefetch reaches every page. Keep every per-visitor query on your request-scoped client.

```ts
export const getPublicClient = defineQueryClient(() => new QueryClient({ shareAcrossRequests: true }))

// server startup
await getPublicClient().prefetchQuery({ queryKey: ['site-config'], queryFn: loadSiteConfig })
```

**Never put per-visitor data in either.** Both are shown to every visitor.

#### A custom server

With your own handler, run the render **and** `dehydrate` (and any per-visitor prefetch) inside one `runWithRequestContext` from `@pyreon/runtime-server`, so they all use that request's own client:

```ts
import { defineQueryClient, dehydrate, QueryClient, QueryClientProvider } from '@pyreon/query'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'

const getQueryClient = defineQueryClient(
  () => new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } }),
)
const client = getQueryClient() // one module-level client: request-scoped on the server

async function handle(req: Request) {
  const { html, state } = await runWithRequestContext(async () => {
    await client.prefetchQuery(siteConfigQuery) // public: resolved from the memo, no fetch
    await client.prefetchQuery({ queryKey: ['me'], queryFn: () => fetchMe(req) }) // this visitor's data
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
- **Two copies of `@pyreon/reactivity` in one server process** turn request isolation off without an error: the request scope `@pyreon/runtime-server` sets is then invisible to `@pyreon/query`, so every call runs on the shared instance. The packages pin one version of it, which makes this unlikely; check `npm ls @pyreon/reactivity` (or your bundler's duplicate report) if requests appear to share data.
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

## SSR with Dehydration

Prefetch on the server, serialize the cache during the render, and hydrate it in the browser. During a server request the app's client resolves to **that request's cache** (see [One client per request on the server](#one-client-per-request-on-the-server)), so the loader, the render and `dehydrate` below all see only this visitor's queries. Dehydrate inside the request: after it ends its cache is cleared.

```tsx
// src/routes/users.tsx (server and browser)
import { dehydrate, useQuery, useQueryClient } from '@pyreon/query'
import { stringifyLoaderDataForScript } from '@pyreon/router'
import { getQueryClient } from '../lib/query-client'

const usersQuery = { queryKey: ['users'], queryFn: fetchUsers }

// Runs inside the request: warms THIS request's client before the render.
export const loader = async () => {
  await getQueryClient().ensureQueryData(usersQuery)
  return null
}

// Emits this request's cache for the browser. Never interpolate a bare
// JSON.stringify into a <script>: cached data is user data, so a string
// containing </script> or <!--<script> breaks out of the element (XSS), and a
// "__proto__" key becomes the prototype when the literal is evaluated.
// stringifyLoaderDataForScript (from @pyreon/router) neutralises both.
function QueryState() {
  const state = dehydrate(useQueryClient())
  return <script innerHTML={`window.__PYREON_QUERY_STATE__ = ${stringifyLoaderDataForScript(state)}`} />
}

export default function Users() {
  const users = useQuery(() => usersQuery)
  return (
    <>
      <ul>{() => users.data()?.map((u) => <li>{u.name}</li>)}</ul>
      <QueryState />
    </>
  )
}
```

```ts
// entry-client.ts (browser only: hydrate the app's one client before it mounts)
import { hydrate } from '@pyreon/query'
import { getQueryClient } from './lib/query-client'

const dehydratedState = (window as { __PYREON_QUERY_STATE__?: unknown }).__PYREON_QUERY_STATE__
if (dehydratedState) hydrate(getQueryClient(), dehydratedState as never)
```

`<HydrationBoundary state={…}>` does the same from inside the tree: it hydrates the nearest provider's client, which on the server is the request's client.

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

Each `useQuery` / `useMutation` / `useSuspenseQuery` / `useInfiniteQuery` exposes 8-13 fine-grained `Signal<T>` fields, but real consumers typically read 1-2. The hooks lazy-allocate each signal on first property access via a slot-bag (`slots.data ??= signal(...)`); the subscribe callback only writes to materialized slots. Same `Signal<T>` identity is preserved across repeat property access (load-bearing for Pyreon's identity-keyed effect tracking).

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
| `QueryClientContext`         | The raw context object                        |
| `useQueryClient`             | Access the nearest QueryClient                |
| `useQuery`                   | Subscribe to a query                          |
| `useMutation`                | Run a mutation                                |
| `useInfiniteQuery`           | Subscribe to a paginated query                |
| `useQueries`                 | Subscribe to multiple queries in parallel     |
| `useSuspenseQuery`           | Query with non-undefined data typing          |
| `useSuspenseInfiniteQuery`   | Infinite query with non-undefined data typing |
| `QuerySuspense`              | Pyreon-native suspense boundary               |
| `useIsFetching`              | Signal tracking in-flight query count         |
| `useIsMutating`              | Signal tracking in-flight mutation count      |
| `QueryErrorResetBoundary`    | Error reset boundary component                |
| `useQueryErrorResetBoundary` | Access error reset function                   |
| `useSuspenseQueries`         | `useQueries` shaped for a `QuerySuspense` boundary |
| `defineQueries`              | Named parallel queries: `defineQueries({ user: () => ({…}), posts: () => ({…}) })` returns `{ user, posts }` results |
| `queryOptions` / `infiniteQueryOptions` / `mutationOptions` | Declare a query or mutation once, typed; returns its argument unchanged, with the `queryKey` tagged so `client.getQueryData(opts.queryKey)` is typed. Use as `useQuery(() => userQuery(id()))` |
| `useMutationState`           | `Signal` of mutation states matching a filter (`useMutationState(() => ({ filters, select }))`) |
| `usePrefetchQuery` / `usePrefetchInfiniteQuery` | Prefetch at setup if the key is not cached yet (options function, read once) |
| `HydrationBoundary`          | Hydrate a dehydrated `state` into the client before rendering children |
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

The full client wraps TanStack Query, a JavaScript runtime cache, so `QueryClient` configuration, devtools and the Suspense hooks are web only. On iOS and Android (PMTC), these hooks lower to native code:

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
- A key part the join cannot hold faithfully is refused with a warning naming it: a string containing `:`, an object, array, boolean or `null` part, and a key that starts with an HTTP method (an `@pyreon/http` endpoint query is keyed natively by its resolved `METHOD:url`, so no web key prefix names it). So are the other filters (`refetchType` other than `'active'`, `type`, `predicate`, `stale`, `fetchStatus`) and every other client method (`setQueryData`, `getQueryData`, …).
- On the web, `invalidateQueries` resolves once the refetches it started have settled, and a `useMutation` option callback that returns it keeps the mutation pending until then. Natively the call starts the refetches and returns, so an awaited or returned invalidation is reported.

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
| `reconnectDelay`       | `number`                       | `1000`   | Initial reconnect delay (ms), doubles each retry |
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
| `UseSuspenseQueryResult`         | Return type of `useSuspenseQuery`                          |
| `UseSuspenseInfiniteQueryResult` | Return type of `useSuspenseInfiniteQuery`                  |
| `QuerySuspenseProps`             | Props for `QuerySuspense`                                  |
| `QueryClientProviderProps`       | Props for `QueryClientProvider`                            |
| `QueryErrorResetBoundaryProps`   | Props for `QueryErrorResetBoundary`                        |
| `UseSubscriptionOptions`         | Options for `useSubscription`                              |
| `UseSubscriptionResult`          | Return type of `useSubscription`                           |
| `SubscriptionStatus`             | `'connecting' \| 'connected' \| 'disconnected' \| 'error'` |
| `UseSSEOptions` / `UseSSEResult` / `SSEStatus` | Options, result and status of `useSSE` (`SSEStatus` adds `'failed'`) |
| `UseStreamOptions` / `UseStreamResult` / `StreamSource` / `StreamSourceContext` / `StreamState` | Types for `useStream` |
| `UseMutationStateOptions`        | Options for `useMutationState`                             |
| `UseQueryOptions` / `MutationOptions` | Options for `useQuery` / `useMutation`                |
| `UseSuspenseQueriesResult`       | Return type of `useSuspenseQueries`                        |
| `QueryData` / `QueryError`       | Extract the data / error type from a query result         |
| `HydrationBoundaryProps` / `IsRestoringProviderProps` | Props for those components                |

<BenchCallout id="query" />

<ComingFrom id="query" />

<InlineSell id="http" />

<CrossSell id="query" />
