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

1. **`zero({ ... })` in `vite.config.ts`** controls the *build* (which mode, which adapter, SSG paths, image/font wiring) and holds the server's settings that are data. The build hands `mode`, `base`, `ssr`, `isr`, `routeRules` and `i18n` to `createServer`, with or without a server entry of your own.
2. **`createServer({ config, middleware })` in `src/entry-server.ts`** holds everything that is code: request middleware, a `cacheKey` function, a cache `store`. A `config` you pass here wins over `zero({ ... })` key by key.

:::warning{title="Functions belong in src/entry-server.ts"}
`vite.config.ts` is not part of the server, so a function in `zero({ ... })` does not run, in `zero dev` or in production. The build compares the functions it finds there with what the server entry passes to `createServer`, and `zero dev` prints the same when it starts:

- **`middleware`**: put it in `config.middleware` of the entry. When the entry does not have it, the build stops and the error shows the lines to add. A list of only `loggerMiddleware()`, `corsMiddleware()`, `compressionMiddleware()` or `varyEncoding()` gives a warning, because the app is no less protected without them.
- **`isr.cacheKey` and `isr.responseFilter`**, in an app with an ISR cache: the build stops when the entry does not have them in `config.isr`. A `createISRHandler` of your own takes them in its options.
- **`isr.store`, `isr.tagsForRequest` and `isr.revalidateRequest`** give a warning at build and at start. In 0.60 they become errors too.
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

The framework looks for `src/entry-server.ts` and uses **that file** as the SSR bundle entry when present, in `zero dev` and in the build (or a `.tsx` or `.js` file of that name that is a server: it has a default export and imports from `@pyreon/zero` or `@pyreon/server`; the build says when it does not use one). Author it when you need to:

- pass the ISR options that are functions (`cacheKey`, `responseFilter`, `store`, `tagsForRequest`, `revalidateRequest`) in `config.isr`
- ship request middleware (`securityHeaders()`, `varyEncoding()`, per-path `cacheMiddleware({ rules })` overrides from `@pyreon/zero/cache`; every page is otherwise `private, no-cache`, and letting a CDN keep ISR pages is the opt-in `isr.sharedCache`, see [Zero → ISR](/docs/zero#isr-incremental-static-regeneration-runtime))
- configure `actions: { corsOrigins }`
- construct the ISR handler yourself with `createISRHandler` to expose its imperative invalidation methods

```ts title="src/entry-server.ts"
import { routes } from 'virtual:zero/routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { apiRoutes } from 'virtual:zero/api-routes'
import { createServer } from '@pyreon/zero/server'
import { securityHeaders, varyEncoding } from '@pyreon/zero/cache'

export default createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  middleware: [securityHeaders(), varyEncoding()],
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
| `params`  | `Record<string, string>`   | URL params from the route pattern (`/posts/[id]` → `params.id`)                                                |
| `query`   | `Record<string, string>`   | Parsed query string as a plain object (NOT a `URLSearchParams`)                                                |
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
| A module-level `computed()` that reads something of the current request (context, a store, the request, the query cache) | one value per request |
| `useHead()` | collected per render |
| `createUniqueId()` | counts from 1 in every request |
| styler CSS | one style collection per request inside `runWithRequestContext` or `renderToStream`, so under `createHandler`, `createServer` and Zero; a bare `renderToString` with no surrounding request context writes to the shared style buffer, which you read right after it returns |
| router hooks (`useRoute()`, `useParams()`, …) | read the request's router, never a module-level fallback |
| `useSecureStorage()` | inert: reads return `null`, writes return `false` |

### What is not scoped

- **Your own module state.** A `signal`, the override a module-level `linked()` gets from `.set()`, a `Map`, array, class instance or `let` at module scope, and anything a module-level object holds, is shared. That includes a client from another library (a TanStack `QueryClient` imported from `@tanstack/query-core`, an Apollo or urql client) created at module scope.
- **Data from middleware to the page through anything but `ctx.locals`.** Middleware, API routes and server actions run in the request's own handler scope (their stores and query client are per request), but the page renders in a fresh scope and never sees that state. Pass what the page needs in `ctx.locals`, which makes the request per-visitor.
- **A per-request value you put in a module slot yourself** (a `let currentUser`, a module-level `createI18n()` whose `locale.set()` you call per request). Read per-request data from the request instead: `currentRequest()` from `@pyreon/server`, `useCookie` (it reads the current request's `Cookie` header; see [`useCookie` SSR support](/docs/storage#ssr-support)), or `ctx.locals`.
- **Module top-level code a request loads through your own `import()`.** Pyreon loads route modules (zero's generated routes, `lazy()` components, server islands, OG images, actions) outside the request, so a module's top-level `registerErrorHandler` or `setSSRThemeDefault` is startup code. A hand-written `beforeEnter: () => import('./x')` or an `await import()` inside a component or loader cannot be intercepted: that module's top-level code runs in the request that first loads it, so keep startup registrations in modules your server entry imports statically.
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

**4. In middleware, API routes and server actions, scope the work yourself.** Create a client per call, or run the code in its own request context:

```ts
// src/routes/api/me.ts
import { runWithRequestContext } from '@pyreon/runtime-server'
import type { ApiContext } from '@pyreon/zero/api-routes'
import { getQueryClient } from '../../lib/query-client'

export function GET(ctx: ApiContext) {
  return runWithRequestContext(async () => {
    // Inside the context the module-level client is this request's own.
    const me = await getQueryClient().fetchQuery({ queryKey: ['me'], queryFn: () => fetchMe(ctx.request) })
    return Response.json(me)
  })
}
```

**5. Do not cache personalised pages.** With the default ISR key, a request that carries a `Cookie` or `Authorization` header is not cached (`x-isr-cache: BYPASS`). Keep that: do not set `Cache-Control: public` on a page that renders per-visitor data. A page that reads the visitor while it renders (a loader reading `request`, `currentRequest()`, `useCookie`, `ctx.locals` with visitor data) is per-visitor: ISR never stores or serves it, whatever the `cacheKey`, so serve such routes with `mode: 'ssr'`. Do not derive `useHead({ htmlAttrs })` (for example `lang` from `Accept-Language`, or a theme class from a cookie) on an ISR route either: the attributes are part of the cached HTML, so every visitor gets those of the render that filled the cache. Put the locale in the URL instead (zero's `i18n` routes).

**6. Capture what late work needs.** If something must run after the response (an analytics call, a cache warm-up), copy the values it needs into its closure before the request ends; do not read a store, a query client or `useContext()` from it.

A quick check for a server-rendered app: search for `signal(`, `new Map(`, `new QueryClient(`, `createClient(` and `let ` at the top level of modules that the server imports, and for each one ask whether it can ever hold something that depends on the visitor.

## ISR (Incremental Static Regeneration)

`mode: 'isr'` wraps the SSR handler with a stale-while-revalidate in-memory cache. The first request for a key MISSes and renders fresh; subsequent requests within the revalidation window serve the cached HTML as a HIT; once stale, the cached HTML is still served immediately while a fresh render runs in the background (the next request gets the updated entry).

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
        // the key defaults to `url.pathname + url.search`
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

`isr: { ... }` takes the same fields in `zero({ ... })` and in `createServer({ config })`; the functions among them work only in `createServer`. `revalidate` is the only required field.

| Field                 | Type                                            | Default               | Purpose                                                                              |
| --------------------- | ----------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------ |
| `revalidate`          | `number`                                        | — (required)          | Seconds before a cached entry is considered stale                                    |
| `maxEntries`          | `number`                                        | `1000`                | LRU cap on the default in-memory store (ignored when `store` is set)                 |
| `cacheKey`            | `(req) => string \| 'path-only'`                | `pathname + search`   | Cache-key derivation (see [Cache key](#cache-key-two-trade-offs)). `'path-only'` keys by pathname and ignores the query string; it does not count as a custom key for the credential checks below |
| `store`               | `ISRStore`                                       | in-memory `Map`       | Pluggable backing store (Redis / KV / filesystem)                                    |
| `tagsForRequest`      | `(req) => string[] \| Promise<string[]>`        | none                  | Tags recorded at cache-set time for `revalidateTag` group invalidation               |
| `revalidateTimeoutMs` | `number`                                        | `30000`               | Max wall-time for one background revalidation, its body included, before it's abandoned + aborted; also how long requests wait for a page that another request renders, how long that render goes on after its visitor left, and how long a purge waits for a store write in progress |
| `revalidateRequest`   | `(req) => Request \| null`                      | the original request  | Construct the request used for background revalidation; `null` skips revalidation    |
| `responseFilter`      | `(res) => Response \| null`                     | none                  | Final say on cacheability; `null` bypasses cache for that render                     |
| `expireOnTimeout`     | `boolean`                                       | `false`               | On a background-revalidation timeout, drop the stale entry so the next request renders fresh (default keeps serving stale) |

### Cache key — two trade-offs

The default cache key is `url.pathname + url.search`. Query strings vary the cache (`/posts?id=42` vs `?id=99` are correctly distinct). **Cookies and `Authorization` headers are NOT included by default.**

:::warning{title="Credentialed requests are not cached with the default key"}
With the default key (or `'path-only'`), a request that carries a `Cookie` or `Authorization` header is not cached — it is passed through with `x-isr-cache: BYPASS` — unless the response sets `Cache-Control: public`. This prevents one user's personalized render from being replayed to others.

A `cacheKey` function lifts that refusal, but it does **not** make a personalized page cacheable. A render that read the visitor — a loader reading `ctx.request`, `currentRequest()`, `useCookie`, the session, or `ctx.locals` holding visitor data — is per-visitor, and ISR never stores or serves it, whatever the key: the framework cannot know the key covers everything the render read, and `cacheKey: (req) => new URL(req.url).pathname` (the documented way to strip analytics parameters) would otherwise store one user's page for everyone. Serve personalized routes with `mode: 'ssr'`, or keep the page the same for everyone (gate in route middleware, personalise a server island) so ISR can cache it.
:::

:::warning{title="High-cardinality query params explode the cache"}
Analytics tokens (`utm_*`, `fbclid`, `gclid`, `mc_eid`) generate one cache entry per click variant under the default key. For routes that ignore the query string entirely, strip it:

```ts
isr: { revalidate: 60, cacheKey: (req) => new URL(req.url).pathname }
```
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
- a request that carried `Cookie` or `Authorization`, unless the response sets `Cache-Control: public`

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

The store interface accepts BOTH sync and async returns — the in-memory default stays cheap (no Promise allocation per request), while a Redis store returns its native promises. When `store` is set, `maxEntries` is ignored (the custom store owns its own eviction / TTL policy). `delete`, `clear`, `setTags`, and `keysByTag` are optional; omitting them disables the corresponding imperative-invalidation method (which then throws a clear error naming the missing method).

For single-box node/bun deploys, the framework ships **`createFsStore(dir)`** — one JSON file per entry plus a tag-index sidecar, so the cache survives server restarts (the in-memory default means every restart is a cold cache + a thundering herd on your origin):

```ts
import { createFsStore } from '@pyreon/zero/server'

createServer({
  routes,
  config: { mode: 'isr', isr: { revalidate: 60, store: createFsStore('.cache/isr') } },
})
```

Both shipped stores (`createMemoryStore`, `createFsStore`) implement the full surface including tag support; `createFsStore` is per-box, so multi-instance deploys still want a shared Redis / KV store.

`createFsStore` is bounded like the memory store: at most `maxEntries` entries (default `1000`, `createFsStore(dir, { maxEntries: 5000 })` to change it), least recently used evicted first together with its tags. The cap survives restarts: a new store counts what is already in the directory. Under the default cache key every distinct query string is a separate entry, so an unbounded set of `?x=` values churns the cache (the disk stays bounded) — see the `cacheKey` advice below.

### Imperative invalidation

When you construct the ISR handler yourself with `createISRHandler(handler, config)`, the returned callable carries methods for webhook / CMS-driven cache busting — strictly more responsive than waiting for the TTL cycle:

| Method                  | Returns                       | Drops                                                                            |
| ----------------------- | ----------------------------- | -------------------------------------------------------------------------------- |
| `revalidateNow(key)`    | `{ dropped: boolean }`        | A single key (the next request for it MISSes and re-renders fresh)               |
| `revalidateAll()`       | `void`                        | Every entry (requires a store implementing `clear()`)                            |
| `revalidateTag(tag)`    | `{ dropped: number }`         | Every entry carrying `tag` (requires a store implementing `setTags`/`keysByTag`) |

A purge also covers the renders in progress. Once its promise resolves, the page of a render that started before the purge is not in the store, whether it was still rendering, streaming its body or being written, and the next visitor's request is a cold render that does not wait for the earlier one. `revalidateTag` asks `tagsForRequest` about the requests being rendered, so a page counts before it was ever stored; a lookup that fails, or does not answer within `revalidateTimeoutMs`, counts as tagged.

When the store cannot delete a page, a purge still tries all the others, then rejects: `revalidateNow(key)` when that page is still there, `revalidateTag` when one of its pages is, or one an earlier purge left behind (it may carry the tag), and `revalidateAll` when `clear` fails. Call the purge again on the same instance; otherwise use `revalidateNow(key)` or `revalidateAll()`. The instance remembers the page, and every later purge of any kind tries it again, until a delete works or a new render replaces it (a `revalidateNow` for another page logs an error when that fails, and still resolves). It remembers up to 10,000 such pages, in memory. At that number it logs an error once and from then on forgets the oldest first; only `revalidateNow` with its key and `revalidateAll` reach a forgotten page.

It has three limits:

- **A store write that takes longer than `revalidateTimeoutMs`.** The purge stops waiting for it. The page is taken out when the write lands, so it can be in the store for a moment after the purge resolved.
- **A custom store without `delete`.** `revalidateNow` and `revalidateTag` cannot take a page out of it: a stored page stays until a revalidation replaces it or the store evicts it, and they report `dropped: false` and `0`. A render that was not being written yet is still not stored. `revalidateAll` needs only `clear`.
- **Another process.** The purge covers the instance you call. Another one that shares the store can still finish a render it started earlier, so notify every instance.

Tag-based invalidation is the webhook-ergonomic unit — "a post changed → drop every page that rendered posts" — without enumerating concrete paths. Record tags at cache-set time with `tagsForRequest`, then drop by tag:

```ts title="src/entry-server.ts"
import { routes } from 'virtual:zero/routes'
import { apiRoutes } from 'virtual:zero/api-routes'
import { createServer, createISRHandler } from '@pyreon/zero/server'

const ssr = createServer({ routes, apiRoutes })

export const isrHandler = createISRHandler(ssr, {
  revalidate: 60,
  tagsForRequest: (req) => (new URL(req.url).pathname.startsWith('/blog') ? ['posts'] : []),
})

export default isrHandler

// in a webhook handler, somewhere with access to `isrHandler`:
await isrHandler.revalidateTag('posts') // → { dropped: n }
```

:::warning{title="The handler is typed as a plain request function"}
`createServer` returns its handler typed as `(req) => Promise<Response>` — the ISR invalidation methods are erased from the type. To call `revalidateNow` / `revalidateAll` / `revalidateTag`, construct the ISR handler yourself with `createISRHandler` (as above) and keep your own reference to it; the plain `mode: 'isr'` path on `createServer` does not expose them.
:::

### Build-time ISR

Build-time ISR (per-route `export const revalidate = 60` + platform-driven rebuild-on-stale via `Adapter.revalidate(path)`) is a **separate** mechanism documented in [SSG → Build-time ISR](/docs/ssg#build-time-isr-per-route-revalidate). The two can coexist: a `mode: 'isr'` app with per-route `revalidate` exports gets BOTH runtime caching AND deploy-time ISR config.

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

In streaming mode, chunked transfer encoding sends the document's `<head>` and the shell at the render's first flush point (see [the head in a streamed page](#the-head-in-a-streamed-page)), then streams each Suspense boundary as its data resolves:

```tsx
import { Suspense } from '@pyreon/core'

export default function ProductPage() {
  return (
    <Layout>
      {/* Above-the-fold renders in the initial chunk */}
      <Hero />
      <Suspense fallback={<RelatedSkeleton />}>
        {/* Streams when the loader resolves */}
        <RelatedProducts />
      </Suspense>
    </Layout>
  )
}
```

Streaming improves Time-To-First-Byte for pages with slow data — Suspense boundaries are independent, so a slow one doesn't block earlier chunks. The default per-boundary timeout is `30000` ms; an unresolved boundary keeps its fallback. The node/bun server entries pipe the response body straight to the socket, so out-of-order boundaries reach the client as they resolve rather than being buffered to the end. The node runner also follows the client: a disconnect aborts the request's `signal` and stops the streamed render, and a slow client holds the body back instead of it buffering in memory.

A server of your own can stream without the handler. `renderToStream` yields UTF-8 bytes, so it is the body of a `Response` on every runtime (before 0.60 it yielded strings, which Node refuses):

```tsx
import { renderToStream } from '@pyreon/runtime-server'

return new Response(renderToStream(<App />, { signal: request.signal }), {
  headers: { 'content-type': 'text/html; charset=utf-8' },
})
```

To read it as text, pipe it through a `TextDecoderStream`.

### The head in a streamed page

Since 0.56, `useHead()` works in stream mode as it does in string mode (before, stream mode sent the template's `<head>` before rendering and every `useHead()` was dropped: wrong `<title>`, no description or OpenGraph meta). The `<head>` cannot be changed once it is sent, so the server holds the first chunk until the render's **first flush point**: the shell's first real wait (an awaited async component, a `lazy()` whose chunk is still loading, a Promise child, outside Suspense), its first 4 KB, or the end of the shell, whichever comes first. Everything registered by then is in the first chunk's `<head>`, including `htmlAttrs` / `bodyAttrs` on the shell's `<html>` / `<body>` tags.

What registers later (after that wait, or inside a Suspense boundary) reaches the browser as a small inline script that applies only what changed. Crawlers and link-preview bots that do not run scripts never see it. So register a page's title and SEO tags **before its first await and outside Suspense**:

```tsx
import { Suspense } from '@pyreon/core'
import { useHead } from '@pyreon/head'

export default function ProductPage(props: { product: { name: string; summary: string } }) {
  // In the first chunk: crawlers see it.
  useHead({
    title: props.product.name,
    meta: [{ name: 'description', content: props.product.summary }],
    script: [{ children: 'window.consentDefaults = { ads: false }' }],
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

Inline head scripts without a `key` (and no `src`) are keyed by their position in the component that registers them (`script-0`, `script-1`, …), so a shell script and a late boundary's first inline script share `script-0`, and both run. Give each inline head script its own `key` (`script: [{ key: 'consent', children: '…' }]`): different keys are both kept, and a late one is added without touching the shell's (a script with a `src` and no `key` is keyed by its `src`). Do not set the title in a Suspense fallback. The full rules (which key wins, what a timed-out boundary retracts, CSP nonces) are in [Head → Streaming SSR](/docs/head#streaming-ssr).

The cost is a later first byte for a page whose shell renders synchronously: the template's head (stylesheets, preloads) used to leave before rendering started, and now leaves with the synchronous part of the shell. A shell that awaits early sends its first chunk at the same moment as before.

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
| `vercel`     | `.vercel/output/static/`      | `.vercel/output/functions/ssr.func/` | `index.js` + `.vc-config.json` (nodejs20.x) + `config.json` (v3) |
| `cloudflare` | dist root (left flat)         | `dist/_server/`                | `_worker.js` + `_routes.json` + `_headers`                    |
| `netlify`    | `dist/publish/`               | `dist/netlify/functions/_server/` | `netlify/functions/ssr.mjs` + `netlify.toml`               |
| `static`     | `outDir` (no restructuring)   | —                              | none — packages the client only (does NOT error in SSR mode)  |

:::warning{title="`static` does not error in SSR mode"}
The `static` adapter is a client-only output packager — under `mode: 'ssr' | 'isr'` it copies the client to `outDir` and ignores the server bundle (the SSR bundle is still emitted on disk by `ssrPlugin`, just unused). The build error you might expect comes from a *different* mechanism: declaring a per-route `renderMode: 'ssr' | 'isr'` inside a `mode: 'ssg'` / `'spa'` app (`assertModesSupported`). For a true static deploy, use `mode: 'ssg'` — see [SSG](/docs/ssg).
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

The emitted server serves static + prerendered files first, falling through to the SSR handler. Routes declaring `renderMode = 'ssg'` are listed in `_pyreon-ssg-paths.json` and served straight from disk (no SSR render); a missing file falls through to SSR gracefully.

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

`adapter: 'vercel'` produces `.vercel/output/` (Build Output API v3): client assets in `static/`, the SSR serverless function in `functions/ssr.func/` (runtime `nodejs20.x`), and a `config.json` routing the asset prefix to long-cache and everything else to the function. Deploy with `vercel deploy` or push to a connected Git repo.

```ts title="vite.config.ts"
import { vercelAdapter } from '@pyreon/zero/server'
zero({ mode: 'ssr', adapter: vercelAdapter() })
```

For platform-driven build-time ISR, `vercelAdapter().revalidate(path)` POSTs to a deployment revalidation endpoint reading `VERCEL_DEPLOYMENT_URL` (auto-injected) + `VERCEL_REVALIDATE_TOKEN` (set in dashboard).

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

  Cloudflare Pages Functions have a ~1 MB module size limit. For large apps, set `ssr: { noExternal: true }` in `vite.config.ts` so server deps bundle into the worker.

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
4. **If your URLs have high-cardinality query params** (`utm_*`, `fbclid`), supply `cacheKey: (req) => new URL(req.url).pathname` to strip them
5. Consider a shared `store` (Redis / KV) for multi-instance deploys, or `createFsStore` for a single box

### From Next.js / Remix

| Next.js / Remix concept             | Pyreon equivalent                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ |
| `getServerSideProps`                | `export const loader` (`mode: 'ssr'`)                                                            |
| `getStaticProps`                    | `export const loader` (results cached via SSG mode)                                              |
| `getStaticPaths`                    | Same name, same shape — see [SSG → Dynamic routes](/docs/ssg#dynamic-routes-getstaticpaths)      |
| `revalidate: N` in `getStaticProps` | `export const revalidate = N` per route — see [SSG → Build-time ISR](/docs/ssg#build-time-isr-per-route-revalidate) |
| `unstable_cache` / on-demand revalidation | `mode: 'isr'` runtime caching + `revalidateTag` / `revalidateNow`                          |
| `app/api/*` (App Router)            | `src/routes/api/*.ts` — see [Zero → API Routes](/docs/zero#api-routes)                            |
| `next/link` `<Link>`                | `<Link>` from `@pyreon/zero`                                                                      |
| `next/image` `<Image>`              | `<Image>` from `@pyreon/zero/image`                                                               |
| `redirect()` from `next/navigation` | `redirect(url, status?)` from `@pyreon/router`                                                    |
| `notFound()` from `next/navigation` | `notFound()` from `@pyreon/router`                                                                |

:::tip{title="Single render pipeline"}
Pyreon uses ONE rendering pipeline across all four modes. The same `loader` works in SSR, ISR, SSG (run at build), and SPA (run client-side via the dehydrated cache). No `getServerSideProps` vs `getStaticProps` split, no App Router vs Pages Router split. Per-route `renderMode` is the only opt-in.
:::
