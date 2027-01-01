---
title: "Recipes"
description: "Copy-paste solutions to common Pyreon tasks — auth gates, optimistic UI, infinite scroll, dark mode, debounced search, persisted state, server-side form errors, and polling."
---

Short, copy-paste solutions to the tasks that come up in every app. Each composes Pyreon primitives covered in depth in the [guides](/docs/guides/reactivity-in-depth) — here they're just the answer.

## Auth-gated route

Redirect anonymous users **before** the page renders, with a server loader (never an `onMount` push, which shows the page for a moment). The file stands next to the page, `account.tsx`:

```ts title="src/routes/account.server.ts"
import { redirect } from '@pyreon/router'

export const serverLoader = async ({ request }: { request?: Request }) => {
  const user = await getUser(request) // your own function: reads the session cookie
  if (!user) redirect('/login')

  return { name: user.name } // only what the page shows: the browser gets it
}
```

It runs on the server, for the first page and for a click. This needs a server: a prerendered page is the same for everybody. `redirect()` is an HTTP redirect for the first page and a client navigation for a click.

- **For a whole section,** export `middleware` from its `_layout.tsx`: [signed cookie sessions](/docs/zero#signed-cookie-sessions-pyreonzerosession).
- **Without zero,** see [who is signed in](/docs/router#who-is-signed-in).

## Optimistic UI

Update the cache at once, and roll back when the request fails:

```tsx
import { useMutation, useQueryClient } from '@pyreon/query'

interface Post {
  id: string
  liked: boolean
}

function ToggleLike(props: { id: string }) {
  const queryClient = useQueryClient()
  const like = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/like/${props.id}`, { method: 'POST' })
      if (!res.ok) throw new Error(`The like was not saved: ${res.status}`)
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ['post', props.id] })
      const before = queryClient.getQueryData<Post>(['post', props.id])
      queryClient.setQueryData<Post>(['post', props.id], (post) => post && { ...post, liked: !post.liked })
      return { before }
    },
    onError: (_error, _variables, context) => queryClient.setQueryData(['post', props.id], context?.before),
    invalidates: [['post', props.id]],
  })

  return (
    <button aria-label="Like" onClick={() => like.mutate()}>
      ♥
    </button>
  )
}
```

`fetch` also resolves for a 500 answer, so `mutationFn` throws by itself. Without that line `onError` never runs.

## Infinite scroll

Pair `useInfiniteQuery` with the `useInfiniteScroll` hook:

```tsx
import { For } from '@pyreon/core'
import { useInfiniteScroll } from '@pyreon/hooks'
import { useInfiniteQuery } from '@pyreon/query'

function Feed() {
  const feed = useInfiniteQuery(() => ({
    queryKey: ['feed'],
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextCursor,
  }))
  const { ref } = useInfiniteScroll(() => void feed.fetchNextPage(), {
    pending: feed.isFetching,
    hasMore: () => feed.hasNextPage() && !feed.isError(), // no new try by itself after an error
  })

  return (
    <div ref={ref} style={{ overflowY: 'auto', height: '400px' }}>
      <For each={() => feed.data()?.pages.flatMap((page) => page.items) ?? []} by={(item) => item.id}>
        {(item) => <Row item={item} />}
      </For>
    </div>
  )
}
```

The `ref` goes on the element that scrolls. The hook puts its own marker at the end of it. The [Query page](/docs/query#infinite-scroll-with-intersection-observer) has the same list with a loading line and a button for the next try.

## Dark-mode toggle (persisted)

`PyreonUI` owns the mode; `useStorage` persists the choice across reloads, and `perUser: false` keeps it when a user signs out:

```tsx
import { PyreonUI } from '@pyreon/ui-core'
import { useStorage } from '@pyreon/storage'

function App() {
  const mode = useStorage<'light' | 'dark'>('mode', 'light', { perUser: false })
  return (
    <PyreonUI theme={theme} mode={mode}>
      <button onClick={() => mode.set(mode() === 'dark' ? 'light' : 'dark')}>
        {() => (mode() === 'dark' ? '🌙' : '☀️')}
      </button>
    </PyreonUI>
  )
}
```

## Debounced search

Wait until the visitor stops typing, then load. The key holds the term, so each term has its own cache entry:

```tsx
// @check
import { For } from '@pyreon/core'
import { useDebouncedValue } from '@pyreon/hooks'
import { keepPreviousData, useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'

interface Hit {
  id: string
  title: string
}

async function search(term: string): Promise<Hit[]> {
  const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`)
  if (!res.ok) throw new Error(`The search failed: ${res.status}`)
  return res.json()
}

function Search() {
  const text = signal('')
  const debounced = useDebouncedValue(text, 300)
  const hits = useQuery(() => {
    const term = debounced()
    return {
      queryKey: ['search', term],
      queryFn: () => search(term),
      enabled: term.length > 0,
      placeholderData: keepPreviousData, // the old hits stay until the new ones are there
    }
  })

  return (
    <>
      <input type="search" aria-label="Search" value={text} onInput={(e) => text.set(e.currentTarget.value)} />
      <ul>
        <For each={() => hits.data() ?? []} by={(hit) => hit.id}>
          {(hit) => <li>{hit.title}</li>}
        </For>
      </ul>
    </>
  )
}
```

## Persist any signal to localStorage

```tsx
// @check
import { useStorage } from '@pyreon/storage'

const draft = useStorage('draft', '')   // reads + writes localStorage, cross-tab synced
draft.set('hello')                       // persisted immediately
draft.remove()                           // clears the key
```

## Server-side form errors

Map a 422 response onto fields — errors show immediately (they don't wait for blur):

```tsx
import { useForm } from '@pyreon/form'

function SignUp() {
  const form = useForm({
    initialValues: { email: '', password: '' },
    onSubmit: async (values) => {
      const res = await fetch('/api/sign-up', { method: 'POST', body: JSON.stringify(values) })
      if (res.status === 422) {
        const { errors } = await res.json() // { email: 'Taken' }
        form.setErrors(errors)
      } else if (!res.ok) {
        throw new Error(`Sign-up failed: ${res.status}`) // is in form.error()
      }
    },
  })

  return <form onSubmit={form.handleSubmit}>{/* the fields */}</form>
}
```

## Polling / auto-refetch

Ask every two seconds, and stop when the job is done:

```tsx
// @check
import { useQuery } from '@pyreon/query'

interface Job {
  status: 'waiting' | 'running' | 'done'
}

async function loadJob(id: string): Promise<Job> {
  const res = await fetch(`/api/jobs/${id}`)
  if (!res.ok) throw new Error(`The job did not load: ${res.status}`)
  return res.json()
}

function JobStatus(props: { id: string }) {
  const job = useQuery(() => ({
    queryKey: ['job', props.id],
    queryFn: () => loadJob(props.id),
    refetchInterval: (query) => (query.state.data?.status === 'done' ? false : 2000),
  }))

  return <p>{job.data()?.status ?? 'loading'}</p>
}
```

A number instead of the function asks for as long as the component is on the page.

## Related

- [Data Fetching guide](/docs/guides/data-fetching) · [Forms guide](/docs/guides/forms)
- [Routing guide](/docs/guides/routing) · [Examples gallery](/docs/examples)
