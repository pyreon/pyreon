---
title: Quickstart
description: Create an app, add a page, load data and build it, in about ten minutes.
---

In the next ten minutes you create an app, add a page of your own, make it interactive, load data on the server and build the result. You need [Node.js](https://nodejs.org) 22 or newer.

## 1. Create the app

:::code-group

```bash [npm]
npm create @pyreon/zero@latest my-app -- --yes
cd my-app
npm install
npm run dev
```

```bash [bun]
bun create @pyreon/zero my-app --yes
cd my-app
bun install
bun run dev
```

```bash [pnpm]
pnpm create @pyreon/zero my-app --yes
cd my-app
pnpm install
pnpm dev
```

```bash [yarn]
yarn create @pyreon/zero my-app --yes
cd my-app
yarn install
yarn dev
```

:::

Open [http://localhost:3000](http://localhost:3000). You have an app with a few example pages, routing, server rendering and TypeScript.

Leave out `--yes` to choose the template, the features and the hosting yourself. There are templates for a blog, a dashboard and a monorepo too: [Create Zero](/docs/create-zero) lists every option.

## 2. Add a page

Every file in `src/routes` is a page. Create this one:

```tsx title="src/routes/books.tsx"
export default function Books() {
  return <h1>Books</h1>
}
```

Open [http://localhost:3000/books](http://localhost:3000/books). The file name is the address, and you did not have to register it anywhere.

To get there from the other pages, add a link to the navigation in `src/routes/_layout.tsx`, next to the ones that are there:

```tsx
<Link href="/books">Books</Link>
```

`_layout.tsx` wraps every page. It is the place for your header and footer.

## 3. Make it interactive

A value that changes lives in a **signal**. This counter runs on this page, so go ahead and click it:

<Example file="./examples/reactivity/signals-read-write-react" />

Only the number is updated, and nothing around it runs again. Now use a signal in your own page. Replace it with a small list and a search field:

```tsx title="src/routes/books.tsx"
import { For } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'

const books = [
  { id: 1, title: 'The Hobbit' },
  { id: 2, title: 'Dune' },
  { id: 3, title: 'Emma' },
]

export default function Books() {
  const search = signal('')
  const found = computed(() => books.filter((book) => book.title.toLowerCase().includes(search().toLowerCase())))

  return (
    <>
      <h1>Books</h1>
      <input
        type="search"
        aria-label="Search books"
        value={search()}
        onInput={(event) => search.set(event.currentTarget.value)}
      />
      <p>{found().length} found</p>
      <ul>
        <For each={found()} by={(book) => book.id}>
          {(book) => <li>{book.title}</li>}
        </For>
      </ul>
    </>
  )
}
```

Type in the field and the list follows.

- `signal('')` holds the text. `search()` reads it and `search.set(…)` changes it.
- `computed` is a value that is worked out from other signals.
- `For` renders a list. `by` tells it what identifies a row, so that only the rows that change are touched.

The function `Books` runs once. After that, Pyreon updates only the places that read a signal. This is the one idea to take with you, and the [tutorial](/docs/tutorial/01-signals) builds on it.

## 4. Load data on the server

Real data comes from a database or another service. Put that code in a file with the same name that ends in `.server.ts`. It runs only on the server, so it can use passwords and API keys, and none of it is sent to the browser.

```ts title="src/routes/books.server.ts"
export async function serverLoader() {
  // Ask your database here.
  return [
    { id: 1, title: 'The Hobbit' },
    { id: 2, title: 'Dune' },
    { id: 3, title: 'Emma' },
  ]
}
```

The page reads the result with `useLoaderData`:

```tsx title="src/routes/books.tsx"
import { For } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import { type LoaderData, useLoaderData } from '@pyreon/router'
import type { serverLoader } from './books.server'

export default function Books() {
  const books = useLoaderData<LoaderData<typeof serverLoader>>()
  const search = signal('')
  const found = computed(() => books().filter((book) => book.title.toLowerCase().includes(search().toLowerCase())))

  return (
    <>
      <h1>Books</h1>
      <input
        type="search"
        aria-label="Search books"
        value={search()}
        onInput={(event) => search.set(event.currentTarget.value)}
      />
      <p>{found().length} found</p>
      <ul>
        <For each={found()} by={(book) => book.id}>
          {(book) => <li>{book.title}</li>}
        </For>
      </ul>
    </>
  )
}
```

Only three lines changed: `books` now comes from the server, and it is read with `books()` like any other signal. The type follows from what `serverLoader` returns.

Reload the page and look at its source: the books are already in the HTML.

## 5. Choose how a page is rendered

Your app renders each page on the server when somebody asks for it. That fits pages whose data changes. A page that is the same for everybody can be rendered once, while the app is built. Add one line to it:

```tsx title="src/routes/about.tsx"
export const renderMode = 'ssg'
```

You can mix both in one app. To change the default for all pages, set `mode` in `vite.config.ts`. [SSR, SSG and ISR](/docs/guides/ssr-ssg-isr) helps you choose.

## 6. Build it

```bash
npm run build
npm run preview
```

`build` creates the version for production and `preview` runs it on your computer. When you are ready to publish, [Deployment](/docs/guides/deployment) has the steps for each host.

## Where to go next

- [Tutorial](/docs/tutorial/01-signals): signals, components and lists, one small step at a time.
- [Build an app in 30 minutes](/docs/build-an-app): a complete todo app.
- [Routing](/docs/guides/routing): pages with parameters, such as `/books/1`, and nested layouts.
- [Data fetching](/docs/guides/data-fetching): caching, refetching and saving changes.
- [Forms](/docs/guides/forms): fields, validation and sending.
- [Styling](/docs/guides/styling-theming): plain CSS, components with variants, and dark mode.
- [iOS and Android](/docs/multiplatform): one codebase for the web and both phones.

You already have a Vite project? [Add Pyreon to it](/docs/getting-started). You know another framework? Start with the guide for [React](/docs/migrating-from-react), [Vue](/docs/migrating-from-vue), [Solid](/docs/migrating-from-solid), [Svelte](/docs/migrating-from-svelte) or [Angular](/docs/migrating-from-angular).
