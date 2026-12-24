---
title: "Pyreon 0.60: one name for each thing, one search for each route, one call to sign out"
description: "Pyreon 0.60 gives every concept one name in every package, gives a route one typed search that the loader, the page and its URL signals share, brings query data from the server to the browser by itself, and clears everything of a user with one call. What is new, what it costs in bytes, and how to upgrade."
date: 2026-12-24
slug: pyreon-0-60
tags: [javascript, webdev, typescript, release]
cover: /blog/covers/pyreon-0-60.png
---

Is it still loading? In Pyreon 0.59 the answer depended on whom you asked. A form said `isSubmitting()`, the router said `loading()`, an i18n instance said `isLoading()`, `useFetch` said `isPending()` and an upload said `isUploading()`. Each name was fine on its own page of the docs. Together they were a small vocabulary test, taken again with every package.

In 0.60 all of them say `pending()`. What went wrong is in `error()`, and it is `undefined` when nothing did. A time in milliseconds ends in `Ms`. That is the spirit of the whole release: where Pyreon had two ways to say or do something, it now has one. It is a big one, with more than 300 changelog entries, and it changes names that your app uses. So it comes with a command that does most of the work:

```bash
npx @pyreon/cli@latest upgrade --to 0.60.1 --exact          # shows the plan and every file it would change
npx @pyreon/cli@latest upgrade --to 0.60.1 --exact --write  # does it
npm update                                                  # or bun install, pnpm install, yarn install
```

Run it **before** you install the new packages, because it reads the types of the old ones. The version has to be named; if a newer 0.60 is out when you read this, `npm view @pyreon/core version` prints it.

## One name for one thing

| What it says | In every package | It was, for example |
| --- | --- | --- |
| something is on its way | `pending()` | `isSubmitting`, `loading`, `isLoading`, `isUploading`, `busy` |
| what went wrong | `error()` | `submitError`, or `null` when nothing did |
| a time in milliseconds | `timeoutMs`, `delayMs`, `debounceMs` | `timeout`, `delay`, `debounce` |
| the end of an object | `dispose()` | `stop()`, `remove()`, `destroy()` |
| which item is which | `by` | `itemKey`, `keyFn` |
| light or dark | `colorMode` | `theme`, `ThemeMode`, `ChartThemeMode` |

`pyreon upgrade` renames them by type, not by text: a `timeout` of your own code or of another library stays as it is. What it cannot prove it lists with file and line. Names from a web standard stay too, such as `maxAge` of a cookie.

The same idea applies to components. There is one `<Link to>` for the router and for Zero, and one component for data that loads, `<Async>`.

## One search for each route

A list page keeps its filters in the address. In 0.60 the route says once which parameters it has, and everything else reads that:

```tsx
// src/routes/orders.tsx
import { For } from '@pyreon/core'
import { defineSearch, useLoaderData } from '@pyreon/router'
import type { LoaderData } from '@pyreon/router'
import { useUrlState } from '@pyreon/url-state'
import { s } from '@pyreon/validate'
import type { LoaderContext } from '@pyreon/zero'

type Order = { id: string; customer: string }

export const search = defineSearch(
  s.object({
    q: s.string().default(''),
    page: s.coerce.number().int().min(1).default(1),
  }),
)

export async function loader(ctx: LoaderContext<typeof search>) {
  const { q, page } = ctx.search // checked and typed: page is a number
  const res = await fetch(`https://api.example.com/orders?q=${encodeURIComponent(q)}&page=${page}`, { signal: ctx.signal })
  return (await res.json()) as Order[]
}

export default function Orders() {
  const orders = useLoaderData<LoaderData<typeof loader>>()
  const { q } = useUrlState(search, { resets: 'page', debounceMs: 300 })
  const { page } = useUrlState(search, { replace: false }) // Back goes to the page before

  return (
    <main>
      <input type="search" aria-label="Customer" value={q()} onInput={(e) => q.set(e.currentTarget.value)} />
      <ul>
        <For each={orders} by={(order) => order.id}>
          {(order) => <li>{order.customer}</li>}
        </For>
      </ul>
      <button type="button" onClick={() => page.set(page() + 1)}>Next page</button>
    </main>
  )
}
```

`q` and `page` are signals that live in the address bar. Write one, and the address changes and the loader runs. A write replaces the history entry, or adds one with `replace: false`, so that Back goes to the page before. They work on the server too: a request for `?page=3` renders page 3. A value the schema refuses counts as absent, so `?page=abc` is page 1, and a parameter the route does not know, such as `utm_source`, never loads the data again.

`defineSearch` takes a schema of `@pyreon/validate`, Zod, Valibot or any other library that implements Standard Schema.

## Data from the server arrives with the page

When a component reads a query while the server renders the page, the browser now starts with that data. There is no `dehydrate` script to write and no `hydrate` call. If you have them, delete them.

A server action can also name what it made out of date. The browser that called it fetches those queries again:

```ts
import { defineAction } from '@pyreon/zero/actions'
import { s } from '@pyreon/validate'
import { savePost } from './posts.server'

const PostInput = s.object({ title: s.string().min(1) })

export const createPost = defineAction(PostInput, async (input, ctx) => {
  const post = await savePost(input)
  ctx.invalidate(['posts'])
  return post
})
```

And the list on the page, with its four states in one place:

```tsx
import { Async, For } from '@pyreon/core'
import { useQuery } from '@pyreon/query'

type Post = { id: number; title: string }

export function PostList() {
  const posts = useQuery(() => ({
    queryKey: ['posts'],
    queryFn: async ({ signal }): Promise<Post[]> => (await fetch('/api/posts', { signal })).json(),
  }))

  return (
    <Async
      of={posts}
      pending={<p>Loading…</p>}
      error={() => <p role="alert">The posts did not load.</p>}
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
  )
}
```

The content is built once and updates in place. While a reload runs, or when it fails, the rows stay on the screen.

Query keys travel to the browser with the data, so put nothing private in one.

## Sign out, and everything is cleared

```ts
import { resetScope } from '@pyreon/reactivity'
import { router } from './router'

export async function signOut() {
  const res = await fetch('/api/logout', { method: 'POST' })
  if (!res.ok) throw new Error('The sign-out did not work. Please try again.')

  await resetScope('user')
  await router.replace('/login')
}
```

`resetScope('user')` clears stores, queries, loader data, permissions, stored values and toasts, and ends the requests that are still on their way. The other open tabs start over as well. There is no list to keep: each Pyreon package that holds something takes part. In a Zero app with a session you do not even call it, because the end of the session does.

What everyone at the browser shares gets a mark, `useStorage('sidebar', 'open', { perUser: false })`. The [guide to signing out](https://pyreon.dev/docs/guides/signing-out) has the rest.

## A Zero server with good defaults

- **Security headers and compression are on**, for pages, API routes, redirects and static files. `zero({ security, compression })` changes each one.
- **Status codes say what happened.** A page that a guard refuses answers 403, an address without a route answers 404, and a guard that throws `notFound()` shows your own not-found page.
- **A static build fails when a page is missing**, after it has written all the others and printed every error. Your CI job stops before the deploy.
- **There is one page cache**, and you empty it where you change the data: `server.revalidateNow('/pricing')`, `server.revalidateTag('posts')`.
- **Base paths and CDNs work** for optimized images, favicons, fonts and canonical URLs.
- **`renderToStream` returns bytes**, so `new Response(renderToStream(<App />))` works in Node, Bun, Deno and on the edge. A streamed page keeps its styles, and a late `<Suspense>` may stand in a table, a list or an `<svg>`.

## React and Preact code behaves as you know it

`@pyreon/react-compat` and `@pyreon/preact-compat` run React and Preact code on Pyreon. When a parent renders again, its children now stay: their state, their DOM nodes, the focus and the text somebody is typing. Class components work, `import React from 'react'` works, and with it zustand, Jotai, SWR and React Hook Form.

The Vue, Solid and Svelte layers came closer to their originals as well. In those three, a render of the parent still makes the DOM of its child components again, as in 0.59.

Pyreon's own hooks work in the components of all five layers. Those of `@pyreon/hooks`, `useSubscription()` and `useSSE()` last as long as the component calls them: a debounced save survives the next key press, and a connection stays open. `onMount()`, `effect()`, `useHead()` and `useQuery()` begin and end with each run of the component's body.

## Smaller things we like

- An error in one text on the page no longer reaches the code that wrote the signal. `count.set(1)` returns, everything else updates, and the error goes to your error handler.
- `<Show when={signedIn}>` runs before what is inside it, so `{user().name}` in there is never asked for a user who has just left.
- `pyreon doctor diagnose "<message>"` explains a Pyreon error in the terminal: the cause, the fix and an example.
- The new lint rule `pyreon/no-uncalled-hook-accessor` finds `!user` where you meant `!user()`, and its fix writes the call.
- On iOS and Android (experimental), a list of functions can be called in a loop, and an app can pass on elements from its own `./ui` file.

## What it costs

This release makes apps larger. These are small production builds, gzipped:

| | 0.59.1 | 0.60.1 |
| --- | ---: | ---: |
| an app that mounts | 14,665 B | 16,447 B |
| an app that hydrates | 20,564 B | 22,930 B |
| a small Zero app, what its first page loads | 34,002 B | 37,720 B |
| a counter in React mode | 15,731 B | 24,733 B |
| a counter in Preact mode | 15,919 B | 24,313 B |
| a counter in Vue mode | 16,404 B | 20,088 B |
| a counter in Solid mode | 16,746 B | 20,418 B |
| a counter in Svelte mode | 16,845 B | 20,331 B |

The table app of our [benchmark](https://pyreon.dev/docs/benchmarks) grows from 19.7 to 21.7 KB. React and Preact apps grow most, because keeping components and elements in place takes code. An app that signs users out is about 8 KB larger than one that does not; the build leaves that code out of apps that do not need it.

Rendering a page on the server takes up to about 7% longer than in 0.59.1 on our test pages, and one page of layouts is over 20% faster.

We think the behaviour is worth it, and we are not happy with the size.

## Not done

- In React and Preact apps, a component inside `Element` or `Text` of `@pyreon/elements` still loses its state when the parent renders again.
- New projects stay on TypeScript 6, because version 7 does not export the parser that our compiler and linter call. `@pyreon/cli` and `@pyreon/typescript` can be installed next to version 7.
- `emacs: true` of `@pyreon/code` has no effect for now, and says so in development.
- iOS and Android stay experimental.

## Before you upgrade

The [upgrade guide](https://pyreon.dev/docs/upgrading-to-v1#upgrading-from-0591-to-060) names every change and who has to act. Most apps should look at these:

1. **Upgrade all `@pyreon/*` packages together.** With npm, run `npm update` after `pyreon upgrade --write`.
2. **`Invalid Version` from npm:** if `npm ci` or `npm install` stops with it after an install from 24 December, update to 0.60.1 with the commands above. A lockfile written while 0.60.0 was still being published can be incomplete. Bun and pnpm do not stop, but build more slowly until the same update.
3. **Your pages in a frame, forms that post to another origin, camera or location in an embedded page:** the new security headers need a setting for each. The guide has a table.
4. **Settings that everyone at the browser shares** need `perUser: false` in an app with a Zero session, or a sign-out resets them.
5. **A middleware returns a `Response` or nothing.** `(ctx) => (ctx.locals.lang = 'en')` returns a value, so write it with braces.
6. **Monitors and tests** that expect 200 for a refused page or an unknown address see 403 and 404 now.
7. **`rateLimitMiddleware` takes `windowMs`,** in milliseconds. It was `window`, in seconds.
8. **CI:** `pyreon upgrade` exits with 1 or 2 when something is left to do.

Then run your type checker. It finds most of what is left.

## Try it

```bash
npm create @pyreon/zero@latest
```

The release is on [GitHub](https://github.com/pyreon/pyreon/releases/tag/v0.60.1), and the details are in the `CHANGELOG.md` of each package. If your upgrade does not go as described here, [open an issue](https://github.com/pyreon/pyreon/issues) and tell us.
