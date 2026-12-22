---
title: "Pyreon 0.59: error boundaries on the server, lazy components that retry, and 32 fixes"
description: "Pyreon 0.59 is a bug-fix release. An ErrorBoundary now catches a throwing child while the server renders, so one broken widget no longer turns the page into a 500. lazy() retries a failed load and downloads only when used, CORS headers reach API routes, and compiled attributes that hold a function stay live. What changed, what it costs in bytes, and the upgrade steps."
date: 2026-12-22
slug: pyreon-0-59
tags: [javascript, webdev, typescript, release]
cover: /blog/covers/pyreon-0-59.png
---

A reviews widget at the bottom of a product page throws while the server renders it. In Pyreon 0.58, that one throw failed the whole page, even with an `<ErrorBoundary>` around the widget: the server answered 500, and the product the visitor came for was never shown. In 0.59 that boundary catches it on the server too, as it always did in the browser. The visitor gets the product page with your fallback where the reviews would be, the error is reported once, and the browser adopts that fallback without a mismatch.

0.59 is a bug-fix release: 32 pull requests fix bugs in the published packages, and most of them are corrections you will only notice if you hit the bug. Three you are likely to feel: error boundaries on the server, `lazy()` that tries again after a failed download, and CORS headers on API routes. Here is everything, grouped by where it lives, followed by the steps to upgrade.

```bash
pyreon upgrade --to 0.59.0 --write
```

## Error boundaries work while the server renders

**A child that throws during `renderToString` or `renderToStream` renders the boundary's fallback, with the rest of the page intact** ([#5205](https://github.com/pyreon/pyreon/pull/5205)). What the failed children registered (`useHead` entries, `provide` values) is dropped. The error is reported once per request: to `registerErrorHandler`, to the handler's `onError` and to the server log, in production too. In production the fallback receives a generic error, so no error detail reaches the HTML.

```tsx
import { ErrorBoundary } from '@pyreon/core'

export default function ProductPage() {
  return (
    <main>
      <ProductDetails />
      <ErrorBoundary fallback={(_err, reset) => (
        <p>Reviews are unavailable. <button onClick={reset}>Try again</button></p>
      )}>
        <Reviews />
      </ErrorBoundary>
    </main>
  )
}
```

The status follows what the visitor sees. A route's own error page (`errorComponent`) standing in for the page answers 500, a `NotFoundBoundary` that caught a `notFound()` answers 404, and any other boundary keeps the page's 200. A page that showed a fallback is never kept as the page: Zero's ISR does not store it (a revalidation keeps the good page it already has), and prerendering fails that path instead of writing it. In the browser, hydration adopts the server's fallback without running the failed children again, so what the visitor typed into it and its focus survive; `reset()` renders the children in the browser.

**A streamed page shows the fallback even when the failure comes late** ([#5274](https://github.com/pyreon/pyreon/pull/5274)). In stream mode, a boundary's content goes out early. If a child then fails, the boundary now sends its fallback in a `<template>` with a small script (carrying the stream's CSP nonce) that swaps it in, so the document ends up as string mode renders it. Before, the failing component was left out and the half-sent content stayed. Tables, `<select>`, SVG and MathML get the same nodes as in string mode. The status and headers that already went out cannot change: a route's error page that renders after the headers answers 200.

**Stream mode answers a component's `redirect()`** ([#5273](https://github.com/pyreon/pyreon/pull/5273)). Before the response starts, it answers with the 3xx and `Location`, as string mode does. After the headers went out, the document gets a client-side redirect (a `location.replace` script with the CSP nonce, plus a meta refresh) and closes. Before, the component was left out and the page went on as if nothing had happened. In development, a warning suggests throwing the redirect from the route's loader or a guard instead, so the answer is an HTTP redirect.

Two smaller fixes came with this work. A page's own `error` export in a code-split Zero app rendered as a broken element and now shows as the error page, and a shell component that threw while a late `<Suspense>` boundary was resolving no longer errors the whole stream.

## `lazy()` loads when used, and tries again after a failure

**A failed load is retried** ([#5206](https://github.com/pyreon/pyreon/pull/5206)). Before, the first failed download was kept forever: one dropped request left the component broken until a full reload, and on the server until a restart. Now the render that meets the failure still throws, so an `ErrorBoundary` shows its fallback, and the next use calls the loader again: the boundary's `reset()`, a later mount or the next server request. A chunk that a deploy removed keeps failing, because its hashed URL is gone; that still needs a reload.

**The chunk is requested on first use, not when `lazy()` is called.** A module-level `lazy()` for a component that never renders no longer downloads anything. To start a download early, for example when the pointer reaches a link, call the new `preload()`:

```tsx
import { lazy, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

const Chart = lazy(() => import('./Chart'))

export function Report() {
  const open = signal(false)
  return (
    <>
      <button onPointerEnter={() => Chart.preload()} onClick={() => open.set(true)}>
        Show chart
      </button>
      <Show when={() => open()}>
        <Chart />
      </Show>
    </>
  )
}
```

`lazy` from `@pyreon/react-compat` and `@pyreon/preact-compat` is built on this one, so it behaves the same way. This is a behaviour change; see upgrade step 2.

## CORS and security headers on every answer

**`corsMiddleware`, `securityHeaders`, `varyEncoding` and `rateLimitMiddleware` now put their headers on every answer of the request** ([#5219](https://github.com/pyreon/pyreon/pull/5219)), not only on rendered pages. An API route's own `Response` carries them, whether it is a 2xx, a 4xx, a redirect, a proxied `fetch()` answer, a stream or the 500 of a throwing handler, in `zero dev` and in production on every adapter. A cross-origin caller of an API route is no longer blocked by the browser. A header the answer sets itself wins, and an answer that sets its own `Access-Control-Allow-Origin` handles CORS itself. The headers go on a copy of the answer, so a `Response` an API route shares between visitors never keeps one visitor's origin or rate-limit count. On Bun, a copied answer without a `Content-Type` keeps the type of its body instead of going out as `application/octet-stream` ([#5229](https://github.com/pyreon/pyreon/issues/5229)).

`corsMiddleware({ credentials: true })` with the default `origin: '*'` now throws a `[Pyreon]` error when the middleware is created. Browsers already refused that combination, so such an app's credentialed requests were failing anyway; see upgrade step 3.

## Web runtime and compiler

- **A function passed as an attribute stays live in a compiled template** ([#5203](https://github.com/pyreon/pyreon/pull/5203)). `title={f}` with `const f = () => size()` was set once and never updated, `class={props.cls}` holding a function wrote `class=""`, and a function `style` or `dangerouslySetInnerHTML` was dropped. They now behave as on the `h()` path. The same pull request fixes a leak that older versions had too: a binding started inside a conditional or a re-run list (`{() => cond() ? <p title={f} /> : null}`) kept running on the detached node after each re-run and after unmount. Such bindings now belong to their template and stop with it.
- **A binding whose first run fails no longer stays subscribed** ([#5230](https://github.com/pyreon/pyreon/pull/5230)). If a compiled text or attribute binding throws while hydrating and no `ErrorBoundary` catches it, the server's HTML now stays as it is, where before the failed binding overwrote it later and stayed subscribed after unmount. Cleanups that run inside an effect (unmounting a child, stopping a scope) and error handlers no longer make the signals they read dependencies of that effect, so an effect no longer re-runs for no reason.
- **`watch()` runs its callback untracked, as documented** ([#5204](https://github.com/pyreon/pyreon/pull/5204)). A signal read inside the callback used to subscribe the watcher, so changing it called the callback again with an unchanged source. This also fixes `useUpdateEffect` from `@pyreon/hooks`.
- **A component whose root is a MathML element renders MathML in the browser** ([#5296](https://github.com/pyreon/pyreon/pull/5296)). A bare `<mi>` or `<mrow>` root was parsed as HTML, so the browser got unknown HTML elements, and hydration mounted the server's correct nodes again.
- **Custom elements follow one rule for properties and attributes** ([#5251](https://github.com/pyreon/pyreon/pull/5251)), compiled and through `h()`: an object or function value, or a name the element really has as a property, is set as a property; anything else is an attribute, so an element that reads `observedAttributes` sees it. The same pull request keeps the parentheses of a sequence expression (`data-s={(a, b)}` set `a` instead of `b`), and a file that defines its own `String`, `Number`, `parseInt` or `Math` gets those calls bound live instead of set once ([#5255](https://github.com/pyreon/pyreon/pull/5255)).
- **Kinetic keeps a reactive `class` or `style` live** ([#5221](https://github.com/pyreon/pyreon/pull/5221), [#5294](https://github.com/pyreon/pyreon/pull/5294)) where it merges its own classes: on `<Transition>`, stagger and group items, the hidden first render and `collapse()`. An accessor was dropped there, and a compiled getter kept its first value. Kinetic's own phase classes are no longer wiped by a class change mid-transition.
- **Plain Mode** ([#5201](https://github.com/pyreon/pyreon/pull/5201), [#5236](https://github.com/pyreon/pyreon/pull/5236), [#5275](https://github.com/pyreon/pyreon/pull/5275)) treats a write through a TypeScript assertion (`(count as any) = 1`, `count! = 1`) as a state write instead of emitting code that does not parse, gives a component nested inside another its own props variable so it no longer reads `undefined` for the outer one's props, and keeps a props default as written, with a warning, wherever the live rewrite would return a value where JavaScript throws.

## Router and server

- **Guards that push each other are stopped in the browser too** ([#5146](https://github.com/pyreon/pyreon/issues/5146), [#5243](https://github.com/pyreon/pyreon/pull/5243)). Two guards calling `push()` on each other used to lock the tab. A navigation started 11 steps deep inside guards, middleware, loaders, `redirect` functions or `afterEach` now rejects with a `[Pyreon]` error, and the router stays on the last page it committed. `pyreon doctor diagnose` and the MCP `diagnose` tool explain the error. A `push()` made after an `await` or from a timer is not counted, as before.
- **A prefetch of another path no longer changes the page on screen** ([#5272](https://github.com/pyreon/pyreon/pull/5272)). Hovering a link whose loader throws `notFound()` turned the current page into the not-found page, and prefetching `/items/2` from `/items/1` replaced the data of the page on screen.
- **`startClient` hydrates a guarded or lazy route after its guards decide** ([#5264](https://github.com/pyreon/pyreon/pull/5264)), as Zero's client already did. The page is adopted instead of rebuilt, so typed values and focus survive, and a guard that refuses in the browser never runs the refused page.
- **`zero dev` runs the middleware and the page render as one request** ([#5135](https://github.com/pyreon/pyreon/issues/5135), [#5237](https://github.com/pyreon/pyreon/pull/5237)), as production does, so an error handler a middleware registers hears the page's errors in development too.
- **`setUrlRouter` does nothing on the server** ([#5133](https://github.com/pyreon/pyreon/issues/5133), [#5242](https://github.com/pyreon/pyreon/pull/5242)), so a request's router is no longer kept in a module variable until the next call.

## Data and libraries

- **`@pyreon/http` passes your fetcher's own errors through** ([#5222](https://github.com/pyreon/pyreon/pull/5222)). An error a custom `fetcher` threw after reading a 409 reached the caller as `NetworkError: failed before a response was received`, and `retry()` replayed it. Now only a real transport failure becomes a `NetworkError` and is retried; throw `new NetworkError(cause)` to mark one yourself. See upgrade step 4.
- **`defineFeature` fits REST APIs that don't follow its conventions**, with four new optional settings in the same pull request: `updateMethod: 'PATCH'`, `mapError(response)`, `unwrapList(body)` for envelopes such as `{ items: [...] }`, and `keyScope` in front of every query key.
- **`useSortable` speaks your users' language** ([#5247](https://github.com/pyreon/pyreon/pull/5247)). Its screen-reader text (role description, instructions, picked up, moved, dropped, cancelled) takes `messages`, and an accessor follows a reactive locale. The English defaults are exported as `defaultSortableMessages`.
- **Types and tooling** ([#5223](https://github.com/pyreon/pyreon/pull/5223)): every `@pyreon/rx` operator accepts `readonly` arrays, `zip` over plain arrays is typed as the array it returns ([#5247](https://github.com/pyreon/pyreon/pull/5247)), the lint rule `no-window-in-ssr` skips client-only files (`entry-client.*`, `*.client.*`), and `pyreon doctor` counts findings suppressed by `loom.ignore` on their own line instead of in the score.

## Compat layers

- **vue-compat reads the `props` option as Vue does** ([#5245](https://github.com/pyreon/pyreon/pull/5245)): defaults (a value, or a factory called once per instance), `Boolean` casting, and development warnings for a missing `required` prop, a wrong `type` or a failing `validator`. The array form `props: ['title']` declares `title`; it used to declare `"0"`. A `watch` with `flush: 'sync'` tracks only its source, and solid-compat's `on()` runs untracked on its first call too.
- **solid-compat and svelte-compat give a child's state only to the same component** ([#5260](https://github.com/pyreon/pyreon/pull/5260)). Slots were matched by position, so `cond() ? <B /> : <A />` handed B the state of A. A parent re-render that keeps a child also no longer runs that child's cleanups, which used to kill its effects and subscriptions and could loop.
- **`jsx()` and `createElement()` accept a component with typed props** in all five compat packages ([#5263](https://github.com/pyreon/pyreon/pull/5263), [#5260](https://github.com/pyreon/pyreon/pull/5260)). A component with a required prop, such as `Show`'s `when`, was rejected by the type checker in a direct call.
- **A known limitation is now written down.** In every compat layer a parent re-render mounts its children again: vue-, react- and preact-compat reset the child's state, and solid- and svelte-compat keep it but rebuild the child's DOM. Each compat page in the docs has a "Known limitation" section with what works today, for example the [react-compat page](https://pyreon.dev/docs/react-compat).

## Native (experimental)

The native compiler turns the same `.tsx` into SwiftUI and Jetpack Compose. It is experimental, and these are compiler fixes: each one changes the Swift or Kotlin it emits for code that used to come out wrong or not build.

- **A `computed` is no longer silently typed `Any` on iOS** ([#5254](https://github.com/pyreon/pyreon/pull/5254)). `computed<Item[]>(() => q.data()?.items ?? [])` emitted `Any`, `pyreon-native check` said nothing, and Xcode failed wherever the value was used as an array. The declared type now fills what the compiler cannot infer, `useQuery<T>` reads and `rx` results are typed, and a computed that is still `Any` is reported by `check` and `build`.
- **An `@pyreon/http` endpoint imported from another file lowers when its client has no middleware** ([#5257](https://github.com/pyreon/pyreon/pull/5257)). Before, `useQuery(() => listItems.query())` with `listItems` imported from `./data` warned and emitted no query, while the same code in one file worked. A client with middleware such as `use: [bearer(…)]` declared in another file is not handled yet in 0.59: the emitted Swift and Kotlin does not build, and `pyreon-native check` does not report it. That follow-up is coming in 0.60.
- **A mutation's `invalidates` refreshes its targets when the client has middleware** ([#5234](https://github.com/pyreon/pyreon/pull/5234)), for a client declared in the same file. The invalidation was dropped with a warning, so a list never refetched after the mutation.
- **In-place array methods and optional narrowing match the web** ([#5200](https://github.com/pyreon/pyreon/pull/5200)). `xs.reverse()` and `xs.fill(v)` on a function's own array did nothing, `const n = xs.push(x)` gave `true` on Kotlin, and `v !== undefined && v.length > 0` did not build in Swift. `unshift`, `pop` and `shift` now lower too.
- **An app that imports only `@pyreon/primitives` builds `<WebView>`, `<Video>` and `<Audio>`** ([#5250](https://github.com/pyreon/pyreon/pull/5250)). Their Swift and Kotlin hosts moved from `@pyreon/hooks` into `@pyreon/primitives`, and each is compiled only into an app that uses it. An app that lists native source folders by hand has a step to do; see upgrade step 6.

## Size

The fixes cost a few hundred bytes. We measured both releases with the repository's own size gates (`scripts/check-import-budgets.ts` and `scripts/check-bundle-budgets.ts` in measure-only mode, the tooling `scripts/size-base.ts` runs for every pull request), minified and gzipped:

- **Mounting an app** (`@pyreon/runtime-dom`'s `mount` scenario): 9,724 B in 0.58.0, 9,927 B in 0.59.0, **203 B more (+2.1%)**. With hydration: 18,851 B to 19,125 B, 274 B more.
- **Everything a Zero app's browser entry ships** (the whole client closure of `startClient`, with nothing external): 45,655 B to 46,352 B, **697 B more (+1.5%)**.

Most of the growth is in `@pyreon/runtime-dom` (931 of the 2,049 minified bytes the Zero client grew by): the setters that keep a function-valued attribute live and stop with their template, the MathML template parsing and the custom-element rule. The rest is `@pyreon/core` (430 B: `lazy()` retry and `preload()`, adopting a server-rendered fallback), `@pyreon/router` (420 B: stopping guard loops, keeping prefetches off the page on screen) and `@pyreon/reactivity` (268 B: running teardowns and error handlers untracked). `@pyreon/kinetic`'s own bundle is 517 B larger gzipped (5,077 B to 5,594 B), partly because its live `class` and `style` diff is now part of the main bundle instead of a lazy chunk.

## Still open

- Store state is sent on page loads but not yet with a client navigation's data ([#5164](https://github.com/pyreon/pyreon/issues/5164)).
- On native, an endpoint whose client has middleware and lives in another file, described above ([#5162](https://github.com/pyreon/pyreon/issues/5162)).
- A streamed `<ErrorBoundary>` that fails after the headers went out cannot change the status: the page answers 200.

The other items on 0.58's open list ([#5146](https://github.com/pyreon/pyreon/issues/5146), [#5179](https://github.com/pyreon/pyreon/issues/5179), [#5133](https://github.com/pyreon/pyreon/issues/5133), [#5135](https://github.com/pyreon/pyreon/issues/5135)) are fixed in this release.

## Upgrading

Run `pyreon upgrade --to 0.59.0 --write` (without `--write` it prints the plan), then install. Pyreon is pre-1.0, so a breaking change ships as a minor release. These are the steps that may need your hands.

**1. `redirect()` and `notFound()` pass through a plain `<ErrorBoundary>`.** In the browser and on the server, they now reach the boundary outside, so a `notFound()` finds its `NotFoundBoundary` and a `redirect()` thrown while a component renders in string mode is answered as a redirect. If a plain boundary's fallback was showing for a redirect or a not-found, it no longer will. `renderPage`'s `status` is now a `number`, and `createErrorBoundary` from `@pyreon/core/internal` takes an options object `{ accepts?, status? }`.

**2. `lazy()` no longer starts the download when it is called.** If you relied on a module-level `lazy()` to fetch its chunk early, call `Component.preload()` where the download should start. A lazy component first rendered inside another lazy component's chunk now loads after that chunk renders; preload it early to fetch both at once.

**3. `corsMiddleware` with credentials needs its origins.**

```ts
import { corsMiddleware } from '@pyreon/zero/cors'

// before: throws a [Pyreon] error in 0.59
corsMiddleware({ credentials: true })

// after
corsMiddleware({ origin: ['https://app.example.com'], credentials: true })
```

`securityHeaders` now also puts `X-Frame-Options: DENY` on API route answers. A route that must be framed sets its own header on its `Response`; the answer's own value wins.

**4. `retry()` in `@pyreon/http` replays only transport failures.** A `ParseError`, a custom error class or a plain `Error('name_taken')` thrown below `retry()` is no longer replayed. If you relied on that, throw `new NetworkError(cause)` for the failures you want retried.

**5. Smaller behaviour changes.** A failed hydration binding keeps the server's HTML instead of overwriting it later. On the `h()` path, a primitive value on a custom element is set as an attribute unless the element has a property of that name. In vue-compat, an absent prop now gets its declared default instead of `undefined`. If you use a library that ships templates compiled by an older `@pyreon/compiler`, rebuild it with 0.59: its function-valued attributes and children are not cleaned up with the component on this runtime.

**6. Native apps that list source folders by hand.** If your Xcode `project.yml` or Gradle `srcDir` list names native sources by path, add the `@pyreon/primitives` folders for what you use: `native/swift-webview`, `native/kotlin-webview-host` and `native/kotlin-webview` for `<WebView>`, `native/swift-audio` and `native/kotlin-audio` for `<Audio>`, `native/swift-video` and `native/kotlin-video` for `<Video>`, and drop `@pyreon/hooks/native/kotlin-webview`. Upgrade `@pyreon/hooks`, `@pyreon/primitives` and `@pyreon/native-cli` together. An app wired by `pyreon-native wire`, as the `create-multiplatform` scaffold is, needs nothing beyond the upgrade.

## Try it

```bash
npm create @pyreon/zero@latest
```

Every change above links to its pull request or issue, with the tests behind it. The per-package details are in each package's `CHANGELOG.md`, and the release is on [GitHub](https://github.com/pyreon/pyreon/releases/tag/v0.59.0). If your upgrade does not go as described here, [open an issue](https://github.com/pyreon/pyreon/issues) and tell us.
