---
title: "Pyreon 0.57: every request keeps to itself, and a guard that fails stays shut"
description: "Pyreon 0.57 gives every server request its own cookies, theme, locale and error handlers, makes route guards fail closed and gate the data endpoint, keeps a loader from answering with another query's data, caches ISR pages in scaffolded apps again and keeps a conditional branch in place while its condition holds. What it does for you, plus the upgrade steps with code."
date: 2026-12-16
slug: pyreon-0-57
tags: [javascript, webdev, typescript, release]
cover: /blog/covers/pyreon-0-57.png
---

Two visitors hit your server at the same moment. Alice has a dark-theme cookie and a session; Bob has neither. In Pyreon 0.57, each render reads its own visitor's cookies, keeps the theme and locale it sets to itself, and reports its errors only to the handlers its own request registered. None of it needs setup: under `createHandler` and Pyreon Zero, the framework knows which request it is serving.

0.56 made the query cache request-scoped. 0.57 finishes the job for the module-level values that were still shared, and it tightens what a route sends before its guards have said yes: a guard that throws on the server now stops the request, and the data endpoint behind client navigation runs the same guards as the page. Here is what is in the release, and the steps to upgrade.

```bash
pyreon upgrade --to 0.57.0 --write
```

## Each request reads its own visitor

**`useCookie` reads the request being rendered, with no setup** ([#5129](https://github.com/pyreon/pyreon/pull/5129)). The old recipe, calling `setCookieSource(request.headers.get('cookie'))` per request, stored the header in one module-wide slot: on a busy server, a render that resumed after an `await` could read whichever visitor's cookie was written last. Now `useCookie` reads the current request under `createHandler`, Zero or `runWithRequestContext(fn, { request })`, and a string `setCookieSource` throws a `[Pyreon]` error that says what to do instead.

**`currentRequest()` is new in `@pyreon/server`.** It returns the incoming `Request` of the request your code runs in (middleware, an API route, an action, a loader or the page render), or `undefined` outside one. It reads the request's async context, never a module variable:

```tsx
import { currentRequest } from '@pyreon/server'

function Greeting() {
  const lang = currentRequest()?.headers.get('accept-language') ?? 'en'
  return <p>{lang}</p>
}
```

A page that reads the request or a cookie during its server render is built for one visitor, so it is marked per-visitor: no shared-cache permission, and ISR neither stores nor serves it. Other pages cache as before.

**Theme and locale are per request on the server** ([#5069](https://github.com/pyreon/pyreon/issues/5069)). `setTheme`, `setSSRThemeDefault` and `setLocale` used to write module-level values, so a layout that set the theme from a cookie could render that theme for the next request too. Now a write during a request affects that request only, and a default you set at startup is every request's default.

**Error handlers belong to the request that registered them** ([#5070](https://github.com/pyreon/pyreon/issues/5070)). `registerErrorHandler` called during a server request used to add to one process-wide list that never shrank, so every later error ran every earlier visitor's handler. Now it hears only its own request's errors and is removed when the request ends. Handlers registered at startup or in the browser behave as before.

### A correction, and what is still open

The 0.56 post said API routes, server actions and middleware still ran outside the request scope ([#5012](https://github.com/pyreon/pyreon/issues/5012)). That was already fixed in 0.56.0 itself: [#5067](https://github.com/pyreon/pyreon/pull/5067) gives them a request scope of their own, and we have corrected that post.

These are known and filed, not yet fixed:

- A route loader that reads `ctx.request` does not mark the page per-visitor ([#5132](https://github.com/pyreon/pyreon/issues/5132)). Under ISR a signed-in visitor can get the stored anonymous page: no one else's data, but not their own state either.
- On streamed pages, store state filled on the server is not sent to the browser, so stores start from their initial values ([#5137](https://github.com/pyreon/pyreon/issues/5137)). String rendering sends it.
- Calling a schema action directly in the browser throws on a validation failure instead of returning the field errors its type promises ([#5136](https://github.com/pyreon/pyreon/issues/5136)). `<Form>` and `useSubmission` are not affected.
- `setUrlRouter` during a server render keeps the request's router in a module variable ([#5133](https://github.com/pyreon/pyreon/issues/5133)), and in `zero dev` an error handler registered in middleware does not hear the page's errors ([#5135](https://github.com/pyreon/pyreon/issues/5135); production is correct).

## A guard that fails, fails closed

**A guard that throws on the server stops the request** ([#5106](https://github.com/pyreon/pyreon/pull/5106)). In 0.56 and earlier, a `beforeEnter` or `beforeEach` guard or route middleware that threw during the server's first navigation was read as "let the client decide". The server rendered the route, ran its loaders, embedded their data and answered 200. A deny-by-default guard whose auth service was down sent the page to whoever asked. Now a throw answers `500` with `Cache-Control: no-store`, reported to `onError`, with no loader run and nothing flushed first. ISR stores nothing, and SSG records a failed page. A guard that throws `redirect()` redirects.

**The data endpoint runs the route's guards.** Every client navigation to a route with a server loader fetches its data from `/_pyreon/data`. That endpoint did not run the route's guards, so a guard that returned `false` kept the markup out of the page but not the loader data out of a direct request. It now runs the same pipeline as the page first: a refusal answers `403`, a redirect answers a redirect, and no loader runs. The [PR](https://github.com/pyreon/pyreon/pull/5106) also closes the smaller paths of the same kind (the custom-SSR recipe, OG images, a doubled `base`). What it asks of you is upgrade step 2.

## Navigation that matches the URL

**A loader never answers with another query's data** ([#5092](https://github.com/pyreon/pyreon/pull/5092)). The default loader cache key was the path and params. A loader that read `?page=2` was served the cached result of `?page=1` for five minutes: the URL said page 2, the page showed page 1. The default key now includes the whole query. If that re-runs a layout loader on every search, key each loader on the parameters it reads:

```ts
import { createRouter, queryReadKeys } from '@pyreon/router'

const router = createRouter({ routes, loaderKeys: queryReadKeys() })
```

With `queryReadKeys()`, a loader that reads no parameter is not re-run by a query-only navigation, and a parameter no loader reads (`utm_source`) refetches nothing. Zero apps get it automatically.

**A gate on a client navigation redirects the client** ([#5084](https://github.com/pyreon/pyreon/issues/5084)). `requireUser({ redirectTo })` on a `_layout` used to fail a client navigation with `Unexpected token '<'`: `fetch` followed the redirect to the login page's HTML. Now middleware on a data request sees the page's URL, a redirect navigates the client, and any other refusal loads the page as a document, exactly as a full page load would.

**`export const validateSearch` works in file-routed apps** ([#5085](https://github.com/pyreon/pyreon/issues/5085)). Zero advertised it but never collected it, so `useValidatedSearch()` was always `{}`. Now it reaches the route, a layout's applies to its pages, and the validator stays in the page's own chunk.

## Server output that matches your config

**ISR pages are cached again in scaffolded apps** ([#5094](https://github.com/pyreon/pyreon/pull/5094)). The `cacheMiddleware` the `create-zero` template installed stamped every page `no-cache`, which the ISR cache refuses, so an app scaffolded with `--mode isr` answered `x-isr-cache: BYPASS` on every request. Pages now get their `Cache-Control` from their render mode, `revalidate` means the same thing for the app and for a route, and a new opt-in, `isr: { sharedCache: {} }`, lets a CDN keep ISR pages, only for requests without cookies or credentials that no route middleware handled and no per-visitor read touched.

**Production picks the visitor's locale like `zero dev` does** ([#5086](https://github.com/pyreon/pyreon/issues/5086)). With `zero({ i18n })`, a request for `/` is redirected to `/<locale>/` when the locale cookie or `Accept-Language` picks a locale not served at the root. Before, only the dev server did this, so production served every visitor the default locale. The redirect is `private, no-store` and varies on `Accept-Language` and `Cookie`, so no shared cache can pin one visitor's locale for another.

## A conditional child keeps its branch

**`{cond ? <A /> : <B />}` is no longer rebuilt while the answer stays the same** ([#5041](https://github.com/pyreon/pyreon/pull/5041)). Before, every re-run of the condition tore the branch down and built it again, even when the verdict did not change:

```tsx
{n() > 5 ? <input /> : <span />}
```

When `n` went from 6 to 7, the input was recreated and lost what the user had typed. Now `{T ? A : B}`, `{T && A}` and their `() =>` forms keep the branch while the condition's truthiness holds, in both compiler backends and through hydration, whenever the compiler can prove that building the branch reads no signal it cannot see (an eager member read such as `id={row.id}` keeps the old behaviour). It also fixes a crash: `{user() ? <b>{user().name}</b> : <i>none</i>}` no longer throws reading `null.name` when `user` becomes `null`. See upgrade step 7.

## Native: the web's rules, on iOS and Android

Pyreon's native targets compile the same `.tsx` to SwiftUI and Jetpack Compose. They are **experimental**. This release brings three more behaviours in line with the web:

- **`@pyreon/http`'s `timeout` covers the whole call** ([#4978](https://github.com/pyreon/pyreon/issues/4978)): one deadline around every retry and backoff, failing with `PyreonHttpTimeoutError`, as on the web.
- **Schema `null` and absent keys parse as on the web** ([#4975](https://github.com/pyreon/pyreon/issues/4975)): `.optional()`, `.nullable()`, `.nullish()` and `.default()` behave as zod's do, and the emitted Swift and Kotlin build without warnings ([#4951](https://github.com/pyreon/pyreon/issues/4951)).
- **A late payments result never overwrites a newer one** ([#5080](https://github.com/pyreon/pyreon/issues/5080)), on the web, iOS and Android: each purchase, restore and catalog load reports with its own token.

## Smaller fixes

- **Your AI assistant gets the right rules** ([#5088](https://github.com/pyreon/pyreon/pull/5088)). All 24 `@pyreon/mcp` tools used to reach an assistant as bare names; each now has a title, descriptions written for choosing it and read-only annotations, and the server sends the core rules when it connects. `create-zero` writes `AGENTS.md` by default (with `CLAUDE.md` as a one-line import of it), and both scaffolders render their rules from one source.
- **Zero logs failed navigations by default.** `createApp`, `startClient` and `startClientLazy` take `onError`; without one, a loader that throws or route code that did not load is logged with `console.error` instead of passing in silence.
- **The Rust compiler backend compiles JSX in every position** ([#5113](https://github.com/pyreon/pyreon/pull/5113)), as the JavaScript backend does: parameter defaults (`({ icon = <b>{count()}</b> }) => …`), `namespace` bodies, decorator arguments and more. That JSX used to render without Pyreon's lowering and read its signals only once.
- **`@pyreon/store`'s object-form `patch()` does less work per call** ([#5090](https://github.com/pyreon/pyreon/pull/5090)): it opens its batch inline, allocates its events array only when a field changes, and keeps per-field data in one array instead of three. What subscribers receive is unchanged.
- **Benchmarks, re-audited** ([#5087](https://github.com/pyreon/pyreon/pull/5087)). Rivals now run at their latest releases, and a fairness audit withdrew the published comparisons whose harness did not hold up, with the reason for each. [BENCHMARKS.md](https://github.com/pyreon/pyreon/blob/main/BENCHMARKS.md) says what was withdrawn and why.

## Upgrading

Run `pyreon upgrade --to 0.57.0 --write` (without `--write` it prints the plan), then install. Pyreon is pre-1.0, so a breaking change ships as a minor release. These are the steps that may need your hands.

**1. `setCookieSource` with a string.** It now throws. Under `createHandler` or Zero, delete the call. On a custom server, pass the request to the render:

```tsx
// before
setCookieSource(request.headers.get('cookie') ?? '')
const html = await renderToString(<App />)

// after
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'

const html = await runWithRequestContext(() => renderToString(<App />), { request })
```

Or keep a per-request context of your own and pass an accessor once at startup: `setCookieSource(() => store.getStore()?.headers.get('cookie') ?? '')`. One more effect: `HttpOnly` cookies now reach the server render, where the browser cannot read them, so `useCookie('session')` in a component would render differently on each side. Read `HttpOnly` cookies in a loader or middleware and pass what the page needs as data.

**2. Guards that only know browser state.** A guard's server answer now gates both the page and its `/_pyreon/data` request. If a guard throws on the server (it reads `window`, `localStorage` or `document.cookie`), the deep link now answers 500. If it returns `false` on the server (`!isServer && isAdmin()`), every client navigation to a route with a server loader now gets a 403. Make it pass on the server, and protect the data where the credentials are:

```ts
import { isServer } from '@pyreon/core'

// before: denies on the server, so the data request is refused every time
{ path: '/admin', component: Admin, beforeEnter: () => !isServer && isAdmin() }

// after: passes on the server; the server loader checks the session
{ path: '/admin', component: Admin, beforeEnter: () => isServer || isAdmin() || '/login' }
```

Code that switches over `runServerLoaders` results handles the new `{ kind: 'denied' }` and `{ kind: 'guardError' }`, and code over `renderPage` results handles `{ kind: 'guardNotFound' }`. A custom SSR handler built on `prefetchLoaderData` should call `preloadRoute`. The [router guide](https://pyreon.dev/docs/router) has both patterns side by side.

**3. Loaders and the query.** A loader without a `loaderKey` now re-runs on a query-only navigation. Pass `loaderKeys: queryReadKeys()` to re-run only for the parameters each loader reads through `ctx.query`; a loader that reads the query some other way sets a `loaderKey`. `router.invalidateLoader()` with a hand-built default key needs a `loaderKey` or a predicate, because the key now ends in the query. A hand-written router with `hasServerLoader` routes passes `serverData: serverData()` (Zero's generated routes already do).

**4. Zero middleware that matched data requests by path.** It now sees the page's URL on a data request. Use `dataRequestOf(ctx)` or `requestUrl(ctx)` from `@pyreon/zero/server`. A route that gives `validateSearch` only inside its default export exports it by name.

**5. ISR and `cacheMiddleware`.** Remove `cacheMiddleware({ staleWhileRevalidate: 120 })` (or its `pages`, `immutable`, `static` and `staleWhileRevalidate` options) from `src/entry-server.ts`; keep only `rules`. Pages now leave as `private, no-cache` by default; to let a CDN keep ISR pages, add `isr: { sharedCache: {} }` after checking your app-wide middleware. `revalidate: 0` now means "never cached": if you used it to always serve stale and regenerate, use `1`. A computed route `revalidate` is now a build error; write the number.

**6. Locale detection in production.** Apps with `zero({ i18n })` now redirect `/` in production. Set `detectLocale: false` to keep serving `/` to everyone. `i18nRouting()` is deprecated and only warns: move its options into `zero()`:

```ts
// before
plugins: [zero(), i18nRouting({ locales: ['en', 'cs'], defaultLocale: 'en' })]

// after
plugins: [zero({ i18n: { locales: ['en', 'cs'], defaultLocale: 'en' } })]
```

**7. A component inside a conditional that copied a prop at setup.** Such a component used to be re-created on every change of the condition, so it picked up the new value. It is now kept, and keeps the value it read. Read the prop reactively instead: `props.x` in JSX, an effect or a computed.

**8. `usePayments` wired by hand.** An app that connects its own store reports each result with the operation it belongs to:

```ts
pay.connect(() => ({
  purchase: (p) => store.buy(p.productId).then(() => pay.purchaseSucceeded(p), (e) => pay.purchaseFailed(p, String(e))),
  restore: (r) => store.restorePurchases().then((ids) => pay.restored(r, ids), (e) => pay.restoreFailed(r, String(e))),
}))
const load = pay.productsStarted()
fetchProducts().then((ps) => pay.productsLoaded(load, ps), (e) => pay.productsFailed(load, String(e)))
```

**9. Native apps (experimental).** On iOS every lowered request now has a 30-second deadline for the whole call, the web's default, where it used to be an idle timeout: give long uploads and downloads their own `timeout` (`timeout: 300_000`, or `false`). A `.nullable()` field whose key is absent now fails to parse, as on the web: declare it `.nullish()` if your server omits it. `PyreonSchemaError.missingOrWrongType` is replaced by `missing` and `wrongType`.

## Try it

```bash
npm create @pyreon/zero@latest
```

Every change above links to its pull request or issue, with the tests behind it. The full changelog is on the [releases page](https://github.com/pyreon/pyreon/releases). If your upgrade does not go as described here, [open an issue](https://github.com/pyreon/pyreon/issues) and tell us.
