---
"@pyreon/router": minor
"@pyreon/server": minor
"@pyreon/zero": minor
"@pyreon/compiler": patch
"@pyreon/mcp": patch
---

A route guard or route middleware that throws on the server now fails closed, and the single-fetch data endpoint runs the target route's guards before its server loaders (#5102).

**Fixed (security).** In 0.56.0 and earlier, a `beforeEnter` / `beforeEach` guard or route `middleware` that THREW on the server during the initial navigation was treated as "cannot decide here, let the client decide". The server rendered the guarded route, ran its loaders, embedded their data in the page, and answered 200. A deny-by-default guard that threw because the service it checks was down (an auth service, a database timeout) or because of a bug sent the protected page and its data to whoever asked. The client's later re-check could not take back what was already sent. A guard that RETURNED `false` or a path was always enforced.

Now a throw (or a rejected promise) from a guard or route middleware on the server stops the request. `preloadRoute` and `router.preloadComponents` reject with the error, no loader runs, and `<RouterView>` stays empty. `createHandler` (string and stream mode) and zero's `createServer` answer `500 Internal Server Error` with `Cache-Control: no-store` and report the error to `onError` (phase `render`). Nothing is flushed first. ISR stores nothing. Zero's SSG records the path as a failed page and writes no HTML for it. A guard that throws `redirect()` on the server now redirects, as a loader does. On the client a throw still cancels the navigation.

**Fixed (security).** The single-fetch data endpoint (`runServerLoaders`, zero's `/_pyreon/data`) did not run the target route's router guards (`beforeEnter`, zero's `export const guard`) or router route `middleware` at all. A guard that returned `false` kept a route's markup out of the server render, but its `serverLoader` data was still answered to a direct request. The endpoint now runs the same initial-navigation pipeline as the page first. A cancel answers HTTP 403 `{ "error": "navigation denied" }` (`runServerLoaders` returns the new `{ kind: 'denied' }`), a redirect answers the redirect envelope, a throw answers a JSON 500 and is reported to `onError`. In none of these cases does a server loader run. Every endpoint answer carries `Cache-Control: no-store`.

Upgrade: manual — a guard or route middleware that reads browser-only state (`window`, `localStorage`, `document.cookie`) without checking the environment now makes the deep link answer 500, and a client-side navigation to a route with a server loader fail. Before, the server rendered the page for everyone. Decide for the server explicitly with `isServer` from `@pyreon/reactivity`. Use `!isServer && isAdmin()` to keep the server from rendering the route. Use `isServer || isAdmin()` to let the server render it for everyone and leave the check to the client, as before. Gate server-rendered content and data with route middleware or a loader that throws `redirect()`, which receive the request. Code that switches over `runServerLoaders` results must handle `{ kind: 'denied' }`.
