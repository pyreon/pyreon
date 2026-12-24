---
title: "Load and change data"
description: "Which tool loads data for a page, a component or the whole app, and a list from an API built step by step: loading, errors, a filter, a form that adds to it."
---

Pyreon has four ways to load data. This guide helps you pick one, and then builds a list from an API with the one that most apps need, [`@pyreon/query`](/docs/query).

## Which one to use

| You need | Use | What you get |
| --- | --- | --- |
| Data before the page shows | the [`loader`](/docs/guides/routing#data-for-a-page) of the route | The page opens with its data. When it comes from a server, the data is already in the HTML. |
| Data that several parts of the app use, or that goes out of date | `useQuery` from [`@pyreon/query`](/docs/query) | One request for everybody who asks, a cache, new tries after an error, fresh data when the visitor comes back to the tab |
| One request for one component | [`useFetch`](/docs/hooks#usefetch) from `@pyreon/hooks` | `data`, `error`, `pending` and `refetch`. It also works in apps for iOS and Android. |
| The result of your own async function | [`createResource`](/docs/reactivity#createresource) from `@pyreon/reactivity` | It runs again when a signal changes and ignores answers that come too late. No package to add. |

Data that never leaves the browser needs none of them: a [signal](/docs/reactivity) or a [store](/docs/guides/state-management) is enough.

The first two work well together. See [Data in the page from the server](#data-in-the-page-from-the-server) below.

## 1. Set it up

```bash
npm install @pyreon/query
```

The client holds the cache. Create it in a file of its own:

```ts title="src/lib/query-client.ts"
import { defineQueryClient, QueryClient } from '@pyreon/query'

export const getQueryClient = defineQueryClient(() => new QueryClient())
```

`defineQueryClient` makes one client for the app. On a server, every request gets a cache of its own, so no visitor sees the data of another.

Then give it to the app. In a Zero app, this goes around the content of your layout:

```tsx title="src/app.tsx"
import { QueryClientProvider } from '@pyreon/query'
import { getQueryClient } from './lib/query-client'
import { AddPost } from './add-post'
import { PostList } from './post-list'

export function App() {
  return (
    <QueryClientProvider client={getQueryClient()}>
      <AddPost />
      <PostList />
    </QueryClientProvider>
  )
}
```

## 2. Talk to the API

Keep the requests in one file. The components then only say what they need:

```ts title="src/posts.ts"
export interface Post {
  id: number
  title: string
}

async function send(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init)
  // fetch does not fail on a status such as 404 or 500, so throw here.
  if (!response.ok) throw new Error(`The server answered ${response.status}`)

  return response
}

export async function getPosts(search: string, signal?: AbortSignal): Promise<Post[]> {
  const response = await send(`/api/posts?search=${encodeURIComponent(search)}`, { signal: signal ?? null })
  return response.json()
}

export async function addPost(title: string): Promise<Post> {
  const response = await send('/api/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  })
  return response.json()
}
```

## 3. Show the list

```tsx title="src/post-list.tsx"
import { Async, For } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { getPosts } from './posts'

export function PostList() {
  const search = signal('')
  const posts = useQuery(() => ({
    queryKey: ['posts', search()],
    queryFn: ({ signal: abort }) => getPosts(search(), abort),
  }))

  return (
    <>
      <label>
        Search <input type="search" value={search()} onInput={(event) => search.set(event.currentTarget.value)} />
      </label>
      <Async
        of={posts}
        pending={<p>Loading…</p>}
        error={() => (
          <>
            <p>The posts could not be loaded.</p>
            <button onClick={() => posts.refetch()}>Try again</button>
          </>
        )}
        empty={<p>No posts found.</p>}
      >
        {(rows) => (
          <ul>
            <For each={rows} by={(post) => post.id}>
              {(post) => <li>{post.title}</li>}
            </For>
          </ul>
        )}
      </Async>
    </>
  )
}
```

- **The options are a function.** It reads `search()`, so a new search loads new posts. When the visitor types the same word again, the list comes from the cache at once.
- **`queryKey` names the data.** Put everything into it that changes the answer. Components with the same key share one request.
- **`abort` stops a request that nobody needs any more**, for example when the next letter is typed.
- **`posts.isPending()`, `posts.data()` and the others are signals.** Read them in the JSX, and only the part of the page that uses them changes.

A failed request is tried three more times before `isError()` becomes true.

Here is a running example. Go back to a user that you have already opened, and it shows at once:

<Example file="./examples/query/usequery-fetch-cache-by-key" />

## 4. Change the data

`useMutation` sends a change. `invalidates` then loads every query again whose key starts with `'posts'`, with any search:

```tsx title="src/add-post.tsx"
import { Show } from '@pyreon/core'
import { useMutation } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { addPost } from './posts'

export function AddPost() {
  const title = signal('')
  const add = useMutation({
    mutationFn: (text: string) => addPost(text),
    invalidates: [['posts']],
    onSuccess: () => title.set(''),
  })

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        add.mutate(title())
      }}
    >
      <label>
        Title <input required value={title()} onInput={(event) => title.set(event.currentTarget.value)} />
      </label>
      <button disabled={add.isPending()}>{add.isPending() ? 'Saving…' : 'Add'}</button>
      <Show when={add.isError()}>
        <p role="alert">The post could not be saved. Please try again.</p>
      </Show>
    </form>
  )
}
```

Here the options are a plain object, because a change starts when you call `mutate()` and not when a signal changes.

For a form with several fields and messages next to them, see [Forms](/docs/guides/forms). To show a change before the server has answered, see [optimistic updates](/docs/query#optimistic-updates).

## Data in the page from the server

`useQuery`, `useFetch` and `createResource` do not hold up the page: the HTML from the server shows the loading state, and the data follows in the browser. To send the data with the page, let the loader of the route fill the cache:

```tsx title="src/routes/posts.tsx"
import type { LoaderContext } from '@pyreon/router'
import { getQueryClient } from '../lib/query-client'
import { PostList } from '../post-list'
import { getPosts } from '../posts'

export const loader = async ({ signal }: LoaderContext) => {
  await getQueryClient().query({
    queryKey: ['posts', ''],
    queryFn: () => getPosts('', signal),
    staleTime: 'static', // take what the cache has, else ask the API
  })
  return null
}

export default function PostsPage() {
  return <PostList />
}
```

The key is the same as in `PostList` with an empty search, so the list finds its data there. The page also carries the data to the browser, and the list shows at once. Give the `useQuery` in `PostList` a `staleTime`, such as `30_000`, and the browser does not ask for the same data again right away. What is sent and what is not: [Server-rendered data](/docs/query#server-rendered-data).

When only this page uses the data, you can leave out the cache. Return the data from the `loader` and read it with `useLoaderData()`, as in [Routing](/docs/guides/routing#data-for-a-page).

On the server, `fetch` needs a full address, such as `https://api.example.com/posts`. A path like `/api/posts` works only in the browser. Data that needs a secret key goes into a [server loader](/docs/zero#server-loaders), whose code never reaches the browser.

## Good to know

- **Read results in the JSX.** `const list = posts.data()` in the body of a component keeps the value of that moment, and at that moment the data is not there yet.
- **A row that shows an old value** after new data came in reads its field once. [Keyed lists](/docs/patterns/keyed-lists) shows how to write a row that follows.
- **`useQueryClient()` throws an error** when there is no `QueryClientProvider` above the component.

## Next

- [Query](/docs/query): pages of results, endless lists, several queries at once, saving the cache
- [HTTP](/docs/http): a client for your API with typed requests, headers and new tries in one place
- [Lathe](/docs/lathe): writes that client from an OpenAPI file
- [Routing](/docs/guides/routing#data-for-a-page): data for a page
