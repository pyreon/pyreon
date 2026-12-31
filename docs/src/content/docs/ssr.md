---
title: Server-Side Rendering & ISR
description: The complete @pyreon/zero SSR / ISR reference — build pipeline, loaders, render modes, runtime caching, adapter dispatch, and deployment.
---

This is the dedicated reference for `@pyreon/zero`'s server-side rendering. SSR is a feature of the **`@pyreon/zero`** meta-framework — there is no separate `@pyreon/ssr` package. For the general Zero overview (routing, components, middleware, theme), see **[Zero](/docs/zero)**. For pre-rendering pages at build time, see **[SSG](/docs/ssg)**. Two adjacent server-rendering features are documented on the Zero page: **[Server Islands](/docs/zero#server-islands)** (cacheable pages with per-request server-rendered holes) and **[Server Loaders](/docs/zero#server-loaders)** (`.server.ts` data loaders that never ship to the client).

When `mode: "ssr"` or `mode: "isr"` is set, `vite build` runs the normal client build, then `ssrPlugin`'s `closeBundle` hook spins up a programmatic Vite SSR sub-build of either your `src/entry-server.ts` (if it exists) or a synthetic entry, and writes `dist/server/entry-server.js`. The configured adapter's `build({ kind: 'ssr', … })` is then invoked so platform adapters (node / bun / vercel / cloudflare / netlify) can wrap the bundle into whatever the target platform expects.

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'

export default {
  plugins: [pyreon(), zero({ mode: 'ssr' })],
}
```

:::info
`zeroPlugin()` returns `[mainPlugin, ssrPlugin]` for `mode: 'ssr' | 'isr'` (just `[mainPlugin]` for SPA, `[mainPlugin, ssgPlugin]` for SSG). `plugins: [pyreon(), zero()]` works unchanged — Vite flattens nested plugin arrays.
:::

## Where configuration lives

There are two config surfaces:

1. **`zero({ ... })` in `vite.config.ts`** controls the *build* (which mode, which adapter, SSG paths, image/font wiring) and holds the server's settings that are data. The build hands `mode`, `base`, `ssr`, `isr`, `routeRules`, `i18n`, `security` and `compression` to `createServer`, with or without a server entry of your own.
2. **`createServer({ config, middleware })` in `src/entry-server.ts`** holds everything that is code: request middleware, a `cacheKey` function, a cache `store`. A `config` you pass here wins over `zero({ ... })` key by key.

:::warning{title="Functions belong in src/entry-server.ts"}
`vite.config.ts` is not part of the server, so a function in `zero({ ... })` does not run, in `zero dev` or in production. The build compares the functions it finds there with what the server entry passes to `createServer`, and `zero dev` prints the same when it starts:

- **`middleware`**: put it in `config.middleware` of the entry. When the entry does not have it, the build stops and the error shows the lines to add. A list of only `loggerMiddleware()`, `corsMiddleware()` or `varyEncoding()` gives a warning, because the app is no less protected without them.
- **`isr.cacheKey`, `isr.responseFilter`, `isr.store`, `isr.tagsForRequest` and `isr.revalidateRequest`**, in an app with an ISR cache: the build stops when the entry does not have them in `config.isr`. A `createISRHandler` around a handler that is not `createServer`'s takes them in its options.
- **An entry with its own `createServer({ middleware })`** gives a warning: check that your function is in it, then remove it from `zero({ ... })`.

When the build cannot tell from the entry's source, the built server compares again, and does not start without what stops the build.
:::

## When to use SSR vs SSG / SPA / ISR

| Mode      | Render timing                          | Use for                                                                                              |
| --------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **SSR**   | Every request, on the server           | Per-request personalization, fresh data, auth-gated pages                                            |
| **SSG**   | Build time → static HTML               | Content that rarely changes — see [SSG](/docs/ssg)                                                   |
| **SPA**   | In the browser only                    | Apps behind a login where SEO / first-paint HTML doesn't matter                                      |
| **ISR**   | Cached SSR with stale-while-revalidate | High-traffic pages that tolerate brief staleness — see [below](#isr-incremental-static-regeneration) |

Per-route override: any route file may `export const renderMode = 'ssg' | 'ssr' | 'spa' | 'isr'` to opt a single route in or out independent of the global mode (see [Per-route renderMode](#per-route-rendermode-override)).

## Setup

The minimum:

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'

export default {
  plugins: [pyreon(), zero({ mode: 'ssr' })],
}
```

Build → run:

```sh
$ vite build
[zero:ssr] Built dist/server/entry-server.js [adapter: node] (synthetic entry)

$ node dist/index.js
#   ⚡ Zero production server running on http://localhost:3000
```

The build emits, before the adapter stages it:

- `dist/` — the client bundle (HTML shell + JS / CSS assets / static files)
- `dist/server/entry-server.js` — the compiled SSR handler
- `dist/server/template.html` — the built `index.html` (with its hashed client `<script>`) copied next to the bundle so the production handler hydrates

The configured adapter then **restructures** this tree for its target platform (see [Adapter dispatch](#adapter-dispatch)). With the default `node` adapter the runnable artifact is `dist/index.js` (an `http` server wrapper), with the client staged into `dist/client/` and the bundle into `dist/server/`.

:::warning{title="The default adapter changes the run command"}
The build log line `[zero:ssr] Built dist/server/entry-server.js` reports where the *bundle* landed — not how you *run* it. The `node` adapter emits a `dist/index.js` HTTP wrapper (run `node dist/index.js`), the `bun` adapter emits `dist/index.ts` (run `bun run dist/index.ts`), and the CDN adapters produce platform-native entry points. Run the artifact the adapter produced, not the raw bundle.
:::

## The synthetic-vs-user-entry contract

The framework looks for `src/entry-server.ts` and uses **that file** as the SSR bundle entry when present, in `zero dev` and in the build (or a `.tsx` or `.js` file of that name that is a server: it has a default export and imports from `@pyreon/zero` or `@pyreon/server`; the build says when it does not use one). An app with a server has one of them: two are an error. Author it when you need to:

- pass the ISR options that are functions (`cacheKey`, `responseFilter`, `store`, `tagsForRequest`, `revalidateRequest`) in `config.isr`
- ship request middleware (`loggerMiddleware()`, `corsMiddleware()`, per-path `cacheMiddleware({ rules })` overrides from `@pyreon/zero/cache`; [security headers](/docs/zero#security-headers) and [compression](/docs/zero#compression) are on without any; every page is otherwise `private, no-cache`, and letting a CDN keep ISR pages is the opt-in `isr.sharedCache`, see [Zero → ISR](/docs/zero#isr-incremental-static-regeneration-runtime))
- configure `actions: { corsOrigins, allowMissingOrigin, bodyLimit }`
- purge ISR pages from a webhook: export the server under a name, see [Imperative invalidation](#imperative-invalidation)
- put a function of your own around the whole server, see [A function around the server](#a-function-around-the-server)

```ts title="src/entry-server.ts"
import { routes } from 'virtual:zero/routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { apiRoutes } from 'virtual:zero/api-routes'
import { createServer } from '@pyreon/zero/server'
import { loggerMiddleware } from '@pyreon/zero/logger'

export default createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  middleware: [loggerMiddleware()],
})
```

If no `src/entry-server.ts` exists, the framework materializes the canonical shape automatically. The data settings of `zero({ ... })` reach it through the build:

```ts
// synthetic entry — created by ssrPlugin, removed after build
import { routes } from 'virtual:zero/routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { apiRoutes } from 'virtual:zero/api-routes'
import { createServer } from '@pyreon/zero/server'
export default createServer({ routes, routeMiddleware, apiRoutes })
```

The synthetic entry is cleaned up after the build completes. A user-authored `src/entry-server.ts` is **never** removed — the cleanup discipline only deletes files the plugin created.

:::tip{title="Why per-mode env flag"}
The recursive SSR sub-build is gated by `PYREON_ZERO_SSR_INNER_BUILD` (distinct from SSG's `PYREON_ZERO_SSG_INNER_BUILD`). The inner build loads the SAME plugin chain as the outer build, so without a gate the outer plugin's `closeBundle` would re-trigger inside the inner build → infinite loop. Per-mode flag namespaces eliminate the cross-mode flag-leak failure class structurally.
:::

### A function around the server

For something that has to sit outside the whole server, such as an error tracker that wraps the request handler, use `wrapServer` from `@pyreon/server`:

```ts title="src/entry-server.ts"
import { wrapServer } from '@pyreon/server'

const server = createServer({ routes, routeMiddleware, apiRoutes })

export default wrapServer(server, (req) => tracker.wrapRequest(req, () => server(req)))
```

The result is a server like the one you passed: its purges are on it, and `zero dev` runs its middleware. A plain function hides both, and `zero dev` says so. `zero dev` renders the pages itself, so it does not call your function. For a request logger, a header or a redirect, use [middleware](#where-configuration-lives) instead.

## Loaders

Route files export a `loader` that runs at SSR time before rendering. The result is serialized into the HTML, then hydrated on the client so the first render has the data without a fetch waterfall. The same loader runs on client-side navigation and at SSG build time — one data-loading API across every mode.

```tsx title="src/routes/posts/[id].tsx"
import { useLoaderData } from '@pyreon/router'
import type { LoaderContext } from '@pyreon/zero'

interface PostData {
  post: { title: string; body: string }
}

export const loader = async ({ params }: LoaderContext): Promise<PostData> => {
  const res = await fetch(`https://api.example.com/posts/${params.id}`)
  return { post: await res.json() }
}

export default function PostPage() {
  const data = useLoaderData<PostData>()
  return (
    <article>
      <h1>{data().post.title}</h1>
      <p>{data().post.body}</p>
    </article>
  )
}
```

`useLoaderData()` returns a reactive accessor, not the data: read `data()` inside JSX, an `effect` or a `computed`. The page stays mounted when its loader data changes under the same loader key (a `router.revalidate()`, a `staleWhileRevalidate` refresh), so a `data()` read once in the component body, or a destructured result, would never see the new value.

Loader data reaches the browser as JSON, so return data, not JSX: JSX returned from a loader does not render after hydration. In development the server logs a warning that names the route and the field.

:::warning{title="useLoaderData takes the DATA type, not typeof loader"}
`useLoaderData<T>()` is generic over the loader's *return* type (`useLoaderData<PostData>()`), not the loader function (`useLoaderData<typeof loader>()` does not infer correctly). Declare the loader's return shape as a named type and pass it to both `loader(): Promise<T>` and `useLoaderData<T>()`.
:::

### LoaderContext shape

The argument every loader receives is `LoaderContext` (re-exported from `@pyreon/zero` and `@pyreon/router`):

| Field     | Type                       | Notes                                                                                                          |
| --------- | -------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `path`    | `string`                   | Path of the page the loader runs for, without the base, the query and the hash |
| `params`  | `Record<string, string>`   | URL params from the route pattern (`/posts/[id]` → `params.id`)                                                |
| `query`   | `Record<string, string>`   | Parsed query string as a plain object (NOT a `URLSearchParams`). A route with a [`search`](/docs/router#search) gets `search`, the checked and typed values, instead                                                |
| `signal`  | `AbortSignal`              | Aborted when a newer navigation supersedes this one — pass to `fetch(url, { signal })` to cancel stale loads   |
| `request` | `Request \| undefined`     | The incoming Web `Request`. Read cookies / `Authorization` here. **Populated only during SSR** — `undefined` on every client-side navigation |

`redirect` and `notFound` are **not** members of `LoaderContext` — they are standalone functions imported from `@pyreon/router` (see below).

### Per-request auth

```ts
// src/routes/dashboard.server.ts
import { redirect } from '@pyreon/router'

export async function serverLoader({ request }: { request?: Request }) {
  const session = request?.headers.get('cookie')?.match(/(?:^|; ?)session=([^;]+)/)?.[1]
  if (!session) redirect('/login') // throws — nothing after this runs
  return { user: await fetchUser(session) }
}
```

Read the session in a [server loader](/docs/zero#server-loaders) (`dashboard.server.ts`, beside `dashboard.tsx`), not in a plain `loader`. A plain loader also runs in the browser on client-side navigations, where `request` is `undefined`, so this check would send a signed-in user to `/login` on their first client navigation. A server loader runs on the server for client navigations too (through Zero's data endpoint, with the browser's cookies), and a `redirect()` thrown there becomes a client-side navigation.

`redirect(url, status?)` throws a redirect error (it returns `never`); writing `redirect(...)` IS the throw, you do not need `throw` in front of it. Default status is `307` (Temporary Redirect, method-preserving); pass `301`/`308` for permanent moves or `302`/`303` to force GET on the target.

`notFound(message?)` throws the not-found error. From a loader or `serverLoader` the page renders the nearest `notFoundComponent` / `_404.tsx` inside its layouts and the response is HTTP `404` (never a 500); the hydrating client and client-side navigations resolve the same not-found page.

### Loader-thrown redirects

The SSR pipeline catches `redirect()` BEFORE rendering — no layout HTML is sent to the client. The handler returns a real HTTP `302` / `307` response with a `Location:` header. Server-side, this is the only way to redirect without leaking authenticated UI structure to anonymous users (an `onMount` + client navigate briefly paints the auth-gated layout first).

## Server rendering and per-visitor data

In a browser, one JavaScript process serves one person. On a server, **one process serves every visitor**, and it serves them at the same time: while request A waits for its database, request B renders. A module is evaluated once per process, so anything a module creates (a `signal`, a `Map`, a cache, a client object) or a module-level `let` that code assigns is **one value for every visitor**. Code that is correct in a browser can therefore show one user's data to another on a server:

```ts
// src/lib/current-user.ts: correct in a browser, a data leak on a server
import { signal } from '@pyreon/reactivity'

export const currentUser = signal<{ name: string; email: string } | null>(null)
```

```tsx
// src/routes/_layout.tsx
import type { LoaderContext } from '@pyreon/zero'
import { currentUser } from '../lib/current-user'

export const loader = async ({ request }: LoaderContext) => {
  currentUser.set(await fetchUser(request)) // request A writes alice...
  return null
}
// ...and request B, rendering while A's loader awaited, reads alice. So does
// every request that renders before B's own loader overwrites it.
```

The leak has four ways out, and each is worse than the last:

1. **The HTML.** Request B renders alice's name and email.
2. **The page state.** Whatever is serialised for hydration (store state, dehydrated queries) carries alice's data into B's page source, even where the page does not display it.
3. **A cache.** Behind ISR or a CDN, the page B received is stored and served to every later visitor until it expires.
4. **Memory.** A module-level cache keyed by user grows for the life of the process.

### What Pyreon scopes per request for you

During a server render (`createServer`, `createHandler`, `renderPage`, `renderToString` / `renderToStream`, and any code inside `runWithRequestContext` from `@pyreon/runtime-server`), these are per request without any setup:

| What | On the server |
| --- | --- |
| Route loaders and the render | run inside the request; a loader's `request` is that visitor's `Request`, and reading it (like `currentRequest()`) makes the page per-visitor |
| `provide()` / `useContext()` | a per-request context stack |
| `@pyreon/store` stores (`defineStore`, `defineSchemaStore`) | each request gets its own instance of every store (`@pyreon/runtime-server` installs the per-request registry when `@pyreon/store` is loaded); the state is serialised into that request's page unless the store is defined with `{ ssr: false }` |
| `QueryClient` from `@pyreon/query` (0.56) | every method runs on that request's own client, which starts empty and is dropped when the request ends, so a module-level client is safe in renders and loaders (see [one client per request on the server](/docs/query#one-client-per-request-on-the-server)) |
| `@pyreon/storage` hooks (`useStorage`, `useCookie`, …) and `@pyreon/state-tree` `asHook()` instances | per-request registries, installed the same way as the store's (the cookie source is not: see below) |
| `effect()` / `computed()` created during the render | owned by the request and stopped when it ends |
| A module-level `computed()` that reads something of the current request (context, a store, the request, the query cache) | one value per request; a render that starts while another one of the same request is still open (an e-mail inside a page) has its own |
| `useHead()` | collected per render |
| `createUniqueId()` | counts from 1 in every request |
| styler CSS | one style collection per request inside `runWithRequestContext` or `renderToStream`, so under `createHandler`, `createServer` and Zero; a bare `renderToString` with no surrounding request context writes to the shared style buffer, which you read right after it returns |
| router hooks (`useRoute()`, `useParams()`, …) | read the request's router, never a module-level fallback |
| `useSecureStorage()` | inert: reads return `null`, writes return `false` |

### What is not scoped

- **Your own module state.** A `signal`, the override a module-level `linked()` gets from `.set()`, a `Map`, array, class instance or `let` at module scope, and anything a module-level object holds, is shared. That includes a client from another library (a TanStack `QueryClient` imported from `@tanstack/query-core`, an Apollo or urql client) created at module scope.
- **Data from middleware to the page through anything but `ctx.locals`.** Middleware, API routes and server actions run in the request's own handler scope (their stores and query client are per request), but the page renders in a fresh scope and never sees that state. Pass what the page needs in `ctx.locals`, which makes the request per-visitor.
- **A per-request value you put in a module slot yourself** (a `let currentUser` that your middleware assigns). Read per-request data from the request instead: `currentRequest()` from `@pyreon/server`, `useCookie` (it reads the current request's `Cookie` header; see [`useCookie` SSR support](/docs/storage#ssr-support)), or `ctx.locals`.
- **Module top-level code a request loads through your own `import()`.** Pyreon loads route modules (zero's generated routes, `lazy()` components, server islands, OG images, actions) outside the request, so a module's top-level `registerErrorHandler` or `setSSRColorModeDefault` is startup code. A hand-written `beforeEnter: () => import('./x')` or an `await import()` inside a component or loader cannot be intercepted: that module's top-level code runs in the request that first loads it, so keep startup registrations in modules your server entry imports statically.
- **Work that outlives the request**: a timer, an un-awaited promise, a listener registered on a module-level emitter. It runs after the request ended, or in another request's context.
- **Cached responses.** ISR (and any CDN in front of the server) stores the HTML of one render and serves it to everyone. What is per request during the render is shared once it is cached. See [Cache key](#cache-key-two-trade-offs) and the `htmlAttrs` note below.

### The safe pattern

**1. Read per-visitor data in a server loader, from the request, and render it from the loader's data.** Loader data belongs to one navigation of one visitor: it is serialised into that visitor's page only. Use a [server loader](/docs/zero#server-loaders) (a `.server.ts` sibling of the route), not a plain `loader`: a plain loader also runs in the browser on client-side navigations, where `request` is `undefined`, so a signed-in user would render as a guest after the first navigation, and whatever it imports (`fetchUser`, a database client) would be bundled for the browser. A server loader runs in-process during SSR and, on a client navigation, behind Zero's data endpoint with the browser's cookies, so `request` is the visitor's request in both cases:

```ts
// src/routes/account.server.ts: runs only on the server, never ships to the browser
export async function serverLoader({ request }: { request?: Request }) {
  const session = request?.headers.get('cookie')?.match(/(?:^|; ?)session=([^;]+)/)?.[1]
  return { user: session ? await fetchUser(session) : null }
}
```

```tsx
// src/routes/account.tsx
import { useLoaderData } from '@pyreon/router'

interface AccountData {
  user: { name: string } | null
}

export default function Account() {
  const data = useLoaderData<AccountData>()
  return <p>Signed in as {() => data().user?.name ?? 'a guest'}</p>
}
```

**2. Keep shared client state in request-scoped primitives, not in module variables.** A `defineStore` store or a `@pyreon/query` client is per request on the server and one instance in the browser, so the same module works in both places. A store that holds a secret (a session token, an access token) is defined with `{ ssr: false }`, so it is never written into the page:

```ts
import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'

export const useSession = defineStore('session', () => ({ token: signal('') }), { ssr: false })
```

**3. Share public data on purpose, and only public data.** Data that is the same for every visitor (site configuration, navigation, feature flags) may be shared across requests: memoise the value at module scope, or give it a `@pyreon/query` client created with `shareAcrossRequests: true` (see [public data for every request](/docs/query#public-data-for-every-request)). Never put anything that depends on the visitor in either.

**4. Middleware, API routes and server actions are scoped for you.** Under `createHandler` and Zero they run in a scope of their own for each request, so their stores and your module-level query client belong to that request. The page renders in a separate scope: pass what it needs in `ctx.locals`. A server of your own opens the scope itself:

```ts
import { runWithRequestContext } from '@pyreon/runtime-server'
import { getQueryClient } from './lib/query-client'
import { fetchMe } from './lib/users'

export function me(request: Request): Promise<Response> {
  return runWithRequestContext(
    async () => {
      // In here the module-level client is this request's own.
      const user = await getQueryClient().fetchQuery({ queryKey: ['me'], queryFn: () => fetchMe(request) })
      return Response.json(user)
    },
    { request },
  )
}
```

**5. Do not cache personalised pages.** With the default ISR key, a request that carries a `Cookie` or `Authorization` header is not cached (`x-isr-cache: BYPASS`). Keep that: do not set `Cache-Control: public` on a page that renders per-visitor data. A page that reads the visitor while it renders (a loader reading `request`, `currentRequest()`, `useCookie`, `ctx.locals` with visitor data) is per-visitor: ISR never stores or serves it, whatever the `cacheKey`, so serve such routes with `mode: 'ssr'`. Do not derive `useHead({ htmlAttrs })` (for example `lang` from `Accept-Language`, or a theme class from a cookie) on an ISR route either: the attributes are part of the cached HTML, so every visitor gets those of the render that filled the cache. Put the locale in the URL instead (zero's `i18n` routes).

**6. Capture what late work needs.** If something must run after the response (an analytics call, a cache warm-up), copy the values it needs into its closure before the request ends; do not read a store, a query client or `useContext()` from it.

A quick check for a server-rendered app: search for `signal(`, `new Map(`, `new QueryClient(`, `createClient(` and `let ` at the top level of modules that the server imports, and for each one ask whether it can ever hold something that depends on the visitor.

## ISR (Incremental Static Regeneration)

`mode: 'isr'` wraps the SSR handler with a stale-while-revalidate in-memory cache. The first request for a key MISSes and renders fresh; subsequent requests within the revalidation window serve the cached HTML as a HIT; once stale, the cached HTML is still served immediately while a fresh render runs in the background (the next request gets the updated entry). When that render finds the page gone, because its loader answers `notFound()` or `redirect()` or its route was removed, the entry is deleted and the next request gets that answer. A server error keeps the entry.

The settings that are data go in `zero({ ... })`:

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'

export default {
  plugins: [
    pyreon(),
    zero({
      mode: 'isr',
      isr: {
        revalidate: 60, // seconds before a cached entry is considered stale
        maxEntries: 1000, // LRU cap on the in-memory cache (default 1000)
        // a page is stored under its path and what its route's `search` reads;
        // without a `search`, under `url.pathname + url.search`
      },
    }),
  ],
}
```

The options that are functions (`cacheKey`, `responseFilter`, `store`, `tagsForRequest`, `revalidateRequest`) need the server entry; see [where configuration lives](#where-configuration-lives):

```ts title="src/entry-server.ts"
import { routes } from 'virtual:zero/routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { apiRoutes } from 'virtual:zero/api-routes'
import { createServer } from '@pyreon/zero/server'

export default createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  config: {
    isr: {
      revalidate: 60,
      cacheKey: (req) => new URL(req.url).pathname,
    },
  },
})
```

### ISRConfig reference

`isr: { ... }` takes the same fields in `zero({ ... })` and in `createServer({ config })`; the functions among them work only in `createServer`. Every field is optional.

| Field                 | Type                                            | Default               | Purpose                                                                              |
| --------------------- | ----------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------ |
| `revalidate`          | `number \| false`                               | `60`                  | Seconds before a cached entry is considered stale; `0` never caches, `false` caches until a purge |
| `maxEntries`          | `number`                                        | `1000`                | LRU cap on the default in-memory store. Pages of addresses with a query take at most a fifth of it, also in a `store` of your own                 |
| `cacheKey`            | `(req) => string \| 'path-only'`                | `pathname + search`   | Cache-key derivation (see [Cache key](#cache-key-two-trade-offs)). `'path-only'` keys by pathname and ignores the query string, except for what a route's `search` reads; it does not count as a custom key for the credential checks below |
| `store`               | `ISRStore`                                       | in-memory `Map`       | Pluggable backing store (Redis / KV / filesystem)                                    |
| `tagsForRequest`      | `(req) => string[] \| Promise<string[]>`        | none                  | Tags recorded at cache-set time for `revalidateTag` group invalidation               |
| `revalidateTimeoutMs` | `number`                                        | `30000`               | Max wall-time for one background revalidation, its body included, before it's abandoned + aborted; also how long requests wait for a page that another request renders, how long that render goes on after its visitor left, and how long a purge waits for a store write in progress |
| `revalidateRequest`   | `(req) => Request \| null`                      | the original request  | Construct the request used for background revalidation; `null` removes the stored page, and the next visitor gets a new one |
| `responseFilter`      | `(res) => Response \| null`                     | none                  | Final say on cacheability; `null` bypasses cache for that render                     |
| `expireOnTimeout`     | `boolean`                                       | `false`               | On a background-revalidation timeout, drop the stale entry so the next request renders fresh (default keeps serving stale) |

### Cache key — two trade-offs

A page whose route declares a [`search`](/docs/router#search) is stored under its path and what that `search` reads of the query, so `?utm_source=x` makes no page of its own. Any other page is stored under `url.pathname + url.search` (`/posts?id=42` and `/posts?id=99` are two pages). **Cookies and `Authorization` headers are NOT included by default.**

**A function in front of the handler that writes a value of the visitor into the URL** (a language, a tenant, the value of a header): return that value as part of the `cacheKey`, so every value has pages of its own.

```ts
cacheKey: (req) => `${new URL(req.url).pathname} ${req.headers.get('x-tenant') ?? ''}`
```

A value that a visitor can choose comes after a separator that the part before it cannot contain. A path has no space, so two tenants never share a page here. `revalidateNow` takes the whole key: `server.revalidateNow('/news acme')` drops the page of one tenant. For the page of every tenant, [tag it](#imperative-invalidation) and call `revalidateTag`.

:::warning{title="Credentialed requests are not cached with the default key"}
With the default key (or `'path-only'`), a request that carries a `Cookie` or `Authorization` header is not cached — it is passed through with `x-isr-cache: BYPASS` — unless the page itself sets `Cache-Control: public` (one that middleware sets does not count). This prevents one user's personalized render from being replayed to others.

A `cacheKey` function lifts that refusal, but it does **not** make a personalized page cacheable. A render that read the visitor — a loader reading `ctx.request`, `currentRequest()`, `useCookie`, the session, or `ctx.locals` holding visitor data — is per-visitor, and ISR never stores or serves it, whatever the key: the framework cannot know the key covers everything the render read, and `cacheKey: (req) => new URL(req.url).pathname` (a key for an app that ignores queries) would otherwise store one user's page for everyone. Serve personalized routes with `mode: 'ssr'`, or keep the page the same for everyone (gate in route middleware, personalise a server island) so ISR can cache it.
:::

:::warning{title="Analytics parameters fill the cache"}
On a route without a `search`, analytics tokens (`utm_*`, `fbclid`, `gclid`, `mc_eid`) make one cache entry per click variant. Give a page that reads its query an `export const search`: parameters it does not read then make no page of their own. For an app that ignores queries altogether:

```ts
isr: { revalidate: 60, cacheKey: 'path-only' }
```

Pages of addresses with a query take at most a fifth of `maxEntries`, so they never push out the pages of your paths.
:::

A one-time dev-mode warning fires at handler init when no `cacheKey` is configured — it names both fixes inline. It is deduped per handler instance and tree-shakes out of production builds. The warning for a refused credentialed request is different: it fires in production too (once per handler), because it signals a live misconfiguration.

### What is and isn't cached

The handler refuses to cache a render whose response matches any of these disqualifiers — the entry is passed through verbatim with an `x-isr-cache: BYPASS` header and is NOT stored, so it can't be replayed as a `200` to later visitors:

- non-`2xx` status (transient errors / redirects)
- a `Set-Cookie` header (per-user session state)
- `Cache-Control: private | no-store | no-cache` (RFC 7234)
- a `Content-Type` other than `text/html` (API routes and data/fragment endpoints)
- a `Content-Security-Policy` header carrying a `'nonce-…'` (a nonce must not be replayed)
- an `Authorization` response header

Without a custom `cacheKey` function (the default key or `'path-only'`), additionally:

- any `Vary` token other than `Accept-Encoding` — `Vary: Cookie | Authorization | *` and also `Origin`, `Accept-Language`, …, since the key does not include them
- a request that carried `Cookie` or `Authorization`, unless the page itself sets `Cache-Control: public`; one that middleware sets does not count

`responseFilter` is the final-say override — return the response to cache it, or `null` to bypass:

```ts
isr: {
  revalidate: 60,
  responseFilter: (res) => (res.headers.get('x-page-type') === 'marketing' ? res : null),
}
```

### Response headers

Every ISR response carries diagnostics:

| Header        | Values                          | Meaning                                                      |
| ------------- | ------------------------------- | ----------------------------------------------------------- |
| `x-isr-cache` | `MISS`                          | Rendered fresh and stored (first request for the key)       |
|               | `HIT`                           | Served from cache, still fresh                               |
|               | `STALE`                         | Served from cache past the window; a background re-render fired |
|               | `BYPASS`                        | Not cacheable (see disqualifiers) — passed through verbatim |
| `x-isr-age`   | seconds                         | Age of the served cache entry                               |

### Pluggable backing store

The default in-memory `Map` is per-process. Multi-instance deploys (load-balanced Node, autoscaled containers) need a SHARED store so a revalidation in one instance is visible to all. Any object matching the `ISRStore` interface from `@pyreon/zero/server` works:

```ts
import type { ISRStore } from '@pyreon/zero/server'
import Redis from 'ioredis'

const redis = new Redis()
const store: ISRStore = {
  async get(key) {
    const v = await redis.get(`isr:${key}`)
    return v ? JSON.parse(v) : undefined
  },
  async set(key, entry) {
    await redis.set(`isr:${key}`, JSON.stringify(entry), 'EX', 86400)
  },
  async delete(key) {
    await redis.del(`isr:${key}`)
  },
}

// in src/entry-server.ts
createServer({ routes, config: { mode: 'isr', isr: { revalidate: 60, store } } })
```

The store interface accepts BOTH sync and async returns — the in-memory default stays cheap (no Promise allocation per request), while a Redis store returns its native promises. When `store` is set, it owns its eviction and the lifetime of its entries; `maxEntries` then only limits the pages of addresses with a query, and each process counts those it stores and serves. So give the entries of a shared store a lifetime, as `EX` does above. Keep every field of an entry. `delete`, `clear`, `setTags`, and `keysByTag` are optional; omitting them disables the corresponding imperative-invalidation method (which then throws a clear error naming the missing method).

For single-box node/bun deploys, the framework ships **`createFsStore(dir)`** — one JSON file per entry plus a tag-index sidecar, so the cache survives server restarts (the in-memory default means every restart is a cold cache + a thundering herd on your origin):

```ts
import { createFsStore } from '@pyreon/zero/server'

createServer({
  routes,
  config: { mode: 'isr', isr: { revalidate: 60, store: createFsStore('.cache/isr') } },
})
```

Both shipped stores (`createMemoryStore`, `createFsStore`) implement the full surface including tag support; `createFsStore` is per-box, so multi-instance deploys still want a shared Redis / KV store.

`createFsStore` is bounded like the memory store: at most `maxEntries` entries (default `1000`, `createFsStore(dir, { maxEntries: 5000 })` to change it), least recently used evicted first together with its tags. The cap survives restarts: a new store counts what is already in the directory. Under the default cache key every distinct query string of a page without a `search` is a separate entry, and all pages with a query take at most a fifth of `maxEntries` — see the `cacheKey` advice below.

### Imperative invalidation

A server has one page cache, and its purges are methods of the server that `createServer` returns. Call them from a webhook when a page changed, so visitors get the new page before its window ends:

| Method                  | Returns                       | Drops                                                                            |
| ----------------------- | ----------------------------- | -------------------------------------------------------------------------------- |
| `revalidateNow(page)`   | `{ dropped: boolean }`        | The page of an address, given as a visitor opens it: with `base` and the query (the next request for it MISSes and re-renders fresh) |
| `revalidateAll()`       | `void`                        | Every entry (requires a store implementing `clear()`)                            |
| `revalidateTag(tag)`    | `{ dropped: number }`         | Every entry carrying `tag` (requires a store implementing `setTags`/`keysByTag`) |

`revalidateNow` finds a page the way it was stored. On a route with a `search`, `/orders?page=1` and `/orders?utm_source=x` drop the page `/orders` when 1 is the default page, and `/orders?page=2` stays. The path may be written in any usual way: `/news/`, `//news` and `/%6eews` drop the page `/news`. With a `cacheKey` function, give it a key that function returns: every page under the key goes, also those with a query, and those that another server or an earlier run put into the same store.

When a stored page cannot be dropped, or nothing can be stored under what you gave, the answer has a `problem`: a text that says why. So does an address given in place of a key of your `cacheKey`, when the page of that address is stored under its key.

A `search` can read one meaning from several texts that it does not write back the same way, for example a list or a date. Such a page can be stored more than once, and `revalidateNow` drops the one whose address you give. Tag these pages and use `revalidateTag`.

A purge also covers the renders in progress. Once its promise resolves, the page of a render that started before the purge is not in the store, whether it was still rendering, streaming its body or being written, and the next visitor's request is a cold render that does not wait for the earlier one. `revalidateTag` asks `tagsForRequest` about the requests being rendered, so a page counts before it was ever stored; a lookup that fails, or does not answer within `revalidateTimeoutMs`, counts as tagged.

When the store cannot delete a page, a purge still tries all the others, then rejects: `revalidateNow(page)` when that page is still there, `revalidateTag` when one of its pages is, or one an earlier purge left behind (it may carry the tag), and `revalidateAll` when `clear` fails. Call the purge again on the same instance; otherwise use `revalidateNow(page)` or `revalidateAll()`. The instance remembers the page, and every later purge of any kind tries it again, until a delete works or a new render replaces it (a `revalidateNow` for another page logs an error when that fails, and still resolves). It remembers up to 10,000 such pages, in memory. At that number it logs an error once and from then on forgets the oldest first; only `revalidateNow` for that page and `revalidateAll` reach a forgotten one.

It has four limits:

- **A store write that takes longer than `revalidateTimeoutMs`.** The purge stops waiting for it. The page is taken out when the write lands, so it can be in the store for a moment after the purge resolved.
- **A custom store without `delete`.** `revalidateNow` and `revalidateTag` cannot take a page out of it: a stored page stays until a revalidation replaces it or the store evicts it, and they report `dropped: false` and `0`, with a `problem`. A render that was not being written yet is still not stored. `revalidateAll` needs only `clear`.
- **Another process.** The purge covers the instance you call. Another one that shares the store can still finish a render it started earlier, so notify every instance.
- **The clocks of servers that share a store.** A purge of a `cacheKey` key stores its time, and older pages with a query under that key do not count any more. A page from a server whose clock is ahead can count as newer than the purge.

Tag-based invalidation is the webhook-ergonomic unit — "a post changed → drop every page that rendered posts" — without enumerating concrete paths. Record tags at cache-set time with `tagsForRequest`, then drop by tag:

```ts title="src/entry-server.ts"
import { routes } from 'virtual:zero/routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { apiRoutes } from 'virtual:zero/api-routes'
import { createServer } from '@pyreon/zero/server'

export const server = createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  config: {
    isr: {
      tagsForRequest: (req) => (new URL(req.url).pathname.startsWith('/blog') ? ['posts'] : []),
    },
  },
})

export default server
```

```ts title="src/routes/api/posts-changed.ts"
import { server } from '../../entry-server'

export async function POST({ request }: { request: Request }) {
  const secret = process.env.CMS_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('Unauthorized', { status: 401 })
  }

  return Response.json(await server.revalidateTag('posts')) // → { dropped: n }
}
```

The same `config.isr` and the same purges serve `mode: 'isr'` and single pages with `export const renderMode = 'isr'` in an SSR app. A server that keeps no page has the methods too, and they find nothing. `zero dev` renders every request, so there is nothing to purge in development.

:::warning{title="No second cache around the server"}
`createISRHandler(createServer({ ... }), options)` stops the build, and the server does not start: a purge of the outer cache would not reach the pages the server keeps itself. Pass the options to `createServer({ config: { isr } })` and turn the cache on with `mode: 'isr'` or a page's `renderMode`. A page that sets its own `renderMode = 'ssr'` is then rendered for every request. `createISRHandler` is for a handler that is not `createServer`'s: a `createHandler` of `@pyreon/server`, or a function of your own.
:::

### From a webhook

`revalidateHandler` is an API route that checks a secret and the path, and then calls `revalidateNow` for you. See [SSG → `revalidateHandler`](/docs/ssg#revalidatehandler).

## Streaming

:::warning{title="Buffered is the default — streaming is opt-in"}
SSR renders in **buffered (`'string'`) mode by default** — the full HTML is produced, then sent in one response. Streaming is **not** automatic. To stream, set `ssr: { mode: 'stream' }` in `zero({ ... })`, or in the `config` of your own `src/entry-server.ts`, which wins over it.
:::

```ts title="src/entry-server.ts"
import { routes } from 'virtual:zero/routes'
import { apiRoutes } from 'virtual:zero/api-routes'
import { createServer } from '@pyreon/zero/server'

export default createServer({
  routes,
  apiRoutes,
  config: { ssr: { mode: 'stream' } },
})
```

In streaming mode the server sends `<head>` and the shell first (see [the head in a streamed page](#the-head-in-a-streamed-page)), and then the content of each `<Suspense>` as soon as its data is there:

```tsx
import { Suspense } from '@pyreon/core'

export default function ProductPage() {
  return (
    <Layout>
      {/* In the first part */}
      <Hero />
      <Suspense fallback={<RelatedSkeleton />}>
        {/* Follows when its data is there */}
        <RelatedProducts />
      </Suspense>
    </Layout>
  )
}
```

A visitor sees the first part of the page before the slow data is there, and one slow `<Suspense>` does not hold back the others. A boundary that has no content after 30 seconds keeps its fallback. When the visitor leaves, the Node runner aborts the request's `signal` and stops the render. On a slow connection it waits until the browser has read a part before it writes the next one.

A server of your own can stream without the handler. `renderToStream` yields UTF-8 bytes, so it is the body of a `Response` on every runtime (before 0.60 it yielded strings, which Node refuses):

```tsx
import { renderToStream } from '@pyreon/runtime-server'

return new Response(renderToStream(<App />, { signal: request.signal }), {
  headers: { 'content-type': 'text/html; charset=utf-8' },
})
```

To read it as text, pipe it through a `TextDecoderStream`.

### The head in a streamed page

`<head>` is in the first part of the page and cannot be changed after that. The server sends this part at the first wait outside `<Suspense>` (an async component, a `lazy()` component whose code is still loading, or a promise as a child), after the first 4 KB, or at the end of the shell, whichever comes first.

What a component registers with `useHead()` later reaches the browser in a small inline script. Crawlers and link previews that run no scripts never see it. So register a page's title and SEO tags **before its first await and outside Suspense**. Put an async component that stands before the page, for example in the layout, in `<Suspense>`:

```tsx
import { Suspense } from '@pyreon/core'
import { useHead } from '@pyreon/head'

export default function ProductPage(props: { product: { name: string; summary: string } }) {
  // In the first part of the page: crawlers see it.
  useHead({
    title: props.product.name,
    meta: [{ name: 'description', content: props.product.summary }],
    script: [{ key: 'consent', children: 'window.consentDefaults = { ads: false }' }],
  })
  return (
    <Layout>
      <Hero />
      <Suspense fallback={<RelatedSkeleton />}>
        {/* A useHead() in here arrives later, by script: fine for extras, not for SEO. */}
        <RelatedProducts />
      </Suspense>
    </Layout>
  )
}
```

Give each inline script in the head its own `key` (`script: [{ key: 'consent', children: '…' }]`), so that a late one is added and does not replace the first. Do not set the title in a Suspense fallback. All rules, also for CSP nonces and for content that fails: [Head → Streaming SSR](/docs/head#streaming-ssr).

The stylesheets and preloads of your template, and those of the page, are in the first part too. They leave when the loaders of the route are done and about 4 KB of HTML, or less, is rendered.

:::note{title="ISR stays buffered regardless"}
The SWR cache stores complete response bodies, so caching a stream would either drain it (defeating streaming) or store nothing (defeating caching). `mode: 'isr'` therefore always renders in buffered mode — including per-route `renderMode: 'isr'` routes inside an otherwise-streaming app, which transparently use a separate buffered handler.
:::

## Per-route renderMode override

Any route file can override the global mode independently. The effective mode for a path is the nearest matched record that declares one (a page's own declaration beats its layout's, and a layout's cascades to descendants), falling back to the app-level `mode`:

```tsx title="src/routes/blog/index.tsx"
// This page is statically prerendered even though the app is mode: 'ssr'
export const renderMode = 'ssg'

export default function BlogIndex() {
  /* ... */
}
```

Available values: `'ssr' | 'isr' | 'ssg' | 'spa'`. Common patterns:

- `mode: 'ssr'` globally, `renderMode: 'ssg'` on marketing pages → fast static landing pages served from disk
- `mode: 'ssr'` globally, `renderMode: 'spa'` on a client-heavy editor route → ship the CSR shell, render client-side
- `mode: 'isr'` globally, `renderMode: 'ssr'` on a dashboard → per-route cache bypass

:::warning{title="A static app cannot opt routes UP to a server mode"}
The direction matters. A server-mode app (`mode: 'ssr'` / `'isr'`) can opt routes DOWN to `'ssg'` / `'spa'`. But under `mode: 'ssg'` or `'spa'` — which builds a static deploy with **no server** — a route declaring `renderMode: 'ssr'` or `'isr'` is a hard **build error** (`assertModesSupported` throws, naming the offending route + the fix). There is nothing to render it at request time. Fix: set the global mode to `'ssr'` / `'isr'` so a server bundle is emitted — per-route `'ssg'` / `'spa'` declarations keep those routes static.
:::

When NO route declares a divergent mode, the build and runtime both take the zero-change fast path (the plain app-level handler). One resolver (`resolveRenderModeForPath`) is shared by the build and the runtime, so the prerendered set and the request-time dispatch can never disagree.

## 404 handling

A `src/routes/_404.tsx` (or `_not-found.tsx`) is auto-registered as the not-found component. SSR returns HTTP `404` for unmatched URLs and renders the component **inside the parent layout's chrome** (header, sidebar, navigation, `<PyreonUI>` provider) via the same router-driven render path as regular pages.

```tsx title="src/routes/_404.tsx"
import { Meta } from '@pyreon/zero'

export default function NotFound() {
  return (
    <>
      <Meta title="Page not found" />
      <main>
        <h1>404 — Page not found</h1>
        <p>The page you requested doesn't exist.</p>
      </main>
    </>
  )
}
```

:::info{title="Framework auto-injects noindex"}
The framework injects `<meta name="robots" content="noindex, nofollow">` into every emitted 404 HTML — runtime AND build-time. The `<Meta>` component's default of `'index, follow'` is correct for regular pages but wrong on a 404. A deliberate `<Meta robots="noindex, ...">` in your `_404.tsx` is preserved. See [SSG → 404 handling](/docs/ssg#_404tsx-host-routing) for the host-routing requirement under prefixed URLs.
:::

## Adapter dispatch

After the SSR bundle lands, the configured adapter's `build({ kind: 'ssr', serverEntry, clientOutDir, outDir, config, assetsDir })` runs. Each adapter **stages** the client + server into the layout its platform expects and writes the platform's entry point + routing config. Select the adapter by name or by constructed instance:

```ts title="vite.config.ts"
import zero from '@pyreon/zero/server'
import { vercelAdapter } from '@pyreon/zero/server'

// string form:
zero({ mode: 'ssr', adapter: 'vercel' })
// instance form (what the scaffolds emit):
zero({ mode: 'ssr', adapter: vercelAdapter() })
```

| Adapter      | Client staged to              | Server staged to               | Entry point + config emitted                                  |
| ------------ | ----------------------------- | ------------------------------ | ------------------------------------------------------------- |
| `node`       | `dist/client/`                | `dist/server/`                 | `dist/index.js` (`http` server) + `dist/package.json`         |
| `bun`        | `dist/client/`                | `dist/server/`                 | `dist/index.ts` (`Bun.serve`)                                 |
| `vercel`     | `.vercel/output/static/`      | `.vercel/output/functions/ssr.func/` | `index.js` + `.vc-config.json` (nodejs22.x) + `config.json` (v3) |
| `cloudflare` | dist root (left flat)         | `dist/_server/`                | `_worker.js` + `_routes.json` + `_headers`                    |
| `netlify`    | `dist/publish/`               | `dist/netlify/functions/_server/` | `netlify/functions/ssr.mjs` + `netlify.toml`               |
| `static`     | `outDir` (no restructuring)   | —                              | none. Fails when a page is not prerendered                    |

:::warning{title="`static` has no server"}
With `mode: 'ssr'` or `'isr'` and the `static` adapter, the build fails and names every page that is not prerendered, because nothing could answer its URL. Prerender the page (`export const renderMode = 'ssg'`), or choose an adapter with a server. When every page is prerendered, the output is the same as with `mode: 'ssg'` and has no server bundle. For a static site, use `mode: 'ssg'`: see [SSG](/docs/ssg).
:::

:::warning{title="Adapter throws are NOT rethrown"}
If the adapter's `build()` throws, the framework logs the error but the SSR bundle remains on disk at `dist/server/entry-server.js`. This is intentional — a buggy adapter can't hide a successful SSR build from CI, and you can still hand-deploy the bundle even if `vercel deploy` would fail. (The SSR *bundle build* failing, by contrast, IS fatal.)
:::

Hashed assets under `/<assetsDir>/` (default `/assets/`) get a 1-year `immutable` cache; HTML always revalidates; other static files get a short default. The CDN adapters scope this rule to `<base><assetsDir>` so subpath / custom-`assetsDir` deploys still cache correctly. The self-hosted node/bun servers serve files by raw pathname (no base-stripping), so a subpath deploy isn't supported there.

## Per-platform deployment

### Node (self-host)

```sh
$ vite build           # adapter defaults to node
$ node dist/index.js   # http server; honors $PORT (default 3000)
```

The emitted server serves static + prerendered files first, falling through to the SSR handler. Routes declaring `renderMode = 'ssg'` are listed in `server/_pyreon-ssg-paths.json` and served straight from disk (no SSR render), a slash at the end of the address or not; a missing file falls through to SSR gracefully.

### Bun (self-host)

```sh
$ vite build              # with adapter: 'bun'
$ bun run dist/index.ts   # Bun.serve; honors $PORT (default 3000)
```

```ts title="vite.config.ts"
import { bunAdapter } from '@pyreon/zero/server'
zero({ mode: 'ssr', adapter: bunAdapter() })
```

### Vercel

`adapter: 'vercel'` produces `.vercel/output/` (Build Output API v3): client assets in `static/`, the SSR serverless function in `functions/ssr.func/` (runtime `nodejs22.x`), and a `config.json` routing the asset prefix to long-cache and everything else to the function. Each build removes `static/` and `functions/` and writes them again, and leaves the rest of `.vercel/output` alone. Files that belong to every deployment go into `public/`. Vercel gets no `node_modules`, so the function holds the npm packages your server imports. A package with a native addon (a `.node` file), or one that reads its own files at run time, does not work there. Deploy with `vercel deploy` or push to a connected Git repo.

```ts title="vite.config.ts"
import { vercelAdapter } from '@pyreon/zero/server'
zero({ mode: 'ssr', adapter: vercelAdapter() })
```

`vercelAdapter().revalidate(path)` sends a request to the [`revalidateHandler`](/docs/ssg#revalidatehandler) of your deployment. It reads `VERCEL_DEPLOYMENT_URL` (or `VERCEL_URL`, which Vercel sets) and `PYREON_REVALIDATE_SECRET` (set it in the dashboard).

### Cloudflare Pages

`adapter: 'cloudflare'` leaves the client at the dist root, stages the SSR bundle into `dist/_server/`, and emits `_worker.js` + `_routes.json` + `_headers`. Deploy with `wrangler pages deploy ./dist` or via the Pages git integration.

```ts title="vite.config.ts"
import { cloudflareAdapter } from '@pyreon/zero/server'
zero({ mode: 'ssr', adapter: cloudflareAdapter() })
```

Cloudflare runs in **workerd, not Node**, so two requirements apply:

- **`nodejs_compat` is required.** The SSR bundle imports Node builtins (`node:async_hooks` for per-request context isolation — instantiated at module load, so **without the flag the worker fails to start** — and `node:fs`). The create-zero cloudflare scaffold sets it:

  ```toml title="wrangler.toml"
  compatibility_date = "2026-01-01"
  compatibility_flags = ["nodejs_compat"]
  pages_build_output_dir = "dist"
  ```

  A hand-rolled deploy must set it in the Pages dashboard (Settings → Functions → Compatibility flags) or `wrangler.toml`, or pass `--compatibility-flags nodejs_compat` to `wrangler pages dev`.

- **The SSR template is inlined automatically.** workerd has no filesystem, so the adapter inlines the built `template.html` (with its hashed client `<script>`) into a global in `_worker.js` at build time and reads it from there at runtime — there's nothing to configure. Without this, SSR pages would render but never hydrate (they'd reference the dev client entry). This is transparent; it's documented here only so the larger `_worker.js` is expected.

### Netlify

`adapter: 'netlify'` stages the client to `dist/publish/`, the SSR bundle to `dist/netlify/functions/_server/`, and emits the function entry `netlify/functions/ssr.mjs` (Functions v2 — Web-standard `Request`/`Response`), which routes itself with `config = { path: "/*", preferStatic: true }` so static files still win. The emitted `netlify.toml` sets the publish and functions directories and the asset cache headers; it carries no redirect to the function, because Netlify makes a function with a custom `path` unreachable at `/.netlify/functions/<name>`. Deploy with `netlify deploy`.

```ts title="vite.config.ts"
import { netlifyAdapter } from '@pyreon/zero/server'
zero({ mode: 'ssr', adapter: netlifyAdapter() })
```

Netlify's `revalidate(path)` triggers a Build Hook (full-site rebuild — Netlify has no per-page ISR API); the path is recorded as the hook's `trigger_title` for audit traceability.

## Migration paths

### From SSG → SSR

When your content starts depending on per-request data (auth, personalization, fresh API state):

1. Change `mode: 'ssg'` → `mode: 'ssr'` (or `'isr'` for SSR + caching) in `vite.config.ts`
2. Move `getStaticPaths` → `loader` (params come from `params` in `LoaderContext` instead of being enumerated at build time)
3. Drop the `dist/<path>/index.html` deploy step; deploy the adapter's emitted artifact instead (`node dist/index.js`, the Vercel function, etc.)
4. Keep `_404.tsx` and `_layout.tsx` — the same shapes work across all modes

Per-route opt-in is the gentler path: keep `mode: 'ssg'` and add `export const renderMode = 'ssr'` to the one route that needs it.

### From SSR → ISR

When you outgrow the per-request render cost but the content can tolerate brief staleness:

1. Change `mode: 'ssr'` → `mode: 'isr'` in `vite.config.ts`
2. Add `isr: { revalidate: 60 }` there. An option that is a function (`cacheKey`, `store`, …) goes in `config.isr` of `createServer` in `src/entry-server.ts` instead
3. **If your loaders read the request** (cookies, `Authorization`, even its URL), those pages are per-visitor and ISR will not cache them under any key: move the visitor check to route middleware and read `params` / `query` instead, or keep those routes on `mode: 'ssr'`
4. **If your URLs have high-cardinality query params** (`utm_*`, `fbclid`), give each page that reads its query an `export const search`: parameters it does not read then make no page of their own. For an app that ignores queries altogether, set `cacheKey: 'path-only'`
5. Consider a shared `store` (Redis / KV) for multi-instance deploys, or `createFsStore` for a single box

### From Next.js / Remix

| Next.js / Remix concept             | Pyreon equivalent                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ |
| `getServerSideProps`                | `export const loader` (`mode: 'ssr'`)                                                            |
| `getStaticProps`                    | `export const loader` (results cached via SSG mode)                                              |
| `getStaticPaths`                    | Same name, same shape — see [SSG → Dynamic routes](/docs/ssg#dynamic-routes-getstaticpaths)      |
| `revalidate: N` in `getStaticProps` | `export const renderMode = 'isr'` and `export const revalidate = N` — see [SSG → Keeping prerendered pages fresh](/docs/ssg#keeping-prerendered-pages-fresh) |
| `unstable_cache` / on-demand revalidation | `mode: 'isr'` runtime caching + `revalidateTag` / `revalidateNow`                          |
| `app/api/*` (App Router)            | `src/routes/api/*.ts` — see [Zero → API Routes](/docs/zero#api-routes)                            |
| `next/link` `<Link>`                | `<Link>` from `@pyreon/zero`                                                                      |
| `next/image` `<Image>`              | `<Image>` from `@pyreon/zero/image`                                                               |
| `redirect()` from `next/navigation` | `redirect(url, status?)` from `@pyreon/router`                                                    |
| `notFound()` from `next/navigation` | `notFound()` from `@pyreon/router`                                                                |

:::tip{title="Single render pipeline"}
Pyreon uses ONE rendering pipeline across all four modes. The same `loader` works in SSR, ISR, SSG (run at build), and SPA (run client-side via the dehydrated cache). No `getServerSideProps` vs `getStaticProps` split, no App Router vs Pages Router split. Per-route `renderMode` is the only opt-in.
:::
