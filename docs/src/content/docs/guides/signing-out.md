---
title: "Signing Out"
description: "One call, resetScope('user'), clears everything that belonged to the signed-in user: stores, queries, loader data, storage, requests in flight, in every Pyreon package and in every open tab."
---

When a user signs out, their data is in many places: stores, the query cache, loader results, permissions, `localStorage`, a request that is still on its way. The next person at the same browser must see none of it. One call clears all of them.

```ts
import { resetScope } from '@pyreon/reactivity'

async function signOut() {
  await api.logout()             // 1. end the session on the server
  await resetScope('user')       // 2. clear
  await router.replace('/login') // 3. navigate
}
```

There is nothing to list. Each Pyreon package that holds state says so when it is loaded, and `resetScope` clears them all.

## You may not need to call it

**With `@pyreon/zero` sessions**, destroying the session is enough. The browser clears everything before it follows the redirect:

```ts
import { redirect } from '@pyreon/router'
import { defineAction } from '@pyreon/zero/actions'
import { getSession } from '@pyreon/zero/session'

export const signOut = defineAction(async ({ request }) => {
  await getSession({ request }).destroy()
  throw redirect('/login')
})
```

It works the same from a loader, from middleware, from an API route the app calls itself, and from a form or a link without JavaScript: then the next page clears before it starts. A request that leaves another `userId` in the session than it came with does it too. If your session names the user by another key, say so: `sessionMiddleware({ secret, userKey: 'accountId' })`.

**With `@pyreon/auth`**, `auth.signOut()` calls it. Await it, then navigate.

## The order matters

1. **End the session first, and check that it ended.** `resetScope` ends every request in flight, so a sign-out request you did not wait for would be one of them. And at its end the page loads again: while the session is alive, the router and the queries get the old user's data back into the cache. So clear only when the server said yes. A plain `fetch` does not throw on a `500`: look at `res.ok`. When it failed, the user is still signed in; say so and let them try again.
2. **Then clear.**
3. **Then navigate.** The login page starts from cleared state. The last navigation wins: a `push()` in an unmount hook of the old page can run after yours.

Call it in these cases too, not only behind the button:

- **The session ended by itself**: a `401` that a token refresh cannot fix.
- **Another user signs in without a sign-out.** Clear before you store the new tokens, or the reset takes them too.

When a session can run out while nobody is there, the next person signs in without a sign-out. Remember who the stored data belongs to, and compare as soon as you know who signed in:

```ts
import { resetScope } from '@pyreon/reactivity'
import { useStorage } from '@pyreon/storage'

async function signedIn(userId: string) {
  if (useStorage('owner', '')() !== userId) await resetScope('user')
  useStorage('owner', '').set(userId)
}
```

The same user finds their drafts again, and another user starts with nothing. No owner counts as another user, because nobody knows whose data that is. So what a visitor put into a cart before the sign-in goes too: send it along with the sign-in if it must stay. A sign-out clears `owner` with everything else.

### A session that ended by itself

The guard, the middleware or the loader that finds out clears, and says where to go:

```ts
router.beforeEach(async (to) => {
  if (to.path === '/login' || (await currentUser())) return true
  await resetScope('user')

  return '/login'
})
```

The router then goes there, and does not load the page the visitor was on once more. In a loader it is `redirect('/login')`. When one handler answers every `401` with `resetScope('user')`, the guard only has to return `/login` if there is no user. That handler resets only while somebody is signed in: a login page that asks who is there gets a `401` too, and every reset loads the page again.

Without a place to go the router loads the same page again, which finds no session again. After ten times in a row it stops, reports an error and shows the route's error page. It counts too when the page is shown in between, because its first request is what finds out. A component inside `<UserScope>` that calls `resetScope('user')` whenever it is built goes round as well: after ten times in a row its call does nothing but reject, and the page stays.

## What happens, step by step

| Step | What |
| --- | --- |
| 1 | The page leaves: what `<RouterView>` and `<UserScope>` show is unmounted, so an unmount hook that saves a draft runs before the clearing. It leaves at once, or, when an effect, an event handler or a component that is just being built made the call, as soon as that has ended. A navigation in flight is cancelled. |
| 2 | Requests and mutations in flight end with an `AbortError`. Nothing is retried. |
| 3 | One task passes. What the ended work woke, a rollback, a `catch`, a `finally`, runs in it, and what that wrote is cleared with the rest. |
| 4 | Every package clears its state, at once: nothing on the page ever sees half of it. |
| 5 | Stored values are deleted: `localStorage`, `sessionStorage`, cookies, IndexedDB. |
| 6 | The other tabs are told and start over. |
| 7 | The page is built again. If you did not navigate, or a guard refused your navigation, the router loads the page at the current URL. It does so as on the first visit: its guards decide as for a visitor who is not signed in, `from` is empty, and a guard that throws leads to the route's error page. |

A router made once in a module, and shown only while somebody is signed in, is cleared too while no `<RouterProvider>` shows it. The next one that does loads its page as on a first visit; a navigation you have started by then goes first.

So the clearing itself happens **one task after the call**. Await it before you read or store anything for the next user. A navigation you start without waiting is safe: its guards and loaders run when everything is cleared.

An answer that arrives later is written nowhere, as long as its request carries the signal: every request of `@pyreon/http`, and a plain `fetch` with [`resetSignal()`](#state-of-your-own). Without the signal a request runs on, and two things can still take its answer: a store hook you call after the wait (`useCart()` then hands out the store of the next user), and a `queryFn` that puts its answer under other keys with `setQueryData`.

A step that deletes from IndexedDB is waited for at most 1 second. Another tab that has the database open can hold it up longer. The page then goes on; what is not deleted yet is never read for the next user, and development prints an error.

## When something fails

Every reset runs, also when one throws. What the failed one holds may still be there then, and nobody can tell what. So **the page is loaded again as a document**, which leaves all of it behind, and your guards decide with nobody signed in. You write nothing for that. The promise rejects with an `AggregateError` whose `errors` lists them all.

The visitor stays at the address where they are. To send them somewhere else, navigate as you do after a sign-out that worked, in a `catch` or a `finally`: `router.push('/login')` then loads that page as a document, and `location.assign('/login')` does what it always does.

**When the page stays after all**, it is empty: the visitor chose to stay when the browser asked, or came back with the Back button. The next click or key press loads it again; in Firefox, when the visitor chose to stay, that can take a manual reload. The same is true of a tab that starts over because another one signed out.

`auth.signOut()` and Zero's sign-out do the same. A router in memory has no address of its own, so the page around it is loaded again.

**These loads do not repeat.** In the document they load, nothing of the old user is left: everything was cleared before it began. So for its first half minute, until somebody uses the page, a `resetScope('user')` there does not fail. What throws is reported like every other error, and the page is shown. A guard that finds no session and resets again gets to `/login`, whatever is broken. Nor does it tell the other tabs: nobody is signed out there, and two tabs whose guards do that would load each other again and again.

**What the visitor typed goes too.** Some browsers fill the fields of a page that is loaded again with what stood in them. The new document gets none of it, only what the server or the app writes. For that the page has no fields from the moment it leaves, and none of its forms is submitted; when the visitor stays, the first click or key brings them back. Code of yours that calls `form.submit()` or reads the fields at that time, such as an autosave, finds a form without them. In Firefox one case is left: a reset fails, another one works, and the visitor clicks or somebody signs in while the new page is still on its way. Then the browser may restore the text. A field that must never come back needs `autocomplete="off"`, on itself or on its form, in the HTML the server sends.

**What you see in the console.** Development prints which resets failed, with the stack of each error. A page load empties the console, so the next document prints it once more: `This page was loaded after a sign-out that failed in the page before it`, and the list. In production the errors are in the rejected promise.

### A part of the page that cannot show nobody

A header outside `<UserScope>` with `user().name` throws when `user()` is `null`, and goes on showing the old name. That is such an error as well, and so is everything else that runs when a signal changes, threw the last time it ran and is still there, also when it broke long before the call:

- text, attributes, conditions and lists in JSX, and the title and tags of `useHead`;
- a `computed` that something reads;
- an `effect()`, a `watch()` and a `subscribe()` listener, also those inside a chart, a table or an editor.

The reset does not run them again, because an effect could send something twice. It only asks a text, an attribute or a `computed` once more at its end: that may be right by then.

**Import `resetScope` with the page**, at the top of a module that every page loads, rather than with `await import('./sign-out')` in the click handler: then a sign-out that fails is always noticed. Loaded later, it cannot ask a part that threw before. So every such error counts, also of a part that is right again, and the sign-out is a page load.

Whether it has to do with the user, nobody can tell. So **a widget beside the pages, or an effect, that broke an hour ago counts too**: every sign-out is then a page load, until you repair it. The console names its error.

- **Put the header into `<UserScope>`**, the broken widget too, or ask first: `<Show when={() => user() !== null}>`.
- **Let the reset clear the user**: `registerReset(() => user.set(null))`, or a store, which is cleared anyway. What you set to `null` after `await resetScope('user')` comes too late: the reset is over, and nobody looks at the header any more.
- **What copied the user throws nothing**: a table cell that reads a signal in its `accessorFn`, the `initialValues` of a form. Outside `<UserScope>` they keep what they have. A form there loses what was typed, a chosen file, the rows of its `useFieldArray`, its errors and what `reset(values)` loaded into it, and a submit still running shows nothing in it; it goes back to its `initialValues`, so those must not hold the user's data (an accessor is asked again, also after your async `registerReset`). `disabled` and `readOnly` stay as they are: what an answer of the server switched off, you switch on again. Two things are yours. An `onSubmit` that ends in `form.reset(saved)` fills the form again when it goes on after the sign-out: give its request [`resetSignal()`](#state-of-your-own), or ask `signal.aborted` first. And a form that edits a record is empty now, so a flag of yours that says "loaded" must go back too, or a submit writes blanks over the record: `registerReset(() => loaded.set(false))`. An edit form of `@pyreon/feature` does this itself: it refuses the submit until it is built again.

A part inside `<UserScope>` has left by then, and is built for nobody like on a first visit. That holds for a `computed` made at module level, too. When one throws, whoever reads it gets its last value; after a reset it is `undefined` the first time, never the old user's name.

These errors go to the promise, not to your `setErrorHandler()`. It hears of one that was right again, or gone, before the reset was over. Error monitoring with `registerErrorHandler()` hears of each when it is thrown. When an event handler or an effect calls `resetScope`, an error of another part of the page in the same handler makes the reset fail too.

## Keep what is not the user's

By default everything is cleared: a forgotten mark then costs a setting, not somebody's data. What every user of the browser shares, a theme, a language, a public price list, you mark with `perUser: false`:

```ts
// @check
import { createPermissions } from '@pyreon/permissions'
import { useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { useStorage } from '@pyreon/storage'
import { defineStore } from '@pyreon/store'

export const useSidebar = defineStore('sidebar', () => ({ open: signal(true) }), { perUser: false })
export const useTheme = () => useStorage('theme', 'light', { perUser: false })
export const flags = createPermissions({ 'beta.search': true }, { perUser: false })
export const usePrices = () =>
  useQuery(() => ({
    queryKey: ['prices'],
    queryFn: () => fetch('/api/prices').then((res) => res.json()),
    perUser: false,
  }))
```

It is the same word for a state-tree singleton (`Model.asHook('ui', { perUser: false })`), `useDatabase({ perUser: false })`, a synced document (`createYjsDoc({ perUser: false })`) and the recent commands of a palette (`createCommands({ recents: { perUser: false } })`). Zero's own theme and locale stay without a mark.

## State of your own

What a component holds goes with the page. State you keep at module level, `resetScope` cannot know about. Say how it is cleared, in one line next to it:

```ts
// @check
import { registerReset, signal } from '@pyreon/reactivity'

export const recentDocs = signal<string[]>([])
registerReset(() => recentDocs.set([]))
```

A promise you return is waited for, at most 5 seconds. Do not wait for a navigation in it: the router goes on when the reset is over, so each would wait for the other. Navigate after `resetScope`. For state that lives as long as a component, return it from `onMount`: `onMount(() => registerReset(() => map.clear()))`.

A request you make with plain `fetch` ends with the rest when you give it the signal:

```ts
const res = await fetch('/api/profile', { signal: resetSignal() })
```

`@pyreon/http`, `@pyreon/query`, router loaders and zero's actions need nothing. Two more places want a signal when they use plain `fetch`. The token refresh of `@pyreon/http` hands you one:

```ts
refresh({ refresh: async (signal) => { setTokens(await (await fetch('/auth/refresh', { method: 'POST', signal })).json()) } })
```

And a value you keep at module level, `export const cart = useStorage('cart', [])`, goes on for the next user, back at its default: nothing else can reach it. So `cart.set(await answer)` with an answer that was still on its way would be the next user's cart. Give that request `resetSignal()`. A `useStorage` in a component or in a store ends with its user, and a late write to it goes nowhere. `can.set(await answer)` of a `createPermissions` at module level needs the signal for the same reason. So does a write you delay yourself, with a debounce of your own or in an `async` unmount hook: before it writes, ask `signal.aborted` of a `resetSignal()` you took when it was scheduled.

## The shell around the pages

A header with the user's name and a menu usually sits outside `<RouterView>`. Put it in a `<UserScope>`, so it leaves and comes back with the pages:

```tsx
import { UserScope } from '@pyreon/core'

export const App = () => (
  <RouterProvider router={router}>
    <UserScope>
      <Header />
      <RouterView />
    </UserScope>
  </RouterProvider>
)
```

It is the rule for whatever stays on the page and shows, or holds, something of the user: a store or a storage value that a part outside `<UserScope>` took before the sign-out has ended. That part would read the old, emptied one, and never the next user's. A `computed` in it over a signal the store does not hand out keeps its last value. Development says so for each.

A few things outside `<UserScope>` nothing can clear, because the page holds them and not a package:

- **A user read once**: `const name = user().name` in the body of a component, also when it hands that `name` into the `<UserScope>` below it. Read it where it is shown.
- **`createResource`** in a component that stays keeps its last answer.
- **Text in a field**, such as the search box of the header.
- **An effect that skips when nobody is there**: `if (user()) document.title = user().name` leaves the old title, and the same with `localStorage`. Write the empty value too. A title of `useHead` goes with its page.

The props of an island are such data as well. An `island()` in the shell keeps the ones it was rendered with, also when it has not started yet. A `serverIsland()` there keeps what it shows, or its fallback when its content was still on the way during the reset. So an island that gets or shows something of the user belongs into the `<UserScope>` too.

In zero a `_layout.tsx` is inside `<RouterView>` already, and the `layout` option gets its `<UserScope>` from zero.

A language is not the user's. So a component that provides one, such as `<I18nProvider>`, goes around `<UserScope>`, inside the `<RouterProvider>`. In a layout it leaves and is built again with the rest. The page then keeps its language when the choice lives outside the component: in the URL, in a cookie or in an i18n instance made at module level. A `signal('en')` made in the layout starts at `'en'` again.

## Other tabs

The tabs of a browser share the session cookie and the storage. If one signs out and another user signs in, the others would show the first user's page and act as the second. So every other tab starts over: it loads its page again, like a tab that was closed and opened. A page in the back/forward cache does the same when it is shown again. After two such loads within half a minute of each other the tab waits: it is empty, the console says why, and the next click or key press loads it. Without a network it is empty as well, and loads as soon as there is one.

Put `<UserScope>` (or an import of `resetScope`) into the part of the app that every page loads; then every open tab follows a sign-out. In zero this is done, on a page of islands too, and also when the code for it could not be loaded. A page that has loaded `useOidc` or `createAuth` of `@pyreon/auth` follows too. A store, a query or a permission set alone does not follow.

If each tab of your app has a session of its own, tell none: `resetScope('user', { tabs: false })`. `auth.signOut()` always tells them.

## Signing out with a mutation

Do all of it inside the `mutationFn`:

```tsx
import { useMutation } from '@pyreon/query'

const signOut = useMutation({
  mutationFn: async () => {
    await http.delete('/api/session')
    await resetScope('user')
    await router.replace('/login')
  },
})
```

A reset ends every mutation of the user, for good: none of its callbacks runs any more, nothing is sent again, and whoever awaits its `mutateAsync()` gets an `AbortError`. A callback writes the cache or rolls it back, and both would be the old user's data on the next user's page.

That includes the mutation that signs out. When yours navigates in `onSuccess`, or somebody awaits it, say that it is not the user's:

```tsx
const signOut = useMutation({
  mutationFn: endSessionAndReset,
  onSuccess: () => router.replace('/login'),
  perUser: false,
})
```

If you forget it, development names the mutation.

## On the server

Each request has its own state, and it is gone when the request ends. `resetScope('user')` inside an action or a middleware clears the state of that request and never that of another. A page the request is already making is made as it is, so call it before the page is made. Outside a request it throws, because no state there belongs to one user.

## What it does not clear

- **`HttpOnly` cookies.** A script cannot see them. The server deletes them when it ends the session.
- **Cookies under a path or a domain nothing noted.** A script sees that such a cookie exists and cannot delete it. `useCookie` notes the path and domain it writes with.
- **Static HTML and the islands that run on it.** On a page of islands nothing can take the server's markup away. An island that still waits leaves the page with its props, and a server island neither asks for its content any more nor shows what is on the way; the rest stays. End the sign-out with a page load: a redirect does that in zero, `location.assign('/login')` elsewhere.
- **The HTML of a page that has not started yet.** A page from the server shows its HTML while the code of its route loads. A reset in that moment takes the data of the page at once; the HTML stays on the screen until the code has arrived or failed to load. Pages behind a login belong to one visitor in any case: [do not cache them](/docs/ssr#the-safe-pattern).
- **The browser's history.** An entry is a URL; going back loads the page as whoever is signed in then. Do not put data into a URL that must not stay there. If your app knows the user by a cookie of its own, send `Cache-Control: no-store` with every page that shows personal content, in a middleware with `ctx.headers.set('Cache-Control', 'no-store')`. The browser then stores no copy of it, and going back asks the server, also right after somebody else signed in. Zero's sessions send that header for you. To the other pages it renders for a request with a cookie, zero adds `Vary: Cookie`, unless the page sets another `Cache-Control` itself: the browser then asks again once the cookie has changed. On a page with another `Cache-Control`, and with a server without zero, such as `createHandler` of `@pyreon/server`, set one of the two headers yourself.
- **A write that already reached the server.** Aborting a request does not undo it.
- **The body of a `raw` response** of `@pyreon/http` that you read yourself, and requests of other libraries. Pass them `resetSignal()`.
- **What a service worker cached.** Zero's caches public files only. Clear your own in a `registerReset`.
- **Data in the storage of other libraries**, and keys you write with `localStorage` directly.
- **A backend of your own** (`createStorage`) that this page did not use. It is asked for its values, and those of another user are deleted, when it is next used.
- **Upload resume state in a store of your own.** It is not offered to another user, and deleted when the same file comes again.
- **IndexedDB databases without a note**: those Pyreon did not open.
- **The notes themselves.** Next to each value Pyreon stores the name of its key and the time of the last sign-out (`pyreon:user-data:…`, `pyreon:reset`). A name such as `draft-of-ada` stays readable until the value is gone. Do not put a person into a key.
- **A TanStack `QueryClient` you never gave to a `<QueryClientProvider>`.** Clear it in a `registerReset`.
- **Tabs that were open before you upgraded** from a version without this. They run the old code until they are loaded again.
- **Synced documents on other devices.** The local copy is deleted and the document starts empty. Connect it again for the next user, with a room and a database name of their own.

## An app without users

An app that signs nobody out does not carry the code for it, which is 7.5 KB gzipped with a call of `resetScope` and 8.2 KB with a zero session. `perUser` without a sign-out keeps 1.9 KB of it. The build (`@pyreon/vite-plugin`, with or without zero) looks for `resetScope`, `<UserScope>`, `perUser`, zero's sessions and a sign-in of `@pyreon/auth` (`createAuth`, `useOidc`) in your source and in the packages it depends on, and keeps the code whenever it [cannot tell](#when-the-build-cannot-tell). It then checks the finished files. The build stops when `resetScope` or `<UserScope>` is in them all the same: a plugin generated the call, a file outside the project has it, or a dependency has it that does not list the `@pyreon/*` package it uses in its `package.json`. It also stops when a file loads Pyreon itself from outside the build (`https://esm.sh/@pyreon/reactivity`, or a plugin that leaves every dependency out), because other code on the page can then share it. Keep Pyreon in the bundle there. A module that is not Pyreon is fine. An app whose module federation shares a `@pyreon/*` package (`shared`) keeps the code from the start, because a remote can sign the user out with it. The build asks for one line:

```ts
zero({ users: true })
pyreon({ users: true }) // in an app without zero
```

Set it too when another script on the page, or another app on the same origin, signs the user out, because no build can see that. Without it, such an app keeps what it holds in memory when a user signs out in another tab.

If `resetScope('user')` is called in a build without that code after all (an obfuscator hid the call from the check), it works like [a reset that failed](#when-something-fails): it deletes what is stored, loads the page again as a document at the address where it is, and rejects with an error that names this option. Nothing of the user stays either way. With the option there is no page load, and the code after the `await` runs.

### When the build cannot tell

When the code stays only because the build cannot tell, the build log has one line with the file and the reason:

```txt
[Pyreon] The build keeps the code for signing a user out, because it cannot tell whether the app needs it: scripts/shoot.mjs loads a module whose name is only known when it runs. If nobody signs out, set `users: false` in the options of pyreon() in the Vite config. `users: true` keeps the code without this line.
```

The build reads every script in the folder of the app, a test aside, and also one that no page loads. This one is run by hand, and what it loads can be anything:

```js
// scripts/shoot.mjs
const { serve } = await import(join(process.argv[2], 'test/serve.mjs'))
```

If nobody signs out in your app, say so, and the build leaves the code out whatever it cannot tell:

```ts
zero({ users: false })
pyreon({ users: false }) // in an app without zero
```

Since 0.62. In 0.61 the option takes only `true`, and the build log has no such line.

The finished files are checked all the same. If `resetScope` or `<UserScope>` is in one of them, the build stops and names the file. Do not set it when another script on the page, or another app on the same origin, signs the user out.

### Libraries, servers and other builds

The app decides, not a library: a library build keeps the code, and the app that uses the library leaves it out or not. A server build, the dev server, tests and Storybook keep it, and so does an app that another bundler builds.

## On iOS and Android

`resetScope`, `registerReset` and `resetSignal` run on the web. In an app compiled to iOS or Android a call of `resetScope` is a compiler warning, so keep it behind [`<Web>`](/docs/multiplatform). `<UserScope>` compiles to its children, and `perUser: false` on `useStorage` or a store changes nothing there.

A mutation in flight ends when its user signs out, as on the web. Natively that is `auth.signOut()`, of `useAuth()` or `useOidc()`, and a mutation with `perUser: false` goes on. Since 0.64.

## In tests

`resetScope('test')` clears the same places between tests, `perUser: false` included. The `@pyreon/testing/vitest` setup file runs it after each one: see [Testing](/docs/guides/testing#nothing-is-left-for-the-next-test).
