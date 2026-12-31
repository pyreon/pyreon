---
title: "Pyreon 0.62: when your code runs, the page is there"
description: "In Pyreon 0.62 a component can focus and measure in onMount, a page and its data arrive together, one fallback answers for everything that fails, and one command upgrades a whole workspace. What changed, and how to upgrade."
date: 2026-12-31
slug: pyreon-0-62
tags: [javascript, webdev, typescript, release]
cover: /blog/covers/pyreon-0-62.png
---

Somebody clicks the magnifier in your header. A search field opens, and the cursor should be in it, so that they can type at once.

```tsx
import { createRef, onMount, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function SearchField() {
  const input = createRef<HTMLInputElement>()

  onMount(() => {
    input.current?.focus()
  })

  return <input ref={input} type="search" aria-label="Search" />
}

export function Header() {
  const isOpen = signal(false)

  return (
    <header>
      <button type="button" onClick={() => isOpen.set(true)}>Search</button>
      <Show when={() => isOpen()}>
        <div class="search-panel">
          <SearchField />
        </div>
      </Show>
    </header>
  )
}
```

In 0.61 the field opened, and the cursor was not in it. The input existed when `onMount` ran, but nobody had put it into the page yet, and an element that is not in the page cannot take the focus. You had to know that, and wait with a `queueMicrotask`. In 0.62 the cursor is where you want it, with exactly this code.

[Pyreon 0.61](/blog/pyreon-0-61) was about a page that does what your code says. This release is about the moment your code runs: what you need is there by then.

## `onMount` runs when the content is in the page

First all components of the new content are set up, then the content goes into the page, then the hooks run, children before their parents. So an element has its size, too:

```tsx
import { createRef, onMount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

export function Panel() {
  const box = createRef<HTMLDivElement>()
  const width = signal(0)

  onMount(() => {
    width.set(box.current!.getBoundingClientRect().width)
  })

  return <div ref={box}>This panel is {width()} pixels wide.</div>
}
```

It is the same rule everywhere: for the first page, for a page that came from the server, for a row that is added to a list, and for a component whose code loads later. Inside `<Suspense>` the hooks wait until the content is shown. And content that is taken away before it was ever shown gets no `onMount`, because there is nothing to focus or to measure.

This change may need you, so it comes again below.

## A page and its data arrive together

Your app loads the code of a page when somebody goes there. In 0.61 a click first loaded the data, then changed the address, and then left the place of the page empty until the code was there. On a slow connection people looked at nothing.

Now the code loads beside the data, and the page they are on stays until both are there. The address, the title and the page change in one step. We tried it with data that takes 100 ms and code that takes 600: in 0.61 the place was empty from 100 ms on, and the page came after 700. In 0.62 nothing is empty, and it comes after 600.

```tsx
import { createRouter, lazy } from '@pyreon/router'
import { Orders } from './orders'
import { loadOrder } from './api'

export const router = createRouter({
  routes: [
    { path: '/', component: Orders },
    {
      path: '/orders/:id',
      component: lazy(() => import('./order-page')),
      loader: ({ params }) => loadOrder(params.id!),
    },
  ],
})
```

There is nothing to switch on. In a layout, `useTransition()` is `true` until the new page is there, which is all a thin progress bar needs. If you would rather show something in the page's place at once, give `lazy()` a `loading` component.

And when the code does not come, because the train is in a tunnel, the page says so: the route shows its error component, which gets a `reset()` that tries again.

## Pages that share something

Three settings pages need the same error page, or the same loader. In 0.61 you wrote a component around them that held nothing but a `<RouterView />`. Now you leave it out:

```tsx
import type { RouteRecord } from '@pyreon/router'
import { Billing, Profile, SettingsError, Team } from './settings'

export const settings: RouteRecord = {
  path: '/settings',
  meta: { title: 'Settings' },
  errorComponent: SettingsError,
  children: [
    { path: 'profile', component: Profile },
    { path: 'team', component: Team },
    { path: 'billing', component: Billing },
  ],
}
```

What stands on the group counts for every page in it, and no element is added. `/settings` itself is no page, until you give it a child with an empty `path`.

## One answer for everything that fails

An `<ErrorBoundary>` shows something else in place of a part of the page that failed. Until now it did so only while that part was created. This total is fine at first:

```tsx
import { ErrorBoundary } from '@pyreon/core'

const money = (amount: number, currency: string) =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).format(amount)

export function OrderTotal(props: { amount: number; currency: string }) {
  return (
    <ErrorBoundary fallback={() => <p>We cannot show the total right now.</p>}>
      <p>{money(props.amount, props.currency)}</p>
    </ErrorBoundary>
  )
}
```

Then an update comes in with an empty currency, and `Intl` throws. In 0.61 the old total stayed on the page as if nothing had happened, and only your error handler heard of it. In 0.62 people read that there is no total right now.

It is the same for an attribute, a list, a `computed`, an `effect` of a component and `onMount`, and for the `errorComponent` of a route. When several parts fail in one update, people see one message. An error in an event handler is still yours to catch.

A request can give its error to the same boundary, with `throwOnError`:

```tsx
import { ErrorBoundary } from '@pyreon/core'
import { useQuery } from '@pyreon/query'

type Order = { id: string; total: string }

async function fetchOrders(): Promise<Order[]> {
  const response = await fetch('/api/orders')
  if (!response.ok) throw new Error(`The server answered ${response.status}`)

  return response.json()
}

function OrderCount() {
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
    <OrderCount />
  </ErrorBoundary>
)
```

The button builds this part again, and that loads the orders again. The option was in our types before, and it did nothing, which is worse than not having it. Now it works in `useQuery`, `useInfiniteQuery`, `useQueries` and `useMutation`, and it can be a function: with `(_error, query) => query.state.data === undefined`, a reload that fails leaves the old orders on the page.

## What people typed before your script arrived

On a slow connection a page from the server can be filled in before your JavaScript is there. Until now hydration put a field with a `value` from your app back to that value, and the text was gone. In 0.62 the field keeps what somebody typed, ticked or chose, and your app hears of it through its own `onInput` and `onChange`. A compiled app has nothing to add. Only an app that hydrates and has a form field carries the code, about 0.5 KB, gzipped. In React, Preact, Vue, Solid and Svelte mode, every app that hydrates has it.

## Pyreon hooks in an app from React

If you brought your app over from React or Preact, its components run again with every state change, as they always did. A Pyreon hook in such a component started over each time: a form lost what was typed, and a component that read `data()` of a `useQuery` asked the server again and again. Now these hooks last as long as their component, as the hooks of React do. If you have such an app, update.

## Your `.env` files, on the server too

`zero dev`, `zero build` and `zero preview` give the values of your `.env` files to the code that runs on the server. `process.env.DATABASE_URL` is there in a loader or an API route, without a line in your `vite.config.ts`. A variable of your shell wins, and a deployed server has what its host sets.

## A styled select keeps its value

A country field, with the countries from your server:

```tsx
import { For } from '@pyreon/core'
import { styled } from '@pyreon/styler'

const Select = styled('select')`
  padding: 0.5rem;
`

type Country = { code: string; name: string }

export function CountryField(props: { countries: Country[]; value: string }) {
  return (
    <label>
      Country
      <Select value={props.value}>
        <For each={props.countries} by={(country) => country.code}>
          {(country) => <option value={country.code}>{country.name}</option>}
        </For>
      </Select>
    </label>
  )
}
```

The saved value is there first, and the list comes a moment later. A plain `<select>` waited for its option. A select made from the name of its tag, like this one, showed the first country instead. Now it waits too, and so does a component with `tag="select"`. A styled range keeps its value in the same way when its `max` comes later.

## One command for a whole workspace

If your packages say `"@pyreon/core": "catalog:"`, run the upgrade once, in the root:

```bash
npx @pyreon/cli@latest upgrade --to 0.62.0          # shows the plan
npx @pyreon/cli@latest upgrade --to 0.62.0 --write  # does it
```

It raises the versions in the catalog of Bun or pnpm, leaves your comments and quotes alone, and migrates the code of every package from the version that package is on. The list of what is left for you became shorter, too: one place to rename is one line, not one line for each of the 187 places that use it.

## The search of an address has one form

In 0.60 a route got a typed search, made with `defineSearch`. `useUrlState` takes the same thing now:

```ts
import { defineSearch } from '@pyreon/router'
import { useUrlState } from '@pyreon/url-state'
import { z } from 'zod'

export const search = defineSearch(
  z.object({ q: z.string().default(''), page: z.coerce.number().default(1) }),
)

export function useOrderFilters() {
  return useUrlState(search)
}
```

A schema without `defineSearch` around it is a type error, so TypeScript finds every place for you. In an app without a router, `defineSearch` comes from `@pyreon/url-state`.

## Smaller things that got better

- **Styles from the first paint.** A page built with Zero links the stylesheets of its layouts, its route and its islands, so it has its look before any script runs. And a part of a server-rendered page keeps its styles while its code loads.
- **Content that fades out** keeps what it showed. When the user of a card becomes `null`, the card fades out with the name still on it and without an error, because nothing in it runs until it is gone or comes back.
- **A grid that follows your signals.** `<Col size={isWide() ? 12 : 6}>` changes its size, and what is in the column stays. The same goes for `gap`, `padding`, `columns` and the other layout props of `Container`, `Row` and `Col`.
- **Styles for hover and focus.** A `hover`, `focus`, `active` or `disabled` group in the theme of a rocketstyle component works by itself. You no longer write a `.styles()` for it.
- **Themes and keyframes.** Every CSS property has a key in the theme, and a theme can set a CSS variable: `'--gap': '8px'`. TypeScript accepts what `keyframes` returns inside `css` and `styled`.
- **Menus and dialogs.** A layer of `Overlay` without a width of its own stands in its place from the first frame, and a field in it that takes the focus no longer scrolls the page. Its `trigger` can be a plain `<button>`.
- **Charts.** Bars and areas start at zero, also when all values are negative. Names are no longer cut or drawn on top of each other. The nodes of a `<GraphChart>` spread over the chart; in a large one they were bunched in the middle.
- **Flow diagrams.** New nodes are measured together, not one by one. Two diagrams on one page each keep their own background, and `<Controls>` follows its props.
- **On a phone.** Toasts fit the screen and show a long text as a whole. Their buttons, and those of the calendar's toolbar, are large enough for a finger.
- **Islands.** An island that sets a title of its own leaves the description, the canonical link and everything else in the head of a static page as it was.
- **Searches and requests with a body.** Two searches of `@pyreon/feature` with different `params` each keep their own result. On the web, so do two queries of `@pyreon/http` that send different bodies to one address.
- **Links.** `<Link ref={…}>` gives you the `<a>`.
- **`mode: 'auto'`** builds a server when something in `src/` needs one, such as an API route, also when every page is static.

## iOS and Android

Our native output is still marked experimental. A translated text is filled there as on the web: `{{ name }}` with spaces works, and 20 meters divided by 4 reads `5 m`, not `5.0 m`. `client.clear()` empties the query cache on a phone, too. Bars, areas and the names in a chart are drawn as on the web, and Xcode and Gradle no longer warn about a default for a value that is always there.

On the web, every prop of the shared components in `@pyreon/primitives` follows its signal now: `<Button disabled={busy()}>` is disabled as soon as `busy()` says so, and it stays the element it was, with its focus.

## What it costs, and what it saves

0.60 and 0.61 made apps larger, and we were not happy with that. So this release leaves code out of the apps that do not use it. The code that takes over a page from a server stays out of an app that only mounts in the browser: about 0.8 KB, gzipped, and about 0.4 KB more with `@pyreon/query`. A Zero site whose pages load no data saves about 0.7 KB, an app whose templates are plain HTML and whole icons 0.2 KB, and one that uses `useUrlState` with defaults only, 0.4 KB.

What we repaired costs something again, and in some apps it costs more than we saved. These are small production builds with the packages from npm, gzipped:

| | 0.61.1 | 0.62.0 |
| --- | ---: | ---: |
| an app that mounts | 18,265 B | 17,853 B |
| an app that hydrates | 28,043 B | 28,362 B |
| a small Zero app, what its first page loads | 38,015 B | 37,904 B |
| a counter in React mode | 24,957 B | 25,653 B |
| an app that mounts, without our compiler | 16,637 B | 16,732 B |
| an app that hydrates, without our compiler | 23,897 B | 27,333 B |

The last two rows are the apps that our posts about 0.60 and 0.61 showed. They call `h()` by hand. An app that is built with our Vite plugin uses the compiler, so the first two rows are new, and closer to a real app. With a text field in it, the app that hydrates grows by 0.8 KB instead of 0.3.

An app that hydrates without our compiler pays most, 3.4 KB. The code that takes over compiled templates comes with `hydrateRoot` now, also when an app has no such templates. With the compiler, that code was there before.

We also compared the speed with 0.61.1, in five of our own test suites, twice, in Chromium on an M3 Max. In 29 of 36 steps we can't tell the two versions apart. Two steps got faster: adding 50 nodes and 50 edges to a flow diagram went from 14.6 to 6.1 ms, and our own part of hydration, the walk over the page, takes 3 to 5% less time. Five got slower: four kinds of page changes in the router by 7 to 10%, which is 7 to 15 µs each, and the first drawing of a line chart with 1,000 points by 4 to 5%, about 0.05 ms.

We did not measure other frameworks again for this post. Where they are ahead of us, in the memory of a deep tree or in making a signal, for example, the [benchmarks](https://pyreon.dev/docs/benchmarks) say so.

## How to upgrade

```bash
npx @pyreon/cli@latest upgrade --to 0.62.0 --exact          # shows the plan
npx @pyreon/cli@latest upgrade --to 0.62.0 --exact --write  # does it
npm update                                                  # or bun install, pnpm install, yarn install
```

What most apps should look at:

1. **A component that reads what another one set in `onMount`.** All components are set up before the first hook runs, so a list that children fill in `onMount` is still empty in the body of the next component. Fill it in the body, or keep it in a signal and read that in the JSX.
2. **The order of your guards.** A page change asks the page you leave first, then the global guards, then each route from the outside in, its `middleware` before its `beforeEnter`. So a global guard cannot count on what the `middleware` of a route loads: load it in a global guard in front of that one. `pyreon upgrade` lists the places to read.
3. **A part that failed without a word.** When something inside an `<ErrorBoundary>` or a route with an `errorComponent` fails in an update, people see that fallback now. Your error monitoring lists these places with the phase `effect`. Ask first there, as in `{user()?.name}`, or put a smaller boundary around the part.
4. **`throwOnError` in your queries.** It had no effect until now. Remove it where a component should keep its page when a request fails.
5. **`useUrlState` with a schema** gets `defineSearch(…)` around it.
6. **Something of your own in the empty page.** If your app showed a spinner while the page had no content yet, pass it to `lazy()` as `loading`, or use `useTransition()`.
7. **`onUpdate` and `onErrorCaptured`** are no longer in `@pyreon/core`. An `effect` and an `<ErrorBoundary>` do what they were for, and `pyreon upgrade` lists every place.

And only if you use it:

- **Animations:** an `effect` in content that leaves waits until the content comes back, and does not run when it is gone. Move one that has to run in between out of that content, or use `onBeforeLeave`. A class that sets the direction of the animation belongs in `name`.
- **Two `<RouterView>` in one component** show the same page now. To put a list and one of its entries beside each other, give the second view to the component of the list.
- **Themes:** a value of your own whose name is a CSS property, such as `offset`, `fill` or `zoom`, is written as CSS now. Give it another name.
- **Rocketstyle:** a `hover`, `focus`, `active`, `disabled` or `readOnly` group in a component without a `.styles()` shows now. Remove the ones you do not want to see.
- **Rocketstyle, `provider: true`:** CSS that reads `$rocketstate.pseudo.hover`, `focus` or `pressed` in a `.styles()` shows now. `focus` is on after a click, too.
- **Coolgrid:** `gap={undefined}` no longer switches off the gap from above. Write `gap={0}`.
- **Router:** `RouteRecord` is a type alias now, so `interface AdminRoute extends RouteRecord { … }` becomes `type AdminRoute = RouteRecord & { … }`.
- **Pyreon hooks in React or Preact mode:** a form keeps its first `initialValues`. Give the component a `key`, or call `form.reset(values)`.
- **`.env` files:** a prerendered page has the values of `.env.production` now, so look at what it sets. A `loadEnv` block in your `vite.config.ts` can go.
- **Font imports:** a file imported with `?font` is an object now. Code that used the import as an address reads its `src`.
- **`mode: 'auto'`** with static pages and an API route is built with a server now. Write `mode: 'ssg'` to keep the static files.
- **An `index.html` of your own** with neither the comment for the page nor an element with `id="app"` needs one of them. The build stops and names it.
- **Requests with a body:** the body is part of the key now. If it holds a value that is new each time, such as `Date.now()`, give the query a `key` of its own.
- **`<Button onPress>`** of `@pyreon/primitives` gets no event, as its type always said.
- **Charts:** a `repulsion` or `gravity` that was there to spread the nodes of a `<GraphChart>` can go. If your tests compare pictures of charts, take new ones.
- **A component library that publishes compiled output** is built again with 0.62.

The [upgrade guide](https://pyreon.dev/docs/upgrading-to-v1#upgrading-from-061-to-062) has every step with code before and after.

If something is still not there when your code runs, [tell us](https://github.com/pyreon/pyreon/issues). We would like to hear about it.
