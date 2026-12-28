---
title: "SSG / e2e Test-Server Mistakes"
description: "Common ssg / e2e test-server mistakes in Pyreon and how to fix them."
---

> **Generated** from `.agents/rules/anti-patterns.md` (the same source as MCP `get_anti_patterns`). Each entry is a real mistake + its fix; where a detector code is listed, the linter / `pyreon doctor` / MCP `validate` catches it automatically.

### Vite's own SPA fallback in front of a static build

A plain `vite preview` serves `dist/index.html` for any URL without a literal file, so `/cs/posts` returns the home page with status 200 and tests report phantom framework bugs (missing loader data, missing meta). With `zero({ mode: 'ssg' })` the preview answers like a static host (`static-preview.ts`, #5577): the page's own file, a recorded redirect, else the nearest `404.html` with status 404. For any other `dist/` use `scripts/serve-ssg.ts` (see `e2e-configs/ssg-i18n.config.ts`). "Which file does this path name" has one owner, `adapters/static-path.ts`: the emitted runners carry its text, and `staticPathRule()` runs the same text here. Do not write another.

---

### A dual-load window that covers only the bundle's entry import

SSG prerenders in the build process, which already holds `@pyreon/*` packages loaded by `vite.config.ts` or a `content.config.ts` (a published package's `lib/`), while the SSR bundle carries its own copy. `withSilent` wrapped only `import(entry-server.mjs)`; a LAZY chunk (a route's `import()`, a markdown page's components) is evaluated later, while pages render, and its `registerSingleton` threw "Multiple instances" — only on pages that reached that chunk, so the failure looked content-dependent (#5003: every page with a `:::tip`, with published packages). Do NOT widen the silent window over the renders: `withSilent` is a process-wide counter for every package, and concurrent renders keep it open for the whole render phase, so a lazy chunk carrying a REAL second `@pyreon/core` (a pre-bundled dependency) would prerender with broken context instead of failing. Instead, right before the entry import, `allowSecondCopyOfRegistered({ rebind: true })` (`@pyreon/reactivity`) lets each package the build process had registered take exactly ONE more location (the bundle's copy); a third copy, or a second copy of any other package, still throws while pages render. The allowance check in `registerSingleton` is not NODE_ENV-gated, because `vite build` runs with NODE_ENV=production and the bundle's own copy of the sentinel does the check. Worker renders start in a fresh realm and keep full detection. A workspace build hides the bug: the bundle resolves the package's `src/` barrel, whose `registerSingleton` is tree-shaken, so reproduce against published packages or a fixture that registers in a lazy chunk. Locks: `zero/src/tests/integration/ssg-lazy-dual-load.test.ts` (allowed pair, run under NODE_ENV=production), `ssg-lazy-duplicate.test.ts` (a real duplicate and a third copy fail the page).

---

### Routing a deploy's static files by a hardcoded NAME LIST — every other `public/` file is shadowed by SSR

The Vercel/Netlify/Cloudflare adapters carved out `/favicon.*`, `/robots.txt`, `/sitemap.xml`, `/site.webmanifest` and sent everything else to the SSR function, so `humans.txt`, `og.png`, `/.well-known/…` came back as a server-rendered HTML page, status 200; on Netlify Edge (which runs BEFORE static files) even `robots.txt` did. Unit tests could not see it — routing is the PLATFORM's, and a Node-invoked adapter test never routes. Fix: enumerate the client output at build time (`adapters/static-files.ts:listStaticFiles`) and route each file to the static layer; the edge has no filesystem, so a runtime existence check is not an option. Caught by running the artifacts in Deno, Vercel's Edge Runtime and workerd (`e2e/edge-runtimes.spec.ts`); locked by `public-static-files.test.ts` (bisect-verified per adapter).

---

### `immutable` cache keyed on file extension

`Cache-Control: public, max-age=31536000, immutable` is safe only for content-hashed files, which Vite emits under `<base><build.assetsDir>` (default `/assets/`). Keying on `.js`/`.css` makes a non-hashed root file such as `public/sw.js` unevictable. Adapters mark immutable only under the asset prefix (`assetUrlPrefix` in `packages/zero/zero/src/adapters/cache-headers.ts`); `*.html` gets `max-age=0, must-revalidate`; everything else a short revalidatable default. Reference: `packages/zero/zero/src/adapters/{node,bun}.ts`; locked by the spawn-and-curl specs in `adapters.test.ts` (`/assets/*.js` immutable, `/sw.js` not).

---

### Granting shared-cache permission by default, or anywhere but on the FINAL response

A shared cache (a CDN) sits IN FRONT of the gates and answers later visitors without running app or route middleware, and the framework cannot know what app-wide middleware decided per request (an IP list, an API key, a geo or proxy header, an A/B redirect). Contract: every page is `private, no-cache` by default (applied on the way out, AFTER the in-process ISR store decision, so it never turns ISR off; a generic middleware default of `no-cache` did); shared permission is opt-in (`isr.sharedCache`) and refused whenever a gate ran or could have read the visitor: one predicate, `gateOrCredentialsDecided` (`shared-cache-gate.ts`: route middleware ran, or Cookie/Authorization), shared by ISR pages, the OG image endpoint and server-island fragments, plus per-visitor locals, Set-Cookie, Vary on Cookie/Authorization/*, an app Cache-Control/CDN-Cache-Control/Surrogate-Control, or a `cacheKey` function. The decision is ONE function (`decidePageCacheControl`), a response hook on the final HTML response at the outermost entry (`createServer` registers it from its handler and its cache front), setting headers IN PLACE (a copy releases a held body). Likewise a `public` set by MIDDLEWARE must never lift the in-process cache's credential guard: only the page knows its content. Locked by `page-cache-policy.test.ts` (default and opt-in × three topologies), `page-cache-streams.test.ts`, `shared-cache-opt-in.test.ts`, `scaffold-isr-cache.test.ts`, `integration/isr-locale-build.test.ts`.

---

### A Vite `configureServer` hook doing request work production never does

It runs only under `vite dev`. `i18nRouting()` negotiated the root locale there (production served everyone the default page) and `aiPlugin()` served `/.well-known/openapi.yaml` without ever emitting it (#5086). Request behaviour goes into the shared pipeline (`createRequestPipeline`, which dev and `createServer` both run; the locale step is `locale-negotiation.ts`), and a served file comes from ONE list the dev middleware and the build hook both read (`aiFiles`). Every zero plugin with the hook declares its counterpart (`declareDevParity`, `dev-parity.ts`: a build hook it must have, a `pipeline.ts` export both its module and `entry-server.ts` call, or `devOnly` with the reason); `tests/dev-parity.test.ts` finds hooks by scanning the sources (method, property, shorthand, quoted key) and fails an undeclared one (zero-content: `_dev-parity.test.ts`). It cannot see a key built from a non-literal expression.

---

### A per-visitor answer shared under the URL alone

The locale redirect and the root page it negotiates depend on the visitor's cookie and `Accept-Language`, so a CDN storing either would pin one visitor's locale for everyone. The redirect is `private, no-store` + `Vary: Accept-Language, Cookie`; the negotiation marks the root request (`_markLocaleNegotiated`) and the final-response decision makes it private with that `Vary`, also on an ISR HIT, while the in-process store (after the negotiation) may keep the root for the visitors who stay there. Never put `Vary: Cookie` in `ctx.headers` for this: ISR refuses a `Vary: Cookie` render under the default key. Negotiate from the REQUEST's url, never `ctx.url` (an endpoint may present its target page there).

---

### ISR cacheability that checks only response signals

A loader that reads the request's `Cookie`/`Authorization` can return a plain `200` with no `Set-Cookie`/`Vary`, and a URL-keyed shared cache then serves one user's page to the next visitor. `isCacheable(res, req)` in `packages/zero/zero/src/isr.ts` refuses to cache a credentialed request under the default or `'path-only'` key unless the response sends whole-token `Cache-Control: public`; an explicit `cacheKey` function opts out of that refusal only. A render that read the visitor through any first-party channel (a loader's `ctx.request`, `currentRequest()`, `useCookie`, `ctx.locals`) is marked per-visitor and never stored under ANY key (#5132): `cacheKey: (req) => pathname`, the documented utm stripper, would otherwise store one user's page for everyone. The revalidate path passes the original request too, so a credentialed background re-render cannot overwrite a public entry. The refusal warning fires once per handler in production as well. Locked by `packages/zero/zero/src/tests/isr.test.ts` (request-credential fail-safe specs).

---

### Keeping a rendered page because its answer looks complete

A `200` with a full HTML document says neither whose page it is nor that the page is whole. Code that keeps a rendered body for others (a cache, a prerenderer, a coalescing map) asks the RENDER, after the body was read to its end, because a streamed page renders while it is read:
  - Who answered: the handler that got the request says whether the page is per visitor. A function around a handler can queue the request, copy it, or build its own, so an async scope alone does not find the handler. `_awaitRender` (`packages/core/runtime-server/src/request-scope.ts`) finds it by the request or by a token a copy carries. No handler heard means not stored.
  - What it was behind: middleware of the app that runs inside the render is not run for the next visitor, who gets the stored page. Code that runs it calls `_noteAppMiddleware()` first (`createHandler`, zero's gate phase, route middleware, locale negotiation), and a cache that waits for the render stores nothing. Middleware in front of the cache runs before the render starts, so it is not heard. A step the framework adds itself does not call it.
  - Whether it is whole: every way a render ends without a part marks its request (`markIncomplete` in `packages/core/runtime-server/src/index.ts`): a boundary's fallback, a component the stream left out, a `<Suspense>` part past its timeout, an aborted render, a hook that threw. A new way to end a render early calls it too. ISR and `prerender()` read the one mark (`_requestShowedFallback`) and add no rule of their own.
  - Whose render it is: one that others wait for, or come for later, does not end with the visitor who started it. It gets a signal of the cache (`_awaitRender`'s `signal`; a page handler reads `_renderSignal(request)`, never `request.signal`). With the visitor's own signal, a page slower than its visitors' patience is rendered once for each of them and never stored. Past the time others wait for it, it ends as soon as its visitor is gone, stores nothing and gives its place back, or a page that hangs is held for good. A visitor who left while they waited never starts a render.
  - Those who wait for a render that nobody may keep never get its answer.
  - A refresh in the background removes the stored page when the answer says that the page is gone (`404`, `410`, a redirect of its loader: `saysGone` in `isr-gate.ts`), or when a successful answer shows that it can no longer be stored. A `503`, a `429` or a redirect that no handler gave keeps it. A removal also overtakes the renders that started earlier (`overtakeEarlier` in `render-ticket.ts`), or one of them stores the old page again. The answer to a visitor whose own page would not be stored removes nothing.
  - Locks: `zero/src/tests/{isr-attribution,isr-hidden-middleware,isr-page-gone,isr-whole-page}.test.ts`, `runtime-server/src/tests/handler-scope.test.ts`, `server/src/tests/handler-error-boundary.test.ts`.

---

### A gate that computes its target differently from the handler it guards, or a cache in front of the gate

Path-keyed middleware is only a gate if it matches the SAME normalised target the handler then serves, and every cache (in-process ISR, a CDN via `public`/`s-maxage`) sits AFTER it. Shapes shipped in zero: the `/_pyreon/data` gate re-parsed `?path=` with `new URL()` (`//admin/report` → host `admin`) while the router dropped empty segments and served `/admin/report`'s serverLoader data; the ISR cache wrapped the whole page handler, so a HIT ran no middleware; `/_zero/og/<page>.png` ran the page's loader but was gated as `/_zero/og/…` and answered `public, s-maxage`. Fix shape: one normaliser both sides call (`dataEndpointTarget`), every endpoint that runs a page's loaders mapped to that page in `routingPathname`, middleware run in front of the cache with its state carried to the render (`isr-gate.ts`), and a shared-cacheable header only on responses no gate admitted. Never re-parse an attacker-supplied path with a different parser than the consumer's (WHATWG `URL` rewrites `\`, resolves `..`, and reads `//x` as a host). An endpoint whose request does not name its page (server-island fragments) gets the page from a server SIGNATURE: the page render signs each marker (HMAC over name + page pathname + props + expiry, `server-island-token.ts`), `routingPathname` gates the fragment as its `page` parameter, and the endpoint verifies the signature over that same value before decoding props — a caller-chosen `page` passes an empty gate and then fails verification (403). A signed value cached in HTML must outlive the cache: ISR re-renders an entry past half its signatures' lifetime instead of serving it. Reference: `packages/zero/zero/src/{pipeline,data-endpoint-middleware,isr-gate,og-route,server-island-token,server-islands-middleware}.ts`; locked by `tests/gate-every-page-path.test.ts` and `tests/server-island-signatures.test.ts`.

---

### Sending server data to the browser because it is in the cache

TanStack's `dehydrate(client)` serialises every successful query, whoever asked for it, also what no component of the page shows. Rule for the transfer channel (`_provideTransfer`): a producer decides per entry, fail closed. It sends what the page SHOWS (`@pyreon/query` counts a CALL of `data()`, never the property access, and drops a query any component read before it settled), and only when the writer says `page.complete` (200, chain approved, no fallback, no timed-out boundary). A read counts only where the browser runs the same component, and only from a hook the browser calls too (`_runsInBrowser()` from `@pyreon/core/internal`: false inside a `hydrate: 'never'` island and in the route of an islands-only page; the route's result reaches an island through context), because sending more would show what no browser code can fetch. It is registered once per process, so it resolves the ACTIVE request each time it is called and returns nothing without one, never a process default. Data JSON would change (`Date`, `NaN`, a class) is not sent: the browser would render something else than the server did

---

### Sending a store's WHOLE state into a page that is already live (#5137 review)

A streamed page's late transfer script, or any later writer (a client navigation's data answer), lands after the client entry ran and the visitor may have changed a store. Sending every field of a changed store reset the visitor's `count` to the server's value when only `note` changed on the server. Rule: send per top-level field, only fields whose JSON differs from what the page already carries (the page writer, `createTransferWriter` in `server/src/transfer-script.ts`, one rule for every producer a package registers with `_provideTransfer`, so the store's producer is a function that returns its registry), and apply per field (`hydrateStores` merges the stash per field; `patch` touches only given fields). A writer for a live page with no earlier write (client navigation, #5164) must start from the store's `setup()` values, never send untouched fields. Related: one unserializable store must never drop the others (per-store try/catch), and the writer records a field as written only after the script holds it. The store's producer gives the registry a store access uses (provider map first), never only the request registry and never the process default; it registers when the module loads (a store created by middleware in a provider's map exists before the render frame does), never gated on `isServer`: a server with a `document` polyfill renders requests too. The writer's identity dirty check is for PRIMITIVES only: an object or array is compared by its JSON every time, because `items().push(x); items.trigger()` keeps the identity and changes the content. In the browser the store consumes the queue itself (`_consumeTransfer` at module load: queued entries, then a wrapped `push`), each entry applied once (`d` mark); the client entries call nothing, so an app without the store pays nothing for the channel. Tests: `store/src/tests/stream-transfer.ssr.test.ts`, `stream-transfer.dom-ssr.test.ts`, `transfer-consume.test.ts`, the slow-stream case in `stream-hydration.browser.test.ts`.

---

### A gate that answers a CLIENT router's fetch as if it were a page load (#5084)

Every client navigation to a server-loader route is a `fetch` of `/_pyreon/data?path=<page>`, and the page's gates run on it. `fetch` FOLLOWS a raw 3xx (the router then parses a login page's HTML), a 401 must not become "data endpoint returned HTTP 401" in an error boundary while a full page load shows the gate's page, and anything a gate derives from `ctx.url` (`next=`, a path-scoped rule) must be computed against the page, not the endpoint. Contract: the pipeline's gate phase shows every gate the PAGE url on a data request (`dataRequestOf(ctx)` / `requestUrl(ctx)` give the endpoint to middleware that targets endpoints) and translates ANY answer once (`dataRequestAnswer`: a redirect → `{ redirect }`, else `{ document: true }` keeping its error status). The client reads `document` BEFORE the status: a JSON 403/404 WITHOUT it is a router GUARD's refusal (`navigation denied` / a guard's `notFound()`) and cancels the navigation; with it, a middleware's own page loads as a document. Neither shadows the other. The client (`serverData()`, a separate value so apps without server loaders do not bundle it) never parses a redirected or non-JSON answer as data and loads the page as a document through ONE funnel that refuses: a hash/memory router; anything but a plain same-origin path (classify, then join to `location.origin` as a string — `new URL(path, href)` reads `//host` as another origin); the page already on screen, compared in ONE canonical form on both sides (trailing slash, base, re-serialised query); and, on a fresh document's cold-start chain only, a URL this tab just loaded that way (a bounded per-base list in `sessionStorage`) — a visitor's own repeat click is never refused. The document URL is the RAW navigation path (a rebuild from the parsed query drops repeated keys). Tests: `zero/src/tests/data-request-gate{,-client}.test.ts`, `router/src/tests/server-loaders-single-fetch.test.ts`, the `ssr-node` e2e.

---

### Keying per-visitor state by a `Request` object, then handing a loader a Request the framework built (#5173)

The session (`getSession`) and the verified preview mark (`isPreview`) are keyed by the Request the middleware saw (`ctx.req`). The data endpoint gives a server loader a NEW Request for the page URL (#5143), a form action re-renders the page through a synthetic GET, and the dev server renders a page with a Request it builds from the Node request: every such lookup missed, so `getSession({ request })` threw and preview showed no drafts on client navigation. Contract: a Request the framework builds for a visitor is linked to the visitor's own request when it is built (`_linkVisitorRequest` in `packages/zero/zero/src/visitor-request.ts`: framework-only, set once, chains collapse), and every lookup keyed by a Request resolves through `visitorRequest(req)`. A new derived Request links; a new Request-keyed store looks up through the link. Its answer must also carry what the middleware set for the request (`Set-Cookie`): a loader's `session.set()` writes the middleware's headers, which an early middleware answer (the data endpoint, a re-render) used to drop. Locks: `packages/zero/zero/src/tests/data-request-visitor-identity.test.ts`, `visitor-request.test.ts`, `tests/integration/dev-pipeline.test.ts`, `packages/zero/zero-content/src/tests/preview-drafts-data-request.test.ts`.

---

### Carrying the request's cookies only on the response the page render builds (#5176)

Middleware rotating a session, a loader and a server action all write `Set-Cookie` to `ctx.headers`, and only the rendered page was built with `ctx.headers`. Every other answer dropped the cookie: a gate's 302 or 401, any Response a middleware or API route returns, a loader's `throw redirect()` (a login loader), a failed render, the action answer to the direct call and the enhanced `<Form>` (a sign-in action signed nobody in), and a form's 303. Contract: ONE function, `_withRequestCookies(response, ctx.headers)` (`packages/core/server/src/request-cookies.ts`). It runs where the middleware runner returns a Response (`_createMiddlewareFront`, and zero's dev `runRequestPipeline`) and on every answer of `createHandler`. It adds each cookie once (the last one per name, domain, path and `Partitioned`), the answer's own cookie wins, and it marks the request per-visitor, so the scope exit makes the answer private and ISR does not store it. It never touches an answer that grants shared caching itself (an OG image, a public feed: a locale cookie must not turn the CDN off) or a `101`/WebSocket answer, and it copies the answer rather than editing it, because an app may return one module-level Response to every visitor; the copy keeps Cloudflare's `encodeBody`. A related trap: copying a `Headers` into a plain object, or into another `Headers` with `set`, one entry at a time keeps only the LAST `Set-Cookie`. The generated Node server, ISR's BYPASS and unstored MISS, and the form re-render all did this. Use `getSetCookie()`; `no-set-cookie-fold.test.ts` scans the server source for the shape. Only `Set-Cookie` is carried onto a returned Response. zero's JSON answers to its own client carry the other middleware headers too, through `frameworkAnswer` (`data-endpoint-middleware.ts`): the action answer, the data answer and their gate envelopes. A new answer path needs nothing if it leaves through the runner or the handler; a new framework JSON answer goes through `frameworkAnswer`. Locks: `packages/core/server/src/tests/request-cookies.test.ts`, `packages/zero/zero/src/tests/request-cookies-matrix.test.ts`, `request-cookies-cache.test.ts`, `no-set-cookie-fold.test.ts`, `tests/integration/dev-pipeline.test.ts`, `e2e/ssr-node.spec.ts` (two cookies through the built Node server).

---

### A gate that answers a framework caller's ACTION fetch as if it were a page load (#5136)

The direct call, `useSubmission` and `<Form>` `fetch` the action, so the same class as #5084 applies: a raw 3xx is followed (same origin: a login page's HTML with `next=/_zero/actions/<id>`; another origin such as Auth0: a CORS failure, "Failed to fetch"), and a 401 page is not an action answer. Contract: the gate phase translates a gate's answer to an `X-Zero-Action: 1` request ONCE on the server (`actionGateAnswer`, sharing `gateRedirectTarget` with `dataRequestAnswer`): redirect → `{ kind: 'redirect', to, document: true }` with an action URL in the target or a param rewritten to the PAGE (same-origin `Referer`, the page post's URL, the declaring route, the root), else `{ kind: 'error' }` keeping the status; a 307/308 to the same action request passes through so the action runs once. The client trusts a `{ kind }` body only under `X-Zero-Action-Answer: 1`, reads it BEFORE `response.redirected`, and follows every redirect through ONE classifier (`followActionRedirect` → `classifyRedirectTarget`): `router.push` silently rewrites an external URL to `/`, so never hand it an unclassified target. Tests: `zero/src/tests/action-call-matrix.test.ts`, `action-sign-in.browser.test.ts` (real Chromium, cross-origin).

---

### A cache key that leaves out an input the cached function reads (#5089)

The router's default loader key was `path + params`, but loaders read `query`, so `?page=1` → `?page=2` served page 1 for `gcTime`. Keying on the whole search re-runs every LAYOUT loader per keystroke, and serialising validated values collides `Set`/`Map` (`JSON.stringify` → `{}`). The key is what the loader READ: `ctx.query` is a recording proxy (`trackQueryReads`), the entry is keyed on those parameters' raw strings, an enumeration means all of them, a result that can read it later means all of them at settle time — the walk of the result PROVES independence or falls back to the whole query (the view, a getter, a function, a Map/Set/Promise/class instance, a container past the depth, or an exhausted budget), and a run that enumerated is marked so it never answers a narrower lookup. Separate the two jobs a key had: the CACHE key (what the data depends on) and the MOUNT key RouterView remounts on (`loaderKey`, else path + params) — putting the query in the mount key would remount a search page per keystroke (#4814). Test: `router/src/tests/loader-key-search.test.ts`.

---

### Committing a route to show an error when a step BEFORE its guards failed

Committing to show an error boundary renders a guarded layout (and, after a later prefetch, its leaf) with no guard run, and on a deep link opens the initial gate. Contract: a failed preparation step (a lazy `search` chunk) NEVER commits and NEVER opens the initial gate — the navigation is cancelled and reported (`onError`, plus a console error in development only; zero's `createApp` wires a default `onError` that logs in production; on the initial navigation through its one rejection exit, and `RouterView` renders the route's `errorComponent` or a default alert, never a blank page), a retry policy shared with `RouterView` runs first, a stale chunk leaves the SPA through the router's one document-load funnel (`loadDocument`: `replace` honoured, a reload when the URL is already on screen), and the next attempt runs the whole pipeline. Order: blockers → preparation → middleware → guards → loaders → commit. Test: `router/src/tests/lazy-search.test.ts`.

---

### A route export the router reads synchronously, while its module is loaded lazily (#5085)

`search` was read while MATCHING, so it could be neither a `then()` thunk like `loader` nor a static import of the route (a module lives in one chunk: the whole page lands in the entry). Do not slice the route module to extract it: a slice cannot keep the promise that it computes what the full module computes (an import used only by the page carries side effects the validator reads; implicit conversions run code; keeping everything that might, puts `styled(...)` and `defineStore(...)` calls in the entry and runs them twice). Lift the constraint instead: the record carries a lazy resolver (`lazySearch`), the router resolves it in the async part of a navigation and in `preloadComponents` / RouterView / prefetch, matching stays sync and yields the raw query until then, and a validated value is only read after resolution. Also compare every advertised route export with what the generator emits: this one was advertised and never collected (`useSearch()` was `{}`). Tests: `router/src/tests/lazy-search.test.ts`, `zero/src/tests/fs-router-search.test.ts`, `integration/loader-route-split.test.ts`.

---

### Reading a route file's export by a common name without a mark

A file may export its own `search` (a signal, a function, a component) long before the framework gives that name a meaning. Only a value of `defineSearch`/`lazySearch` counts (it carries `_defineSearch`). The other cases differ. What was meant as the check must not pass as "no check": a plain function and the old name `validateSearch` fail the route scan, which sees them in the file; a plain schema (and a function the scan cannot see, `export { search } from`) makes the page not found, and the reason names `defineSearch`. Anything else, a signal too, is ignored with a warning in development. Use the same answers for the next export of that kind. Code: `uncheckedSearchField` (`zero/src/fs-router.ts`), `_exportedSearch` (`router/src/search.ts`). Test: `zero/src/tests/fs-router-search.test.ts`.

---

### Expecting a value back from a validator the app brings

`validate` of a Standard Schema may also throw (a `transform` that calls `JSON.parse`) or return a promise, and that promise may reject. All of it is "refused": catch the throw, and give the promise a handler before you drop it, because a rejection that nobody handles ends a Node process. One place does this for the address, `_checkSearch` (`reactivity/src/address.ts`). Test it in a real Node process and look at the exit code: vitest catches the rejection for you. Test: `url-state/src/tests/untrusted-node.test.ts`.

---

### An endpoint that returns route-derived output without the route's gate

Any handler that runs a route's loaders, renders its layout, or runs an action declared by it must first run the middleware of every route record whose code it will run, as the requester. Gating by "the URL the request names" misses two shapes zero shipped: (1) server actions — `/_zero/actions/<id>` matches no page, and `POST /<public page>?_action=<id>` ran the public page's gate and then an action declared on `/admin` (ids are deterministic and ship in the client JS); (2) the router's not-found chain — `/admin/<unknown>` with an `admin/_404` renders `[...ancestor layouts, <404 leaf>]`, so the `/admin` layout's loader ran (its data in the 404 HTML and via `/_pyreon/data`) while `admin/_layout`'s middleware listed only page patterns. Fix shape: gate from what the ROUTER resolves (layout records carry a symbol tag, `route-gate.ts`, that names their middleware entry; the dispatcher runs every tagged entry on `resolveRoute(target).matched`), and gate an action as its DECLARING page (build-time id → page map from the action manifest, `_registerActionRoutes`); an action with no determinable route is refused (403), never run ungated. Copy symbol-keyed tags explicitly through any `for…in` record copy (the generated `clean()` dropped it in dev). Reference: `packages/zero/zero/src/{pipeline,route-gate,fs-router,actions-core}.ts`; locked by `tests/gate-actions-and-not-found.test.ts`, `tests/integration/dev-pipeline.test.ts` and the `ssr-node` e2e.

---

### Comparing origins by prefix, trusting the first `X-Forwarded-For` entry

Both treat an attacker-shaped string as structured truth.
  - Origin: `startsWith(reqUrl.origin)` accepts `https://app.example.com.evil.net`, `…comevil.net` and `…com@evil.net`. Parse (`new URL(h).origin`, failure → `null` → reject) and compare with `===` / `includes()`. Parsing also normalizes default ports and reduces a `Referer` to its origin.
  - Forwarded chain: the head of `X-Forwarded-For` is the client's claim; rotating it bypasses a rate limiter and prepending a victim's IP spends the victim's bucket. Trust runs right to left. The deployment declares it via `trustProxy?: boolean | number` (default `false`: forwarded headers, including `X-Real-IP`, are not read; falls back to the transport peer or one shared bucket with a warning). A chain shorter than the declared hop count is discarded, not clamped.
  - Error bodies: return a generic message in production, detail only outside it, and log the real error either way.
  - Reference: `packages/zero/zero/src/actions.ts:originOf`, `rate-limit.ts:makeDefaultKeyFn`; locks `tests/actions.test.ts`, `tests/rate-limit.test.ts`.

---

### Parsing a request-target as a URL relative to a base

`new URL(req.url, origin)` resolves `//other.host/x` and `/\other.host/x` as scheme-relative URLs and `http://other.host/x` as an absolute one, so the CLIENT chooses the URL's origin. Server actions compare the browser's `Origin` header against that origin (the CSRF baseline), so a browser form posting to `https://victim//attacker/_zero/actions/<id>` passed with `Origin: attacker`. The origin comes from trusted config or the transport + `Host`; the target only ever contributes a PATH and query. Every runner and dev entry builds the URL through `requestUrlFromTarget(target, origin)` (`packages/zero/zero/src/adapters/request-runtime.ts`; the emitted runners embed `REQUEST_RUNTIME`, kept equal by a differential test; `@pyreon/vite-plugin` carries `_requestUrlFromTarget` with the same contract). A Host that would re-shape the URL (`/ ? # @ \` or whitespace) is rejected (400). Locks: `tests/request-origin-security.test.ts`, the node runtime-contract test in `tests/adapters.test.ts`, `tests/integration/dev-pipeline.test.ts`.

---

### A request-derived value inside a shared cache's stored body

Anything built from `Host`/`X-Forwarded-*` (an absolute `og:image`, a canonical link) rendered INSIDE the ISR-cached handler is stored once and served to every later visitor, and the default ISR key has no host, so one spoofed-Host request poisons the page. Prefer configured origins (`routeOg.siteUrl`); a per-request value is injected OUTSIDE the cache (`createServer` wraps the final handler with `withRouteOgMeta`, after ISR).

---

### Build internals served as static files

Vite's `.vite/manifest.json` is an internal module graph. A plugin that enables it must remove it on EVERY exit of its hook, not only the main path (the SSG plugin's hybrid early return left it in `dist/`); adapter staging never copies `.vite/`; and the node/bun/deno static servers refuse any path with a `.`-prefixed segment except `/.well-known/` (`isHiddenStaticPath`), falling through to SSR.

---

### `cp(src, dest)` with `dest` equal to or inside `src`

Node's `fs.cp` throws `ERR_FS_CP_EINVAL`. zero's SSR plugin passes `clientOutDir === outDir === distDir` with the server bundle at `distDir/server`, and it catches adapter throws, so the failure was silent and no deploy artifact was staged. All adapters stage through `materialize(src, dest, { preserve })` (`packages/zero/zero/src/adapters/stage.ts`): same dir → no-op; dest inside src → copy top-level entries individually; disjoint → whole-dir copy. Adapter tests must use the same-dir shape production passes. Locks: `tests/{stage,adapters}.test.ts` (same-dir block).

---

### Production SSR shipping the dev client entry

`createHandler` defaults to `clientEntry: '/src/entry-client.ts'` and `DEFAULT_TEMPLATE`, which 404 in production and never hydrate. The SSR build copies the built client `index.html` to `dist/server/template.html`; `createServer` reads it (`readBuiltTemplate` in `packages/zero/zero/src/entry-server.ts`) and passes `clientEntry: false` (`packages/core/server/src/handler.ts`). Verify hydration by running the emitted server in a real browser (`ssr-node` e2e runs `node dist/index.js`), not by reading SSR HTML.

---

### Silent SSG path collisions

Two routes resolving to one URL used to be deduped silently. `detectPathCollisions` runs after `resolvePaths` and the build throws `[Pyreon] SSG path collision — …` listing each collision (`packages/zero/zero/src/ssg-plugin.ts`, with `formatPathCollisionError`). Any aggregation that can produce duplicates must fail loudly or report what it dropped.

---

### Vite-plugin source changes invisible to running dev server

Vite's config bundler resolves `@pyreon/zero` and `@pyreon/vite-plugin` through the `node` condition (`lib/`), while user runtime code loads from `src/`. After editing or reverting plugin source, run `bun run --filter='@pyreon/<package>' build` and restart the dev server before re-running Playwright. See `.agents/rules/testing.md` "Dev-server bisect".

---

### CommonJS behind an installed `@pyreon/*` package, on a dev server

Vite converts CommonJS for the browser only when the importing file is outside `node_modules` and not excluded. Every `@pyreon/*` package is excluded, so in an app installed from npm the browser got `bind-event-listener` as it is ("does not provide an export named 'bind'") and the page with `@pyreon/dnd` stayed empty; `@pyreon/document` failed at its Excel, PDF and PowerPoint export. Builds convert everything and the apps in this repository load our packages from `src/`, so neither shows it. What zero excludes and what the plugin names must come from one search, `installedPyreonPackages`: a list made from the app's own `package.json` missed a package that only a workspace package asks for. A package that brings a new CommonJS library to the browser adds it to `CLIENT_COMMONJS` (`packages/tools/vite-plugin/src/client-commonjs.ts`); `client-commonjs.test.ts` follows the dependencies of the packages in `browser-packages.json` and names a missing one.

---

### Non-atomic writes of manifests read as a set

`_redirects` and `_redirects.json` are read together by deploy adapters, so an interrupted build must not leave a mix. Write to `<target>.tmp.<pid>.<seq>` and `rename` (best-effort unlink of the temp on failure) via `writeFileAtomic` (`packages/zero/zero/src/ssr-build-shared.ts`). Per-page HTML does not need it.

---

### Bare `JSON.stringify(loaderData)` for SSR data embedding

It throws an opaque error on cycles and silently drops functions. All executable embed sites use `stringifyLoaderDataForScript` (JSON responses use `stringifyLoaderData`) from `@pyreon/router` (`packages/core/router/src/loader.ts`), which detects cycles and throws `[Pyreon] Loader returned circular reference at "<route-path>"…`, and strips functions/symbols (including array slots). A boundary that serializes user data owns the serialization and its error message.

---

### Dev-only warnings for missing adapter env vars

`vercelAdapter.revalidate(path)` runs in production webhook handlers, so a warning gated on `NODE_ENV !== 'production'` never reaches the operator and `accepted: false` returns silently. Warnings about missing required config fire in every environment, deduped per process by a module-level Set. Reference: `packages/zero/zero/src/adapters/warn-missing-env.ts`.

---

### A security-sensitive convention left to hand-written code

Ship it instead. `revalidateHandler` (`packages/zero/zero/src/revalidate-handler.ts`) is the webhook endpoint: POST only, the secret in `Authorization: Bearer` only (missing env var → 500, not 200), and a path passes only when its route exports `revalidate`, by the same function the ISR cache asks (`route-revalidate.ts`).

---

### An answer that claims more than the code knows

`revalidateHandler` answered `{ revalidated: true }` without a callback, and `Adapter.revalidate` answered `regenerated: true` when a host had only taken the request. Require the callback, make it return what happened, and name the field after what is known (`accepted`).

---

### Dynamic routes silently skipped under `mode: 'ssg'` without `getStaticPaths`

Without an enumerator, `[id].tsx` produces no `dist/` file and production 404s. Caught by `pyreon/missing-get-static-paths` (warn, scoped to `src/routes/`) and `pyreon doctor --only ssg-audit`. The audit exempts a route declaring any non-`'ssg'` `export const renderMode` (`renderModeOverride` in `packages/core/compiler/src/ssg-audit.ts`); inside `mode: 'ssg'` only `'spa'` is valid, since `'ssr'`/`'isr'` are a build error (`assertModesSupported`). For a dynamic `'spa'` route the SSG build emits `dist/404.html` as the CSR shell (unless `_404.tsx` already wrote one; gated by `ssg.emit404`), so direct links work on static hosts. Locks: `tests/ssg-audit.test.ts`, `ssg-plugin.test.ts`.

---

### A route `revalidate` the build cannot read without running the module

`export const revalidate = TTL`, arithmetic, a string, `export let`, a re-export. The value sets the route's runtime ISR window and the build manifest, so it is read from the AST at route scan by ONE reader, `readRevalidateExport` (`@pyreon/compiler` `fs-route-convention.ts`), which the lint rule `pyreon/revalidate-not-pure-literal` uses too (they cannot disagree): the number a literal DENOTES (`86_400`, `0x3c`, `3_600 as const`) or `false`, also through `const revalidate = 60; export { revalidate }`. Anything else is a `[Pyreon]` build error naming the route and saying what to write. Never match source text with a regex for this: it rejected valid literals the lint rule accepted.

---

### `export const loader = <non-callable>`

`loader = { data: 1 }` or `loader = await fetch(...)` crashes SSR with `loader is not a function` from deep inside `prefetchLoaderData`. `pyreon/invalid-loader-export` (error) rejects object/array/string/number literals and accepts functions, identifiers, calls, member expressions and TS casts.

---

### Lint rules scoped by filename alone

Filename conventions collide. `pyreon/missing-get-static-paths` and `detectDynamicRouteMissingGetStaticPaths` skip files under `src/routes/api/` and files with no `export default` (API routes are never prerendered). Scope convention detectors by path and a structural signal, and run new rules against a real example app, not only synthetic fixtures.

---

### Per-call-site handling of a config enum

Open-coding one branch at each site silently ignores the others, and `audit-types` cannot see it because the type is referenced. `imagePlugin` routes every path (CDN, dev, build) through `generatePlaceholder(input, strategy, size)`; `resolvePlaceholder` rejects an unknown strategy at the config boundary instead of letting it fall through to blur. Reference: `packages/zero/zero/src/image-processing.ts` (used by `image-plugin.ts`).

---
