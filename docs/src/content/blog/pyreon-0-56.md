---
title: "Pyreon 0.56: safer by default, from your server to the iPhone Keychain"
description: "Pyreon 0.56 keeps every visitor's query data in their own request, puts your useHead() tags in front of crawlers when you stream, starts apps in the user's language on web, iOS and Android, and makes compression and request logging do what their names say. Everything in the release, grouped by what it does for you, plus the upgrade steps with code."
date: 2026-12-10
slug: pyreon-0-56
tags: [javascript, webdev, typescript, release]
cover: /blog/covers/pyreon-0-56.png
---

Your server renders a page for Alice. A second later it renders one for Bob. In Pyreon 0.56, the queries Alice's render fetched stay in Alice's request: Bob's page cannot render them, and his page's state cannot carry them. That holds even if your app creates its query client at the top of a module, the way our own scaffold taught it until this release. You get it by upgrading. No code change.

That is the headline of a release built around one idea: **the safe behaviour should be the default one.** Fonts no longer leak your visitors' IP addresses to a CDN when a build goes wrong. Secrets in the iPhone Keychain no longer travel to another phone inside a backup. An OpenID sign-in without an ID token no longer counts as signed in. And a lot of things that quietly did nothing now do what their names say.

Here is everything in 0.56, grouped by what it does for you, and the exact steps to upgrade.

```bash
pyreon upgrade --to 0.56.0 --write
```

## One visitor's data stays in their request

**A `QueryClient` is request-scoped on the server.** While a server request is active, every method of a `QueryClient` from `@pyreon/query` runs on that request's own client. It starts empty and is cleared when the request ends, whether it rendered, threw or was aborted. Hooks, route loaders, `useQueryClient()` and `dehydrate` all see the same per-request cache, so a loader that warms a query and the render that reads it still share one fetch.

Before 0.56, a module-level client was one cache for every visitor. A `['me']` query whose `queryFn` authenticated with the forwarded cookie could fetch Alice's profile and render it for Bob, and `dehydrate(client)` could ship other visitors' queries inside a page's state, whatever their keys. We found this in our own review of how the libraries fit together ([#4998](https://github.com/pyreon/pyreon/issues/4998)) and fixed it in [#5000](https://github.com/pyreon/pyreon/pull/5000). The scaffold now declares its client once with the new `defineQueryClient`:

```ts
// src/lib/query-client.ts
import { defineQueryClient, QueryClient } from '@pyreon/query'

export const getQueryClient = defineQueryClient(
  () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } }),
)
```

The request scoping is server code, and it stays on the server: `@pyreon/query` now has a `browser` build without it, and a new `pyreon-server` export condition, which `@pyreon/vite-plugin` sets for every server environment, picks the protected build ([#5021](https://github.com/pyreon/pyreon/pull/5021)). If a bundler ever hands the browser build to a server process that renders with `@pyreon/runtime-server`, every client call throws a `[Pyreon]` error that names the fix, instead of sharing data in silence.

API routes, server actions and middleware run in a request scope of their own too ([#5012](https://github.com/pyreon/pyreon/issues/5012), fixed by [#5067](https://github.com/pyreon/pyreon/pull/5067), which shipped in 0.56.0). An earlier version of this post said that boundary was still open; it was not. Nothing middleware puts in its scope reaches the page: `ctx.locals` is the one channel between them.

## Private by default, on the web and on the phone

**Fonts never fall back to Google's CDN by accident** ([#4996](https://github.com/pyreon/pyreon/pull/4996)). `zero({ font: { google } })` downloads and self-hosts your fonts at build time. When that download failed, the build used to pass with a warning and link `fonts.googleapis.com`, which sends every visitor's IP address to Google, breaks under a strict Content-Security-Policy and shifts layout on the font swap. Now the download gets four attempts (waiting 1 s, 3 s and 9 s between them) inside a 60-second deadline, a 200 that is not a real stylesheet counts as a failure, and a build that still cannot self-host stops with a `[Pyreon]` error that lists your options. The CDN is something you opt into, never something that happens to you.

**Keychain secrets stay on the device** ([#4987](https://github.com/pyreon/pyreon/pull/4987)). On iOS, `useSecureStorage` and the `@pyreon/auth` session store now write with `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`: still readable in the background once the user has entered their passcode after a restart, never restored onto another phone from a backup or a device transfer, never synced to iCloud Keychain. Items an older version wrote are re-protected in place the next time they are read or written, and nothing is deleted to do it. New Android apps from `create-multiplatform` also exclude the encrypted secrets file from backups.

**OpenID sign-ins require an ID token, and every request to the identity provider has a deadline** ([#4941](https://github.com/pyreon/pyreon/pull/4941)). With `openid` in the scope, a token response without `id_token` now fails with `AuthError` `missing_id_token` and the issued tokens are revoked, on web, iOS and Android. Discovery, the key fetch, the code exchange, refresh and revocation each time out after `timeoutMs` (default 30,000 ms) with the new `timeout` code on the web, and the iOS and Android transports' own 30-second timeout now reports the same code, so a stalled refresh can no longer leave every later `refresh()` waiting forever.

## Crawlers and link previews see the head you wrote

**Streaming SSR writes `useHead()` into `<head>`** ([#5013](https://github.com/pyreon/pyreon/pull/5013)). With `ssr: { mode: 'stream' }`, the template's head used to go out before rendering started, so every `useHead()` was dropped: the wrong `<title>`, no description, no OpenGraph tags for link previews. The head now goes out at the render's first flush point, with everything registered by then, and anything a Suspense boundary registers later arrives as a small keyed update that hydration adopts.

The rule worth remembering: crawlers that do not run scripts see the first chunk, so register a page's title and SEO meta before its first `await` and outside Suspense.

**`htmlAttrs` and `bodyAttrs` reach the served HTML** ([#5009](https://github.com/pyreon/pyreon/pull/5009)). SSG, string SSR, ISR hits, islands-only pages, the 404 page and `vite dev` used to leave `<html>` as the template had it, so every prerendered locale shipped the template's `lang` until hydration. Now this:

```tsx
import { useHead } from '@pyreon/head'

export default function Prices() {
  useHead({ title: 'Ceník', htmlAttrs: { lang: 'cs' } })
  return <h1>Ceník</h1>
}
```

serves `<html lang="cs">` in the HTML itself, which is what screen readers, search engines and translation prompts read first.

## Start in your user's language, on every platform

**`preferredLocales()` and `matchLocale()`** ([#5001](https://github.com/pyreon/pyreon/pull/5001)) pick the starting locale from the user's own list: `navigator.languages` on the web, `Locale.preferredLanguages` on iOS, `LocaleList.getDefault()` on Android, with a per-app language first on both phones. Matching follows the Unicode CLDR data behind ICU's `LocaleMatcher`, so `es-MX` finds `es-419`, `pt-AO` finds `pt-PT`, `zh-TW` finds `zh-Hant` and `en-AU` finds `en-GB`.

```ts
import { createI18n, matchLocale, preferredLocales } from '@pyreon/i18n'

const i18n = createI18n({
  locale: matchLocale(preferredLocales(), ['en', 'cs', 'pt-BR', 'zh-Hant'], 'en'),
  messages,
  fallbackLocale: 'en',
})
```

On iOS and Android both calls compile to a native runtime that runs the same case table as the web. This is for client-only apps and native ones: on the server `preferredLocales()` returns `[]`, so a server-rendered app keeps its locale in the URL with Zero's `i18nRouting`, whose `Accept-Language` detection now uses the same matcher. Your server and your users' phones agree on what "the best match" means.

## A server that does what its config says

**`compressionMiddleware()` compresses** ([#4995](https://github.com/pyreon/pyreon/pull/4995)). Until 0.56, enabling it did nothing: it recorded a choice that nothing read. If your app enabled it, your responses are compressed from this release on, with `br`, `zstd` or `gzip` by the client's `Accept-Encoding`: string and streamed SSR, API routes, ISR hits and error pages. It stands down on Vercel, Netlify, Cloudflare and Deno, whose platforms compress already, so nothing is encoded twice. The node and bun adapters gain an opt-in `precompress: true` that writes `.br` / `.gz` siblings of your client files at build time.

**`loggerMiddleware` logs the real status and duration** ([#5033](https://github.com/pyreon/pyreon/pull/5033)). It used to log before any response existed, so the status was never known. Now each request is logged once its final response exists, in lines like this one:

```text
  GET     /about 200 12ms
```

A failed request is logged with its error status and the error. `ip` is filled from the socket, and the new `trustProxy` option reads `X-Forwarded-For` only when you say so.

**The node runner stops work for a client that left** ([#4995](https://github.com/pyreon/pyreon/pull/4995)). A disconnect now aborts the request's `AbortSignal`, so a streamed render stops; a slow client holds the body back instead of it piling up in memory; and a body that errors after the headers were sent ends as aborted, so no cache stores a truncated page as complete.

**A timeout is a timeout** ([#4947](https://github.com/pyreon/pyreon/pull/4947)). In `@pyreon/http`, the client's `timeout` aborts the request with its own `TimeoutError`, and a timeout on your own `AbortSignal.timeout(ms)` settles as one too. A middleware can tell "the server never answered" from "the user cancelled", and `retry()` replays neither.

## Native: more of your TypeScript compiles, and nothing fails in silence

Pyreon's native targets, which compile the same `.tsx` to SwiftUI and Jetpack Compose, are experimental. This release closes a long list of gaps:

- **String unions are enums everywhere they are typed** ([#4989](https://github.com/pyreon/pyreon/pull/4989)). `show(m)` with `show(m: Mode)` now compiles, and an enum value read as a string is its original string on both targets: `'list-view'` prints as `list-view`, not `listView`.
- **Imports resolve across the whole app** ([#4994](https://github.com/pyreon/pyreon/pull/4994)): one module index per build, so an imported component gets its callbacks and render props like a same-file one, and `tsconfig.json` `paths` work as TypeScript resolves them.
- **A block-bodied accessor no longer lowers to an empty string** ([#4960](https://github.com/pyreon/pyreon/pull/4960)), and a conditional object field becomes a real struct instead of a tuple ([#4961](https://github.com/pyreon/pyreon/pull/4961)).
- **`pyreon-native check` names a list nested in a scroller** wherever it sits ([#4985](https://github.com/pyreon/pyreon/pull/4985)), the shape that throws at measure time on Android.
- **A sized cover `<Image>` stays inside its frame on iOS** ([#4939](https://github.com/pyreon/pyreon/pull/4939)), as it already did on web and Android.
- **`<WebView>`**: the `window.pyreonPostMessage` bridge exists before the page's first script on Android ([#4962](https://github.com/pyreon/pyreon/pull/4962)), a `blob:` download works under `connect-src 'self'`, and the new `onDownloadError` reports every download that fails ([#4957](https://github.com/pyreon/pyreon/pull/4957)).
- **A fresh clone builds with one command** ([#4979](https://github.com/pyreon/pyreon/pull/4979)), and a fresh app's Android build is warning-free ([#4959](https://github.com/pyreon/pyreon/pull/4959)).
- **OpenAPI models with nullable components and maps** now lower to Swift and Kotlin through `@pyreon/lathe` ([#4938](https://github.com/pyreon/pyreon/pull/4938)).

## Fewer surprises in everyday code

- **`await` in JSX compiles** ([#5007](https://github.com/pyreon/pyreon/pull/5007)). In an async component, `<List items={await load()} />` used to become an accessor around an `await`, which does not parse, and the build failed. An awaited expression is now a value, evaluated once where the body runs.
- **One Vite per app** ([#4933](https://github.com/pyreon/pyreon/pull/4933)). `vite` is a peer dependency of `@pyreon/zero`, so a second copy can no longer break `zero build` with `Cannot redefine property: filter`.
- **Content collections take any name** ([#5008](https://github.com/pyreon/pyreon/pull/5008)): `docs-en`, `2024` or `class` no longer break the build, `content.config.ts` resolves imports like the rest of your app, and a config that fails to load stops the build instead of leaving every collection empty in silence.
- **`pyreon doctor diagnose` explains two more streaming messages** ([#5013](https://github.com/pyreon/pyreon/pull/5013)): a `renderToStream` hook that threw, and a head that could not be serialized.

## A clean dependency tree

0.56 raises the floors of the runtime dependencies our packages ship with (CodeMirror, TanStack Query, Store and Virtual, Tiptap, Shiki and more), with no API changes. We also cleared every open Dependabot alert in the repository: on 7 December the count was zero. Every advisory is listed in [#5030](https://github.com/pyreon/pyreon/pull/5030) with where it lived and who it could reach, and the freshness sweep in [#5032](https://github.com/pyreon/pyreon/pull/5032) lists everything it held back, and why.

## Upgrading

Run `pyreon upgrade --to 0.56.0 --write` to move every `@pyreon/*` dependency to 0.56 in one step (without `--write` it prints the plan), then install. Pyreon is pre-1.0, so a breaking change ships as a minor release. These are the steps that may need your hands.

**1. Declare `vite` yourself (every Zero app).** `@pyreon/zero`, `@pyreon/zero-cli` and `@pyreon/zero-content` now take `vite` as a peer dependency. Apps made with `create-zero` already declare it.

```jsonc
// before: vite came in through @pyreon/zero
"devDependencies": { "@pyreon/zero": "^0.55.0" }

// after
"devDependencies": { "@pyreon/zero": "^0.56.0", "vite": "^8.3.8" }
```

**2. Fonts on an offline build machine.** A build that cannot download your Google fonts now fails. Give CI network access, cache the download directory with `PYREON_FONT_CACHE_DIR`, vendor the files, or choose the old behaviour on purpose:

```ts
// before: a failed download silently linked the Google CDN
zero({ font: { google: ['Inter:wght@400;700'] } })

// after, only if you want that fallback
zero({ font: { google: ['Inter:wght@400;700'], onFetchError: 'fallback' } })
```

**3. A custom server with `@pyreon/query`.** Run the prefetch, the render and `dehydrate` inside one request. Outside a request on a server, `dehydrate` now returns an empty state for a request-scoped client.

```tsx
// before
await client.prefetchQuery(meQuery)
const html = await renderToString(<App />)
const state = dehydrate(client)

// after
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'

const { html, state } = await runWithRequestContext(async () => {
  await client.prefetchQuery(meQuery)
  const html = await renderToString(<App />)
  return { html, state: dehydrate(client) }
})
```

Zero apps need nothing here. If you bundle server code with a browser target yourself (esbuild `platform: 'browser'`, Rollup `browser: true`, Jest with jsdom), add the `pyreon-server` condition, for example esbuild `conditions: ['pyreon-server']`.

**4. `htmlAttrs: { class }` adds its classes.** It used to replace the element's whole `class` on the client. Now a template class and a head class both stay:

```html
<!-- template: <html class="light">, page: htmlAttrs: { class: 'dark' } -->
<!-- before (client) --> <html class="dark">
<!-- after           --> <html class="light dark">
```

If you relied on the replacement, remove the class from the template.

**5. `@pyreon/http` middleware that handles timeouts.** A middleware's `catch` now receives a `TimeoutError` on a timeout, not an `AbortError`:

```ts
import { isAbortError, TimeoutError } from '@pyreon/http'

// before: a timeout looked like a cancellation
if (isAbortError(e)) return fallback()

// after
if (e instanceof TimeoutError) return fallback()
if (isAbortError(e)) throw e // a real cancellation
```

**6. `loggerMiddleware` called by hand.** It now logs from the response, so it must run through `createServer`, `zero dev` or `createHandler`. A custom `format` that parsed the old default line should read the new `status` field instead.

**7. Keychain items on iOS.** After a restore or transfer to a new iPhone, users sign in again there. That is the point. To keep the old class, say so:

```ts
// before: the default was afterFirstUnlock
const secrets = useSecureStorage()

// after, only to keep the 0.55 behaviour
const secrets = useSecureStorage({ accessibility: 'afterFirstUnlock' })
```

The `@pyreon/auth` session store takes the same values through `useOidc({ …, sessionAccessibility: 'afterFirstUnlock' })`. If you keep the key of backed-up encrypted data in secure storage, choose deliberately: a key that stays on the device leaves the restored data unreadable.

**8. `@pyreon/auth` providers.** If a provider you set up for OpenID Connect now fails with `missing_id_token`, its client is registered for plain OAuth: fix the registration, or drop `openid` from `scope`. A plain OAuth 2.0 provider goes through explicit metadata, not discovery:

```ts
// before
createAuth({ issuer: 'https://id.example.com', /* … */ })

// after, for a provider without OpenID Connect
createAuth({ metadata: oauth2(issuer, authorizeUrl, tokenUrl), /* … */ })
```

**9. Locale detection in Zero.** No code change, but if you configure several variants of one language (`zh-Hans` and `zh-Hant`, `es-ES` and `es-419`, `en-US` and `en-GB`), check which one your `Accept-Language` visitors now land in.

**10. Node runner and `request.signal`.** It now aborts when the client disconnects. A handler whose work must finish should not pass the request's signal to an upstream `fetch`.

**11. Native apps on Android.** Generated Kotlin enums now carry their string value (`enum class Filter(val rawValue: String)`); JSON stored by an older build still decodes. If a Kotlin app saved a `@pyreon/lathe` model whose key had to be rewritten (`posts.edit` stored as `posts_edit`), clear or migrate that stored data. Apps scaffolded with 0.55 or earlier: follow "Upgrading an app scaffolded with 0.55 or earlier" in the [create-multiplatform docs](https://pyreon.dev/docs/create-multiplatform), and make the `srcDir` change from the changelog in `android/app/build.gradle.kts`.

## Try it

```bash
npm create @pyreon/zero@latest
```

Every change above links to its pull request, with the tests that prove it. The full changelog is on the [releases page](https://github.com/pyreon/pyreon/releases). If something in your upgrade does not go as described here, [open an issue](https://github.com/pyreon/pyreon/issues) and tell us.
