---
title: "Type-safe routing: typed params, loaders and guards, and where the types stop"
description: "How typed route params, loader data and search params work, which parts TypeScript checks and which it only assumes, and the runtime checks that close the gap."
date: 2026-12-21
slug: type-safe-routing-params-loaders-guards
tags: [typescript, routing, javascript, webdev]
cover: /blog/covers/type-safe-routing-params-loaders-guards.png
---

A type-safe router gets its types from three places: the param names come from the path string (`/posts/:id` gives `{ id: string }`), the data type comes from the loader's return type, and link targets are checked against a list of registered routes. What no type can check is the URL itself. A user can type `/posts/banana`, edit `?page=-3` or keep an old bookmark, so every value that comes from the URL is a string until your code has parsed it. Type-safe routing is the types plus a parser at each place where the URL enters.

## How do typed params work?

TypeScript's template literal types can read a path string. Pyreon's `ExtractParams` does it with a few conditional types:

```ts
import type { ExtractParams } from '@pyreon/router'

type A = ExtractParams<'/posts/:id'> //            { id: string }
type B = ExtractParams<'/files/:path*'> //         { path: string }
type C = ExtractParams<'/user/:id?'> //            { id?: string | undefined }
```

TanStack Router infers these types from its route tree; React Router 7 and SvelteKit generate type files from your route files. Either way the names are checked, and every value is still a `string`.

## What the compiler checks, and what it assumes

| Piece | Checked at compile time | Assumed, so check at runtime |
| --- | --- | --- |
| Param names | Yes, from the path string | |
| Param values | | Always strings; `/posts/banana` matches `/posts/:id` |
| Loader data type | Yes, with `LoaderData<typeof loader>` | The JSON your API returns |
| Search params | | Anything the user typed after `?` |
| `useRoute<'/posts/:id'>()` | | That this component is mounted on that path |
| Link targets | Yes, once routes are registered | |
| Guards | Return type only | Whether the server HTML is protected |

## A complete typed route setup

A list page, a detail page, typed loader data, parsed search params and a 404 for bad ids:

```tsx
import { For } from '@pyreon/core'
import {
  createRouter,
  notFound,
  RouterLink,
  RouterProvider,
  RouterView,
  useLoaderData,
  useValidatedSearch,
} from '@pyreon/router'
import type { LoaderContext, LoaderData } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'

type Post = { id: number; title: string; body: string }

type PostsSearch = { page: number; sort: 'newest' | 'oldest' }

function parsePostsSearch(raw: Record<string, string>): PostsSearch {
  const page = Number(raw.page)
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    sort: raw.sort === 'oldest' ? 'oldest' : 'newest',
  }
}

async function postsLoader({ query, signal }: LoaderContext) {
  const { page, sort } = parsePostsSearch(query)
  const res = await fetch(`/api/posts?page=${page}&sort=${sort}`, { signal })
  if (!res.ok) throw new Error(`Posts: HTTP ${res.status}`)
  return (await res.json()) as Post[]
}

async function postLoader({ params, signal }: LoaderContext) {
  const id = Number(params.id) // a param is always a string, whatever the URL says
  if (!Number.isInteger(id) || id < 1) throw notFound()
  const res = await fetch(`/api/posts/${id}`, { signal })
  if (res.status === 404) throw notFound()
  if (!res.ok) throw new Error(`Post ${id}: HTTP ${res.status}`)
  return (await res.json()) as Post
}

function Shell() {
  return (
    <main>
      <RouterView />
    </main>
  )
}

function NotFoundPage() {
  return <h1>Not found</h1>
}

function PostsPage() {
  const posts = useLoaderData<LoaderData<typeof postsLoader>>()
  const search = useValidatedSearch<PostsSearch>()
  return (
    <section>
      <p>
        Page {search().page}, {search().sort} first
      </p>
      <ul>
        <For each={posts()} by={(p) => p.id}>
          {(p) => (
            <li>
              <RouterLink to={`/posts/${p.id}`}>{p.title}</RouterLink>
            </li>
          )}
        </For>
      </ul>
      <RouterLink to={`/posts?page=${search().page + 1}&sort=${search().sort}`}>Next page</RouterLink>
    </section>
  )
}

function PostPage() {
  const post = useLoaderData<LoaderData<typeof postLoader>>()
  return (
    <article>
      <h1>{post().title}</h1>
      <p>{post().body}</p>
    </article>
  )
}

const router = createRouter({
  mode: 'history',
  routes: [
    {
      path: '/',
      component: Shell,
      notFoundComponent: NotFoundPage, // unmatched URLs and notFound() from a loader
      children: [
        {
          path: 'posts',
          component: PostsPage,
          validateSearch: parsePostsSearch,
          loader: postsLoader,
          // The default cache key is path + params; this loader also reads the query.
          loaderKey: ({ query }) => {
            const { page, sort } = parsePostsSearch(query)
            return `posts:${page}:${sort}`
          },
        },
        { path: 'posts/:id', component: PostPage, loader: postLoader },
      ],
    },
  ],
})

mount(
  <RouterProvider router={router}>
    <RouterView />
  </RouterProvider>,
  document.getElementById('app')!,
)
```

Four decisions in it carry over to any router.

**Parse params where they enter.** `postLoader` throws `notFound()` for any id that is not a positive integer. Without it, `/posts/banana` sends `NaN` to your API and the user gets an error page; with it, the router renders the nearest `notFoundComponent` and a server render answers 404.

**Derive the data type from the loader.** `LoaderData<typeof postLoader>` unwraps the loader's return type, so changing what the loader returns breaks the build of every page that reads it. A hand-written `useLoaderData<Post>()` drifts silently.

**Parse search params once.** `validateSearch` runs `parsePostsSearch` on every navigation and `useValidatedSearch` reads the result. The loader runs the same function on the raw query, so a bad `?page=-3` becomes page 1 everywhere. You can pass a Zod schema's `.parse`, or `(raw) => v.parse(schema, raw)` with Valibot, instead of a hand-written function.

**Key the loader on what it reads.** This one has a symptom worth knowing.

## Why does my list show the same data on page 2?

**Symptom:** you click "Next page", the URL and the page number change, and the list shows the same posts.

Pyreon's router caches loader results by route path and params, for five minutes by default. A query-only navigation from `?page=1` to `?page=2` has the same path and params, so the router serves the cached page 1. Any loader that reads `query` needs a `loaderKey` that includes what it reads, as above. A new key runs the loader again and remounts the page. (`gcTime: 0` turns the cache off for a route instead.)

In any framework that caches route data, find out its cache key before a loader reads the query.

## Is `useRoute<'/posts/:id'>()` checked?

No. The type argument is a claim. Nothing ties the component to the route it is mounted on:

```tsx
import { useRoute } from '@pyreon/router'

// Mounted on /team/:teamId by mistake. This compiles.
function Member() {
  const route = useRoute<'/members/:memberId'>()
  return <p>Member {route().params.memberId}</p> // undefined at runtime
}
```

**Symptom:** the page renders "Member" with nothing after it. A misspelled `params.memberID` compiles too, because the return type allows any key. Read params in the loader, which belongs to the route that runs it, or share one path constant between the route record and the component.

Related: `useParams()` is a snapshot. Pages are remounted when their params change, but a header outside `<RouterView>` is not; read `useRoute()().params` inside JSX there.

## How do I make links type-safe?

Register your routes, and `<RouterLink to>` rejects a misspelled internal path while still accepting dynamic strings and external URLs:

```ts
declare module '@pyreon/router' {
  interface RegisteredRoutes {
    '/posts': Record<string, never>
    '/posts/:id': { id: string }
  }
}
```

`/posts/42` matches `/posts/:id`; `/post/42` is a compile error. The check compares paths, so if a link with a query string is rejected after you register routes, build it into a variable typed `string`, which is accepted as dynamic. In a `@pyreon/zero` app, `zero({ typedRoutes: true })` generates this registry from your route files for zero's `<Link href>`.

## Can a guard protect a page?

A guard returns `true` or nothing to allow, `false` to cancel, or a path to redirect. Guards also run on the server for the first request, but each can only enforce what its environment can see:

```ts
import { isServer } from '@pyreon/reactivity'

const guard = (to: { path: string }) => {
  if (!to.path.startsWith('/admin')) return true
  if (isServer) return true // the server loader decides there
  return localStorage.getItem('role') === 'admin' ? true : '/login'
}
```

**Symptom of relying on it alone:** logged out, view-source on `/admin` shows the admin markup. A guard that reads `localStorage` cannot know the visitor on the server: written with `isServer || …` so the server can render, it lets the server send the page to everyone and enforces the guard only once the client runs it. (A guard that throws on the server fails closed: the request answers 500.) Use guards for navigation UX. Protect data in a loader that runs on the server and throws `redirect()`. In zero, a `.server.ts` file next to the route never ships to the client and receives the request on every navigation:

```ts
// src/routes/admin.server.ts
import { redirect } from '@pyreon/router'
import type { LoaderContext } from '@pyreon/router'

export async function serverLoader({ request }: LoaderContext) {
  const sid = /(?:^|;\s*)sid=([^;]+)/.exec(request?.headers.get('cookie') ?? '')?.[1]
  // Look the session up in your own session service.
  const res = sid ? await fetch(`http://127.0.0.1:4000/sessions/${encodeURIComponent(sid)}`) : null
  const session = res?.ok ? ((await res.json()) as { name: string; role: string }) : null
  if (session?.role !== 'admin') throw redirect('/login', 307)
  return { name: session.name }
}
```

On a server render this is an HTTP redirect before any HTML is written.

## Checklist

- [ ] Every param is parsed in the loader, and a bad value throws `notFound()`.
- [ ] Pages read loader data as `LoaderData<typeof loader>`, never a hand-written type.
- [ ] Search params go through one parser, shared by the route and its loader.
- [ ] A loader that reads the query has a `loaderKey` that includes it.
- [ ] Path strings live in one place; `useRoute<'…'>()` is treated as a claim.
- [ ] Routes are registered, so a misspelled link fails to compile.
- [ ] Protected data is gated in a server loader; guards only shape navigation.

Everything here is on the [router docs page](https://pyreon.dev/docs/router), and server loaders are on the [zero page](https://pyreon.dev/docs/zero). If your routes render on the server, [SSR vs SSG vs ISR vs SPA](https://pyreon.dev/blog/ssr-vs-ssg-vs-isr-vs-spa) covers choosing a mode per route. To start with typed routes on: `npm create @pyreon/zero@latest`.
