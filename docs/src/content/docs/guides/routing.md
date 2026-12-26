---
title: "Client-Side Routing"
description: "Build an app with several pages: links, a page for every item, a search in the address, data, and a page behind a login."
---

`@pyreon/router` gives every page of your app its own address. It loads the data a page needs, then swaps only the part of the screen that changed.

This guide builds a small book shop: a list with a search, a page for every book, and an account page behind a login. Every file is here, so you can copy them in order or read only the part you need.

:::tip[Using Zero?]
In an app made with [`@pyreon/zero`](/docs/zero), a file in `src/routes` is a page and the router is already set up. Links, params, search and `useLoaderData()` work the same way there. See [the same app in Zero](#the-same-app-in-zero).
:::

## The map of your app

Start in a Vite project with Pyreon ([set one up](/docs/getting-started)) and add the router:

```bash
npm install @pyreon/router
```

One file lists all pages:

```tsx title="src/router.tsx"
import { createRouter, lazy, notFound, queryReadKeys } from '@pyreon/router'
import { getBook, getBooks } from './books'
import { Layout, NotFound } from './Layout'
import { Account } from './pages/Account'
import { BookList } from './pages/BookList'
import { Login } from './pages/Login'
import { user } from './session'

export const router = createRouter({
  mode: 'history',
  loaderKeys: queryReadKeys(),
  onError: (error) => {
    console.error(error)
  },
  routes: [
    {
      path: '/',
      component: Layout,
      notFoundComponent: NotFound,
      children: [
        { path: '/', component: BookList, loader: getBooks },
        {
          path: '/books/:id',
          component: lazy(() => import('./pages/BookPage')),
          loader: async ({ params }) => (await getBook(params.id)) ?? notFound(),
          errorComponent: () => <p>This book could not be loaded. Please try again.</p>,
        },
        { path: '/login', component: Login },
        { path: '/account', component: Account, beforeEnter: () => user() !== null || '/login' },
      ],
    },
  ],
})
```

- **`children`** are the pages. They appear inside `Layout`, which stays on the screen while you move between them.
- **`:id`** stands for any text, so `/books/dune` and `/books/emma` use the same page.
- **`loader`** gets the data before the page shows.
- **`lazy`** puts a page into its own file, which the browser downloads when it is needed.
- **`beforeEnter`** decides who may open a page.
- **`mode: 'history'`** gives you addresses like `/books/dune`. Your host then has to answer every address with `index.html`. Vite's dev server does that already. Without `mode`, addresses look like `/#/books/dune` and work on any host.
- **`queryReadKeys()`** runs a loader again only when a search value changes that the loader reads.
- **`onError`** is called when a loader fails. The router itself logs nothing, so set it from the start. In production, send the error to your error tracker here.

## Start the app

```tsx title="src/App.tsx"
import { RouterProvider, RouterView } from '@pyreon/router'
import { router } from './router'

export function App() {
  return (
    <RouterProvider router={router}>
      <RouterView />
    </RouterProvider>
  )
}
```

```tsx title="src/main.tsx"
import { mount } from '@pyreon/runtime-dom'
import { App } from './App'
import { router } from './router'

// Load the data of the first page, then show it
await router.replace(location.pathname + location.search + location.hash)

mount(<App />, document.getElementById('app')!)
```

`RouterView` shows the page for the current address. The `router.replace` line is there for the first page: the router runs a loader on every navigation, and this makes opening the app one of them ([#5466](https://github.com/pyreon/pyreon/issues/5466)). In Zero you don't need it.

## The frame around every page

```tsx title="src/Layout.tsx"
import { Link, RouterView, useTransition } from '@pyreon/router'

export function Layout() {
  const loading = useTransition()

  return (
    <>
      <nav>
        <Link to="/">Books</Link>
        <Link to="/account">Account</Link>
      </nav>
      <progress hidden={!loading()} aria-label="Loading the page" />
      <main>
        <RouterView />
      </main>
    </>
  )
}

export function NotFound() {
  return (
    <>
      <h1>Page not found</h1>
      <Link to="/">Back to all books</Link>
    </>
  )
}
```

The second `RouterView` is the place where the child pages appear.

`Link` is a normal link that changes the page without reloading the app. It marks the current page with `aria-current="page"`, so you can style it: `nav a[aria-current='page'] { font-weight: bold }`.

While the next page loads its data, the current page stays where it is. `useTransition()` tells you that something is on its way, and here it shows the progress bar. The code of a `lazy` page loads after the data, on the first visit only. A `loading` component can [fill its place](#navigate-from-your-code) for that time.

## Data for a page

These functions stand in for your API:

```ts title="src/books.ts"
export interface Book {
  id: string
  title: string
  author: string
}

const books: Book[] = [
  { id: 'dune', title: 'Dune', author: 'Frank Herbert' },
  { id: 'emma', title: 'Emma', author: 'Jane Austen' },
  { id: 'kindred', title: 'Kindred', author: 'Octavia E. Butler' },
]

export async function getBooks(): Promise<Book[]> {
  return books
}

export async function getBook(id: string): Promise<Book | undefined> {
  return books.find((book) => book.id === id)
}
```

The page for one book reads what its `loader` returned:

```tsx title="src/pages/BookPage.tsx"
import { useLoaderData } from '@pyreon/router'
import type { Book } from '../books'

export default function BookPage() {
  const book = useLoaderData<Book>()

  return (
    <>
      <h1>{book().title}</h1>
      <p>by {book().author}</p>
    </>
  )
}
```

`useLoaderData()` gives you a function. Call it inside the JSX, as above, and the page follows new data.

When a book does not exist, `notFound()` in the loader shows the not-found page, inside the same frame. When the loader fails, `errorComponent` shows and `onError` gets the error.

With a real API, pass the `signal` along. It stops the request when the visitor has already moved on:

```ts
loader: async ({ params, signal }) => {
  const res = await fetch(`/api/books/${params.id}`, { signal })

  if (res.status === 404) notFound()
  if (!res.ok) throw new Error(`HTTP ${res.status}`)

  return res.json()
}
```

## A search in the address

Keep a search or a filter in the address, and people can bookmark it, share it and reload it. `useUrlState` from [`@pyreon/url-state`](/docs/url-state) is a signal that lives there:

```bash
npm install @pyreon/url-state
```

```tsx title="src/pages/BookList.tsx"
import { For } from '@pyreon/core'
import { Link, useLoaderData } from '@pyreon/router'
import { useUrlState } from '@pyreon/url-state'
import type { Book } from '../books'

export function BookList() {
  const books = useLoaderData<Book[]>()
  const search = useUrlState('q', '')

  const found = () => {
    const q = search().toLowerCase()

    return books().filter((book) => book.title.toLowerCase().includes(q))
  }

  return (
    <>
      <h1>Books</h1>
      <input
        type="search"
        aria-label="Search books"
        value={search()}
        onInput={(event) => search.set(event.currentTarget.value)}
      />
      <ul>
        <For each={found} by={(book) => book.id}>
          {(book) => (
            <li>
              <Link to={`/books/${book.id}`}>{book.title}</Link>
            </li>
          )}
        </For>
      </ul>
    </>
  )
}
```

Type "em" and the address becomes `/?q=em`. The input keeps its focus, the list is not loaded again, and the Back button does not step through every letter.

When the loader or the server reads the address too, give the route a [`search`](/docs/router#search). It checks the address once, and `page` is a number everywhere: in the loader, in the page and in `useUrlState(search)`.

## A page behind a login

A signal remembers who is signed in:

```ts title="src/session.ts"
import { signal } from '@pyreon/reactivity'

export const user = signal<string | null>(null)
```

```tsx title="src/pages/Account.tsx"
import { user } from '../session'

export function Account() {
  return <h1>Hello, {user()}!</h1>
}
```

```tsx title="src/pages/Login.tsx"
import { useNavigate } from '@pyreon/router'
import { user } from '../session'

export function Login() {
  const navigate = useNavigate()

  const signIn = () => {
    user.set('Ada') // in your app: after your server has checked the password
    navigate('/account')
  }

  return (
    <>
      <h1>Please sign in</h1>
      <button type="button" onClick={signIn}>
        Sign in as Ada
      </button>
    </>
  )
}
```

The guard in `src/router.tsx` answers one question before the page opens: `true` lets the visitor in, a path sends them somewhere else.

```ts
beforeEnter: () => user() !== null || '/login'
```

To protect several pages, put them into the `children` of one route and give that route the guard.

A sign-out button clears the user's data before it navigates: see [Signing out](/docs/guides/signing-out).

:::warning[Check the user on the server too]
A guard decides what the browser shows. Your app's files are public, so every API that returns private data has to check the user itself.
:::

## Navigate from your code

`useNavigate()` works in any component below `RouterProvider`. In other files, import the router:

```ts
import { router } from './router'

await router.push('/books/dune') // adds a step to the browser's history
await router.replace('/login') // replaces the current step
router.back()
```

After `await router.push(…)` the address is new and the data is loaded. On the first visit to a `lazy` page its code still has to load. Until then its place is empty, unless you pass a `loading` component: `lazy(() => import('./pages/BookPage'), { loading: Spinner })`.

Navigate in an event handler or a guard, never directly in the body of a component. To send visitors somewhere else when they open a page, use `beforeEnter`, or `redirect('/login')` in the loader. Both decide before anything shows.

## The same app in Zero

With [`@pyreon/zero`](/docs/zero) you write the pages and leave out `router.tsx`, `App.tsx` and `main.tsx`:

| In this guide                       | In a Zero app                                                     |
| ----------------------------------- | ----------------------------------------------------------------- |
| `path: '/'` with `BookList`         | `src/routes/index.tsx`, the component as the default export       |
| `path: '/books/:id'`                | `src/routes/books/[id].tsx`                                       |
| `Layout`                            | `export function layout()` in `src/routes/_layout.tsx`            |
| `NotFound`                          | `src/routes/_404.tsx`                                             |
| `loader` on the route               | `export const loader` in the page's file                          |
| `beforeEnter` on the route          | `export const guard` in the page's file                           |
| `lazy(() => import(…))`             | Automatic                                                         |

Zero also renders the pages on the server, if you want that. See [Choosing SSR, SSG or ISR](/docs/guides/ssr-ssg-isr).

The login needs a different place there. A server works for many visitors at once, and they would all share a signal at the top of `session.ts`. Read the user from the request instead: see [Sessions](/docs/zero#signed-cookie-sessions-pyreonzerosession).

## Related

- [The router page](/docs/router) covers everything else: aliases, scroll position, blocking a navigation, view transitions, tabs.
- [Load and change data](/docs/guides/data-fetching) helps you choose between a loader and `useQuery`.
- [Router reference](/docs/reference/router) lists every export.
