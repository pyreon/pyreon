---
'@pyreon/router': minor
'@pyreon/compiler': patch
'@pyreon/server': patch
'@pyreon/zero': patch
---

Navigation safety: guard push loops stop at the redirect cap, the initial gate opens with the path, and `loading()` always returns to false.

- **Guards that navigate each other no longer loop forever (#5112).** A navigation started while another one runs (a `router.push()` / `router.replace()` from its guard, route middleware, route `redirect` function, loader or `afterEach`) now belongs to that navigation's redirect chain, so it meets the existing cap of 10 redirects. Before, each push started a fresh count: two guards that push each other (or a guard that pushes its own route) looped in microtasks, locked the tab, and on the server pegged a core and starved every timer of the process. Past the cap a client navigation is cancelled and reported (`onError` receives an `Error`, "more than 10 redirects in one chain"); on the server the request fails (`preloadRoute` / `renderPage` reject, so the host answers 500 with `no-store`; `runServerLoaders` answers `guardError`). On the server, the navigations a guard starts now run inside the request: the answer (a redirect to where the chain ended) waits for them, and nothing keeps running after it. A navigation the user starts while a guard runs (a `<RouterLink>` click, Back/Forward) starts its own count, and on the client so does any navigation started in a later task (an input handler, a timer, after a network response): per-keystroke search updates during a slow async guard never reach the cap.
- **A guarded layout never renders before its guard's redirect (#5108).** On an SPA cold start the commit opened the initial gate before it moved the path, so for one render `<RouterView>` mounted the refused route's components. The gate, the initial error state, the tab stacks, the not-found state and the path now change in one batch.
- **`currentRoute()` never exposes a refused or not yet approved initial route (#5108).** While the initial gate is set, `currentRoute()` / `useRoute()` carry the URL (path, params, query) but no `matched` records and no `meta`, so an app shell outside `<RouterView>` (a document title, a breadcrumb) no longer shows a denied route's title over a blank view. For a route with guards, middleware, a `redirect` or a lazy `validateSearch` the gate is set from `createRouter`; guards added later with `router.beforeEach()` set it when the initial navigation starts.
- **`loading()` / `useTransition()` return to false after every navigation (#5104, #5109).** A throw from a route `redirect` function, a blocker, route middleware or the commit no longer leaves the count up, and a lazy route component loading in `<RouterView>` no longer counts as a navigation (it left `loading()` true for the page's life).

Upgrade: code reading `useRoute()().meta` or `matched` outside `<RouterView>` before the initial navigation is approved now sees an empty `meta` and no records until it is. A guard that navigates should return the path instead of calling `push()`.

`pyreon doctor diagnose` explains the redirect-cap message.

Only a navigation started while a step that can navigate is running (route `redirect` function, middleware, guard, loader, the commit with `afterEach`) joins a chain, so a burst of `replace()` calls from app code is never reported as a loop. Dev SSR (`renderPage({ bailOnUnmatched })`) and zero's dev error overlay read the route at the path, so a guard-denied page is not answered as unmatched.
