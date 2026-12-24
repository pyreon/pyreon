---
title: "SSR-rendering Mistakes"
description: "Common ssr-rendering mistakes in Pyreon and how to fix them."
---

> **Generated** from `.agents/rules/anti-patterns.md` (the same source as MCP `get_anti_patterns`). Each entry is a real mistake + its fix; where a detector code is listed, the linter / `pyreon doctor` / MCP `validate` catches it automatically.

### A layer that runs its own effects during a server render

Core's `onMount` never runs on a server because `@pyreon/runtime-server` never calls it. The `*-compat` wrappers call their hooks themselves, so each hook that does not run on a server in the original library has to ask first.
  - One owner answers "is this a server render?": `_requestOwner()` from `@pyreon/reactivity/internal`, the scope of the running request or `null`. It is right in a test that has a DOM, where `typeof document` and `isServer` are not. Give it what has to end with the request: `_requestOwner()?.add(cleanup)`.
  - Hand a component's cleanup over AFTER its body, in a `finally`. Run a list of cleanups with `_disposeAll`, which reports one that throws and runs the rest.
  - Ask for the innermost owner first: an effect, a root, the component, the request (`runAtEnd` in `solid-compat`). A subscription in a root that lives on must not end with the request. In a browser the component stays the owner of what a root in its body registers, because the body runs again and makes the root again.
  - A computation that runs directly, without an effect around it, throws into the body of the component. Solid's resource throws its promise while it loads, so `solid-compat` runs such a computation with `runOnce`, which gives it `undefined`, the answer of the original.
  - Do not guess which hooks run: run the original package. Vue's `watchEffect` runs once and is stopped, Solid's `createRenderEffect` runs once, Svelte's `onDestroy` and Solid's `onCleanup` run at the end, React and Preact run the body again until it sets no state.
  - Tests: `*-compat/src/tests/server-render.test.ts` and `*-compat/src/tests/server-process.test.ts` (a real Node process, through `runInNode` from `@pyreon/test-utils/server`).

---

### Composing a document from `head` alone and dropping `htmlAttrs` / `bodyAttrs`

(#5002). `renderWithHead` returns them separately from the `head` string. `@pyreon/server`'s template functions and zero's SSG injection only filled the three placeholders, so every prerendered page, and every locale, shipped the template's `<html lang>` until hydration. Every document composer writes them into the TEMPLATE's own start tags before inserting head and app, via `applyDocumentAttrs` (`@pyreon/head/ssr`). The callers are `processTemplate` / `processCompiledTemplate` (through `TemplateData.htmlAttrs`), `injectIntoTemplate` (SSG, 404, workers) and `fillDevTemplate`. The rule: the page wins per attribute, `class` is merged, and the client applies the same rule (`syncClassTokens`). Two traps in the same class: (1) a server that writes attributes WITHOUT the client's ownership markers (`data-pyreon-head-attrs`, `data-pyreon-head-class`) hands the client tokens it can never remove (server `light`, client `dark` → `light dark` forever); every server-side writer writes the markers, and head owns only the class tokens it ADDED, so a template or app class (a theme switcher writing `classList`) is never removed. (2) locating `<html>` / `<body>` by the first matching text rewrites a commented-out tag or a script string; `findStartTag` is a small tokenizer that skips comments and raw-text elements, and the compiled path rewrites the joined template once, never per part. Values follow the element renderer's rule (`documentAttrValue`). Streaming (#5011) writes the attributes registered by the shell's first flush point into the shell's tags with the same writer (`prepareDocumentAttrs`); later changes go through the stream's inline applier, a second copy of the client rule (ES5, runs before any module) locked against `dom.ts` by `head/src/tests/stream-attrs-parity.test.ts`. Locks: `head/src/tests/{document-attrs,document-attrs-ownership}.test.ts`, `server/src/tests/document-attrs.test.ts`, `zero/src/tests/{document-attrs,integration/ssg-html-attrs}.test.ts`.

---

### [FIXED, 2026-11] Reading a server-to-client hand-over global (`window.__PYREON_*__`) by truthiness or `typeof === 'object'`

(#4765). In a browser, markup with `id="X"` (or `<iframe name="X">`, `<form name>`, `<embed name>`, `<object name>`, `<img name>`) makes the global `X` resolve to that element, or for a frame to its WindowProxy, whenever no script assigned it: a page whose inline script was not written, or a bridge whose package is not loaded. An element is truthy and an object. Zero's `startClient` took `<div id="__PYREON_LOADER_DATA__">` for server loader data, skipped the initial loader run, and rendered the page without its data; `startClient` (server and zero) and zero's islands runtime called an element shadowing `__PYREON_HYDRATE_STORES__` ("is not a function"); styler's `reset()` called `__PYREON_STYLER_REQUEST_STATE__?.()`; the devtools extension took an element for the framework hook. A null-prototype check is not safe either: a CROSS-ORIGIN frame's WindowProxy (`<iframe name="__PYREON_LOADER_DATA__" src="https://other.example">`) reports prototype `null`, and the first key read throws SecurityError, so the app never starts. Rules: a hand-over DATA global is accepted only as an object literal (prototype exactly `Object.prototype`, what an inline `window.X={…}` evaluates to; never `null`), by a guard that never throws (`try` around the prototype read) and reads no key before it passes, checked by the reader (`isObjectLiteral` in `server/src/client.ts` and `zero/src/object-literal.ts`; zero runs the initial loaders when the loader data is not one) AND by the payload's owner, so hand-written client entries are covered too: `hydrateLoaderData` (router; returns whether it applied the blob) and `hydrateStores` (store). `?? {}` does not catch an element. A FUNCTION slot is called only after `typeof === 'function'`, never `?.()` or truthiness. A check that must read a key of the global (`isPyreonDevtools` reads `getComponentTree`) wraps the read in `try`. A NUMBER slot only after `typeof === 'number'` (`__PYREON_CLOCK__`). Trusted client configuration lives in module scope (see the Islands entry on DOM attributes). Assigning a global creates an own property, which wins over named access, so only READS of a global something may not have assigned need the check; server-only reads (registry-provider slots, `__PYREON_DEHYDRATE_STORES__`, `__PYREON_SSR_TEMPLATE__`) have no named access. happy-dom has no named access (in vitest `window.X` stays `undefined` after planting `id="X"`): a unit test assigns the element (or a Proxy whose reads throw, for a cross-origin frame), and a `*.browser.test.ts` plants it (a sandboxed `srcdoc` iframe is a real cross-origin frame). Locked by `zero/src/tests/client-named-access{,.browser}.test.ts`, `server/src/tests/client-named-access.browser.test.ts`, `router/src/tests/loader.test.ts` and `store/src/tests/hydration.test.ts` ("not an object literal").

---

### [FIXED, 2026-11] A process-wide counter used to mint ids that must match across the server render and hydration (`createUniqueId`).

One module-level counter, never reset: the server's kept growing across requests, the client's restarted at 0 on every page load, so the `id` in the server HTML and the id the hydrated component held in its closure were different strings (`aria-controls="pyreon-2-listbox"` against a listbox that later rendered `pyreon-7-listbox`); `_resetIdCounter` had no caller and two concurrent renders shared one counter. **Fix: the counter is a CONTEXT value** (`IdScope`), not module state. The server seeds each request stack with a fresh page scope (`_requestIdFrame`, in `renderToString`, `runWithRequestContext` and `renderToStream`), so every request counts from 1; the client's default scope starts at 0 on a page load, so both count the same components in the same synchronous order. **An island is the case a counter alone cannot solve**: it hydrates later as a SEPARATE root, so the page's walk never reaches its subtree, and the server's page counter had advanced through it. Each island therefore gets its own namespace (`pyreon-i1-…`, taken in document order BEFORE the loader awaits, so a slow chunk cannot reorder it), written to `data-id-prefix`; `_IslandIds` provides it around the island on the server and around the island's root when it hydrates. No per-component cost: only `createUniqueId` reads the scope. **Known limit, stated rather than hidden**: it holds while the components that call it render in the same order on both sides; a streamed Suspense boundary that resolves out of order is the exception. **A bare `hydrateRoot` counter reset was rejected** — islands hydrate as separate roots against one server sequence, so a reset collides them. Reference: `packages/core/core/src/props.ts` (`IdScope`, `_requestIdFrame`, `_IslandIds`), `core/server/src/{island,client}.ts`; locks `runtime-dom/src/tests/unique-id-hydration.test.tsx` (per-request, concurrency, SSR→hydrate), `server/src/tests/island-ids{,-hydrate}.test.ts` — bisect-verified (ignoring the scope fails three specs; ignoring `data-id-prefix` on hydrate fails with `expected [ 'pyreon-4' ] to deeply equal [ 'pyreon-i2-1' ]`).

---

### [FIXED, 2026-11] A client that adopts server markup by a marker the server never writes duplicates instead of hydrating

(`@pyreon/head`). `dom.ts` seeds its managed set from `[data-pyreon-head]`, but the SSR serializer emitted bare tags, so every hydrated page (pyreon.dev included) held two of each `<meta>`/`<link>`/JSON-LD `<script>`: the static HTML was right, and nothing failed. **Rule: an adoption key is a contract with two halves; define it once in a module both import (`HEAD_ATTR` in `head/src/context.ts`, so the client never imports the serializer) and test it by running the SERVER output under the CLIENT in a real browser.** Locks: `head/src/tests/head.browser.test.tsx` ("hydrating over server-rendered head tags"), `e2e/ssr-showcase.spec.ts` ("head tags after hydration"), and the marker test in `head.test.ts`.

---

### A cursor that skips a byte-ambiguous node unconditionally cannot honour a client child that IS that node — decide by the VNODE, never the DOM

(hydration whitespace, #3832). `firstReal`/`nextReal` skip whitespace-only text because server formatting whitespace is ignorable, but SSR of an explicit `{' '}` emits the SAME bytes, so `<First/>{' '}<span/>` skipped the server's space, warned `expected TextNode, got 1` and inserted a duplicate. The DOM cannot disambiguate; only the parallel vnode walk can. **Fix**: a whitespace-only text vnode looks BACK (`skippedWhitespaceBefore`) for the node the cursor walked past, adopts it (splitting a parser-merged run), and marks it in a `WeakSet` so no later whitespace vnode re-claims it; every other vnode keeps skipping. Walk back over formatting comments AND empty text nodes — `isWhitespaceOnly('')` is vacuously true, and hydration itself inserts empty nodes for `''` children (the fuzzer found this on its first run). Pure compiled templates were never affected (the verifier's template match already tolerates their baked whitespace); only the h()/component walk was. **Detection lesson: the parity fuzzers could not have caught it — the grammar's text pool had no whitespace-only string.** A differential fuzzer is only as strong as its INPUT alphabet; add the byte-ambiguous values (` `, `\n`, `\t`, empty) to every text pool. Reference: `runtime-dom/src/hydrate.ts:skippedWhitespaceBefore`; locks `hydrate-explicit-whitespace{,-compiled}.test.tsx` (bisect-verified: 29/42 fail on revert) + both parity fuzzers at 5000 seeds.

---

### [FIXED, 2026-09] `<Suspense>` saw only its DIRECT child; a boundary that REPLACES its content to suspend for a nested descendant tears down the descendant's ancestors.

A lazy nested inside the content never triggered the fallback. The naive fix — the boundary's accessor returns the fallback while a registered descendant is pending — unmounts every ancestor of that descendant (state lost, setup and `onMount` run twice, and it can only be discovered by mounting first). The fix keeps the content MOUNTED and moves its DOM range into a detached element while the fallback shows (`core/src/suspense-attach.ts`, reached by runtime-dom through the `Symbol.for('pyreon:suspense-attach')` handler on the component), the Vue model; every Pyreon boundary resolves its live parent through its own marker, so off-screen content stays reactive. Descendants register with the nearest boundary through context (`SuspenseBoundaryContext`). Second trap in the same change: the fallback is mounted into a LIVE parent, where `mountChild` hands back a no-op remover at `_elementDepth > 0` — bracket it and remove explicitly (the Portal-dispose rule). Third: the holder must be an element, never a `DocumentFragment`: `detachNode` reads a fragment parent as "already gone" and skips the removal, so content replaced while off-screen came back next to its replacement. Inside SVG and MathML the holder is a copy of the parent, because new elements take their namespace from it (`suspense-offscreen.test.tsx`). Locked by `suspense-nested.test.tsx` + a Chromium off-screen spec, bisect-verified.

---

### [FIXED, 2026-09] A hydration cursor that doubles as the insert anchor goes stale once range adoption consumes it

`hydrateMountHole` passes the hole's cursor as BOTH `domNode` and `anchor`. A trailing `<Suspense>` absorbed into `_mountChild` (`templatizeComponentChildren`, default-on) had no `next`, so it inserted its `/suspense` end marker before `anchor` — the `<!--$-->` its own range adoption had just removed → `NotFoundError`, the component failed to hydrate and its content vanished. Rule: after a walk that may REMOVE nodes, re-validate any reference before using it as an insertion point; `anchor` is only an end delimiter while it is a LATER live sibling (`anchor !== domNode && anchor.parentNode === parent`), else append (a hole is trailing). Found only by the playground e2e. Reference: `runtime-dom/src/hydrate.ts:hydrateComponent` + `tests/suspense-mount-hole-hydrate.test.tsx` (bisect-verified).

---

### [FIXED, 2026-09] A still-loading `lazy()` rebuilt its server range at hydration, and a boundary that SUBSCRIBES to its child's loading state remounts it on load.

The server waits for every lazy, so its HTML holds real content; the client chunk usually has not landed when `hydrateRoot` runs. The lazy's first client render was nothing, so the range was discarded (identity, focus, typed input lost) — and a bare core `lazy()` never rendered at all afterwards, because its wrapper read `loaded()` once in a component body. Two layers had to change. (1) The lazy PROTOCOL is the oracle a generic accessor lacks: a type with `__load` reporting pending (`__pending ?? __loading`) over a `<!--$-->` range is not run; the range is skipped and hydrated once `__load()` settles, inside the context owner captured at the walk (`hydrate.ts:hydrateDeferredLazy`). The lazy's output became an ACCESSOR to give it that range on the server. (2) `<Suspense>` must render the child during a walk AND not read `__loading()` there — a tracked read re-runs the accessor on load and REMOUNTS the child over the nodes it just adopted; a VNode is not identity-skipped by `mountReactive`. **Rule: a reactive parent of a deferred-hydration child must not subscribe to the state the deferral waits on.** Locked by `runtime-dom/src/tests/lazy-hydration-deferred*.tsx`, the lazy arm of `hydration-parity-fuzz.test.tsx`, and a real-Chromium typed-input spec (all bisect-verified).

---

### [FIXED, 2026-09] A security gate placed AFTER the endpoints it guards, or matched on a path that includes the query.

Zero's `createServer` mounted API routes, actions, island fragments and the `/_pyreon/data` single-fetch endpoint BEFORE route and app-wide middleware, and matched route middleware against `ctx.path` (`pathname + search`). So `/admin?x=1` skipped `/admin`'s auth middleware, `/_pyreon/data?path=/admin` returned its serverLoader data with no middleware at all (every client-side navigation takes that path), and the documented `rateLimitMiddleware({ include: ['/api/*'] })` never ran for `/api`. **Rules: (1) middleware that can refuse a request runs before every handler that can answer one; (2) match on the pathname, never on a string that carries the query; (3) an endpoint that serves data FOR another path (a data/fragment/preview endpoint) must be gated by THAT path's middleware.** The same audit found the sibling "the build and the runtime disagree" class: the generated server entry could not import `vite.config.ts`, so `zero({ mode: 'isr', base, routeRules })` shaped the build and did nothing in production — fixed by injecting the serializable config as a define (`__ZERO_SERVER_CONFIG__`). Why it shipped: every gate ran dev servers, unit calls or node-invoked functions, and the one production e2e asserted "same HTML twice", which uncached SSR also satisfies. Reference: `packages/zero/zero/src/entry-server.ts:routingPathname` + `server-config.ts`; locked by `tests/request-pipeline.test.ts` and the `ssr-node`/`isr-node` e2e guarded-route + `x-isr-cache` specs (all bisect-verified).

---

### Deciding on one path while the router acts on another.

A middleware rule compares `ctx.url` as text, the router accepts several spellings of a path, an endpoint acts for a page at another URL, and one URL can match several patterns. **Rules: (1) reduce a request to ONE canonical path before the first middleware (`_canonicalRequest`), and use the same function wherever a path arrives as data (`_canonicalPathname`, the data endpoint's target); (2) where two spellings are both legitimate requests (outside `base`, `%40` for `@` in a param, `%2F` in a catch-all), run the gates for each, never pick one; (3) an endpoint that acts for a page declares that page (`PipelineEndpoint.pages`), and the gates run for the URL sent AND the page (replacing one by the other drops the rules written for it); mounting it any other way fails `gate-request-path.test.ts`; (4) find what guards a page by the record the router resolved (a tag on the record); a pattern match may only ADD a guard, and a pattern (`/files/:path*`) is never resolved as if it were a path; (5) when gates run for several URLs, state they left for one (`ctx.locals`) must not decide for the next.** Middleware that compares ENDPOINT paths reads `requestUrl(ctx)`. Middleware runs for a second URL only from the first one that read `ctx.url` / `ctx.path` (`_forEachUrl`); per-request work (a session, a response hook, a one-time token) is wrapped in `oncePerRequest`. Reference: `packages/core/server/src/canonical-path.ts`, `packages/zero/zero/src/{pipeline,request-pages}.ts`; locked by `canonical-path.test.ts`, `gate-request-path.test.ts`, `route-gate-tree.test.ts`.

---

### Quantified regex over an ambiguous character class is polynomial ReDoS

`/^[\u0000-\u0020\s]+|[\u0000-\u0020\s]+$/g` looks like a safer `trim()` but is O(n²), because `\u0000-\u0020` already contains every `\s` character below U+0080, so the engine retries from every position. A hardening function is the worst place for this: its input is attacker-supplied by design (here a `?next=` redirect target on every SSR redirect).
  - Keep every quantified class unambiguous (no member reachable two ways).
  - For a leading/trailing scan, prefer an index walk: `while (i < end && s.charCodeAt(i) <= 0x20) i++` cannot backtrack. `<= 0x20` is also exactly the "C0 control or space" set the URL parser strips.
  - A configured pattern (`/a/*/b/*`) is matched directly, never turned into a regular expression: each `*` becomes a `.*`, and the time for one path grows with every wildcard. zero has one matcher for characters and path segments alike, `matchWildcards` in `packages/zero/zero/src/wildcards.ts` (test: `zero/src/tests/wildcards.test.ts`).
  - Numeric attributes have the same trap: optional punctuation between two digit runs, or optional units between two whitespace runs. Trim and strip units separately, then use disjoint decimal alternatives and reject non-finite values. Native Flow SVG locks this with a bounded worker through the published API (`flow-svg-number-regressions.test.ts`).
  - A CodeQL check reporting "New alerts in code changed by this pull request" is never a pre-existing alert; read the annotation.
  - Fix: `packages/core/router/src/redirect.ts:normaliseTarget`. Test: `router/src/tests/redirect-normalisation.test.ts`.

---

### An origin check compares resolved origins, never URL text.

Resolve both URLs the way `fetch` will (`new URL(url, base).origin`, the base being the inbound request's or the document's) and compare the results: a URL that starts like a path can name another host. In `@pyreon/http` that is `isSameOrigin` (`src/origin.ts`), used by `bearer()` and `forwardHeaders()`; its table runs in Node and in Chromium (`src/tests/origin-cases.ts`). `URL.origin` is the text `null` for every custom scheme (`app://local`), so there scheme and host are compared, and two URLs without a host never match.

---

### A request body is read under a limit, counted while it is read.

`await req.text()` followed by a length check has already buffered the whole body, and `Content-Length` is optional. In zero every body goes through `readBodyWithin(req, limit)` (`packages/zero/zero/src/read-body.ts`), which cancels the stream at the chunk that passes the limit, without waiting for the cancel. On `node:http`, an answer that goes out before the body has arrived (`!req.complete`) leaves the socket paused, so the next request on it is never seen, and closing at once can reset the connection before the client has read the answer. The Node runner leaves a body somebody still reads alone (a 202 with the work in the background) and drops the rest of any other for at most 2 s, a cancelled one or one left by an answer of 400 or higher at once, any other without a reader 1 s after the answer (`__pyreonFinishBody` in `zero/src/adapters/node.ts`, test: `zero/src/tests/node-runner-keep-alive.test.ts`).

---

### An unanchored "opener, negated run, closer" regex is quadratic when the closer is missing

In `/<[^>]+>/g`, `/!?\[([^\]]*)\]\([^)]*\)/g` or `/\{([^}]*)\}/g` the negated class admits the OPENER, so on `'['.repeat(1e5)` every opener scans to the end, fails, and the engine retries at the next one (4 s). The same shape: `/([A-Za-z][\w-]*)=…/g` retries at every letter of a long run, and `^\s*` under `m` restarts at every line start and sweeps all following blank lines (`\s` contains `\n`). Markdown, code-fence meta and frontmatter are author content and may come from contributors or a CMS.
  - Bound line-start runs to one line: `[^\S\n\r\u2028\u2029]*` (`\r` and U+2028/9 are line starts under `m` too, so excluding only `\n` stays quadratic on CR input).
  - For delimited spans, use a scanner that remembers the next closer (no closer after one opener means none after any later one): `zero-content/src/_shared/linear-scan.ts`. Prove a rewrite exact with a seeded differential against the old regex plus a real-content corpus, and lock it with a 1e5-character timing case that fails on the old regex: `zero-content/src/tests/_linear-scan-equivalence.test.ts`.

---

### A server-side authorization step that FAILS OPEN on an exception

A guard, route middleware or any check that decides whether a route's content may be sent must treat a throw as "not approved". A throw proves nothing about the visitor (an auth service that is down, a timeout, a bug), and a client-side re-check cannot take back HTML and embedded data the server already sent. Contract (`@pyreon/router`): on the server, a `beforeEnter` / `beforeEach` / route `middleware` that throws or rejects during the initial navigation yields outcome `error`; `_approveInitial` (behind `router.preloadComponents` and `preloadRoute`) rejects with that error, the initial gate stays set, and no loader runs. Every host already turns a preload rejection into its error path: `createHandler` (string and stream) answers 500 `no-store` through `onError` before any byte is flushed, `renderPage` rethrows (zero SSG records the path in `errors[]` and writes no page; zero dev shows the overlay), ISR stores no non-2xx answer. A guard that can only decide in the browser returns a value on the server itself (`isServer`); never detect "browser-only" from the error (`ReferenceError` / `typeof window`): an outage can throw the same type. The same rule covers everything that serves content or data DERIVED from a route: `runServerLoaders` (zero's `/_pyreon/data`) runs the target's initial navigation before any `serverLoader` and answers `{ kind: 'denied', status: 403 }` (a guard returned false), `{ kind: 'denied', status: 404 }` (a guard's `notFound()`), the redirect, or `{ kind: 'guardError', error }` (a guard or middleware threw; decided where it was caught, the error object is never marked), or `{ kind: 'prepareError', error }` (the route's lazy `validateSearch` chunk failed in the preparation step, which runs BEFORE any guard so guards and loaders see the same validated search), and rejects only for a server loader's failure; the client router CANCELS a navigation on a 403/404 data answer; it and `preloadRoute` throw when the router is at another URL than the path they serve (`_isOwnUrl`). `prefetchLoaderData` gates the router's initial path the same way, and `serializeLoaderData` emits only the rendered chain, and nothing while the initial gate is set. zero's route OG image renders nothing (404 `no-store`) for a route whose guards did not approve it. A guard that navigates (`push()`) instead of returning a path supersedes the initial navigation: on the server that is a redirect to where it went, never approval of the abandoned target. A guard's (or route middleware's) `notFound()` on the server answers a BARE 404, decided by WHERE it was caught (only `renderPage`'s preload step turns it into `{ kind: 'guardNotFound' }`; a component's `notFound()` during render stays a render failure) (`createHandler` `guardNotFoundResponse`: no layout, no route component, no loader, no head, no blob, `private, no-store`; data endpoint 404 `{ "error": "not found" }`; client cancels). Rendering the app's not-found page for a denied chain was tried and cut (#5106): every chain selection re-rendered something the guard denied (the denier can sit on the top-level not-found chain: route groups, a root layout guard; catch-all routes; layouts rendered without loaders; client and hydration disagreeing). A not-found PAGE comes from a loader's `notFound()`. The guard's SERVER answer gates both the page and its data request, so a guard that cannot decide on the server must PASS there and the data is protected by the loader or middleware that holds the credentials; denying on the server makes a server loader unreachable by navigation. The data request's `from` is client-supplied: advisory, for navigation UX only, validated like the target, unresolvable → START, never changes which loaders run. It is decided in ONE place (`dataRequestFrom`): a navigation to another location sends the route it leaves; reloading the route on screen (revalidate, a replace of the current URL, the cold start) sends the `from` of the navigation that committed it (`committedFrom`), or none. Sending the target itself broke wizard-step guards after every `<Form revalidate>`.  Not guarded by router guards (gated by server `middleware` only): zero actions, API routes, server-island fragments (a signed marker can be replayed until it expires). Not covered: a guard that never settles hangs the request (no timeout), as a loader does; nothing is sent. `preloadComponents(path)` for a path other than the initial one gates nothing (client link prefetch); a server host must create the router at the path it renders (`createHandler` hands the router the base-ful URL so the base is stripped once). Locked by `router/src/tests/initial-navigation-guards-ssr.test.ts`, `server/src/tests/initial-guards-ssr.test.ts`, `zero/src/tests/guard-throw-fails-closed.test.ts`, `zero/src/tests/og-route-runtime.test.ts` and the `ssr-node` / `isr-node` production-truth spec for `/guard-throws`.

---

### URL guard that classifies the handed string, not the browser-preprocessed one

The WHATWG URL parser first strips leading/trailing C0 controls and space, then removes all ASCII tab/newline from anywhere. `trim()` covers neither fully, so `"\u0000//evil"` and `"/<TAB>/evil"` resolve off-origin, and `"java<TAB>script:alert(1)"` resolves to a live `javascript:` URL.
  - Normalise exactly as the consumer does, then return the normalised value — inspecting one string and returning another is a bypass by construction.
  - Use the platform URL parser as the test oracle, not a hand-written table.
  - Fix: `packages/core/router/src/redirect.ts:normaliseTarget` (used by `classifyRedirectTarget`). Test: `router/src/tests/redirect-normalisation.test.ts`.

---

### `</`-only escaping of JSON in an inline `<script>` is bypassable

`<!--` followed by `<script` puts the tokenizer in script-data-double-escaped state without any slash, so `<!--<script>alert(1)//` survives. Raw U+2028/U+2029 in JSON are line terminators in a script and cause a `SyntaxError`.
  - For DATA (JSON): `.replace(/</g, '\\u003C').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')`. `JSON.parse` round-trips it byte-identically.
  - For CODE (raw JS source): escape only `</`. `\u003C` in raw JS breaks every `<` operator. The `scriptSafe` helpers in `packages/fundamentals/{code,charts,rich-text,flow}/src/webview.ts` are correct as they are.
  - `__PYREON_LOADER_DATA__` (`html.ts`, `render-page.ts`) and the transfer scripts (`__PYREON_TRANSFER__`, `transfer-script.ts`: store state in string and stream mode) all go through `stringifyLoaderDataForScript` (which wraps `stringifyLoaderData`) in `packages/core/router/src/loader.ts`. So does `@pyreon/atlas`'s `bakedRpcScript` (`build/bake.ts`, the static-site RPC payload: component names and answers are user-shaped).
  - Tests: `router/src/tests/loader.test.ts` (`inline-<script> context escaping (security)`), `server/src/tests/server.test.ts` (`buildScripts neutralises the <!--<script> script-data bypass`).

---

### JSON interpolated into an executable script is a JS object literal, not JSON

In `<script>window.X=${json}</script>` a `"__proto__":` key SETS THE PROTOTYPE instead of creating the key. A user-keyed map holding that key (usernames, tags, slugs, uploaded JSON) loses it on the client and every missing-key lookup inherits its fields, while a `res.json()` reader of the same data keeps it, so SSR-hydrated and client-navigated pages disagree.
  - Emit the key as the computed `["__proto__"]` (an ordinary own property in a literal), only for KEY tokens, never inside string contents: `stringifyLoaderDataForScript` in `packages/core/router/src/loader.ts`. Output without that key is byte-identical to the JSON. Keep `stringifyLoaderData` (JSON text) for JSON responses and `type="application/json"` blocks, which `JSON.parse` reads correctly.
  - Lock: `server/src/tests/script-embed-oracle.test.ts` — a seeded fuzz that parses every embed with parse5 (no breakout element) and EVALUATES each script, asserting the same own keys and only standard prototypes at every depth.

---

### Per-key registry caching resolved values leaks across SSR requests

A module-level `Map` keyed by a user key (`defineStore('cart')`, `useCookie('session')`, `Model.asHook('cart')`) is correct in a browser and a cross-request bleed on a server. A cache of resolved values also makes any accessor-shaped seam beneath it unreachable (`setCookieSource`'s per-request accessor was read once, then short-circuited).
  - Isolate both the cached value and the bytes under it (e.g. `useMemoryStorage`'s backend map) behind the same per-request map.
  - A provider must be able to return `undefined` ("no request scope, use process default"). `() => als.getStore() ?? new Map()` fabricates a throwaway map outside a render and breaks refcounts and singletons.
  - Resolve on EVERY access, never wire at request open: each package asks `globalThis.__PYREON_REQUEST_REGISTRY__(name)` (published by `@pyreon/runtime-server`, answered from the active request's `RequestCtx.registries`, created on first use) in its `getRegistry()`. Wiring a setter only when a request opened left every request already in flight when the package first loaded (a lazy route chunk importing `@pyreon/store`) on the process default map, shared with every other request in that window (#5012 review F12; `store/src/tests/registry-seam.ssr.test.ts`).
  - Sweep siblings with `grep -rn "new Map<" packages/fundamentals/*/src` when fixing one.
  - happy-dom hides this (`isServer` is false, `useCookie` reads `document.cookie`); regression specs use `// @vitest-environment node`.
  - Code: `packages/fundamentals/storage/src/{registry,custom}.ts`, `packages/fundamentals/state-tree/src/model.ts`. Tests: `storage/src/tests/ssr-request-isolation.test.ts`, `state-tree/src/tests/ssr-request-isolation.test.ts`.

---

### Inferring where request-scoped data came from to decide caching or serialisation (#5031, #5012).

#5031 ran middleware and the page render in one request scope and then decided, per channel (store writes, query events, cookie entries, context frames, styler rules), whether the page received visitor data: by object identity, write events, "created before the render" flags and per-frame phases across async boundaries. Six security reviews each found a new cross-visitor leak (in-place mutation, `update` returning the same object, a late un-awaited write, `initialData`, `hydrate()`, a mutation, a cookie default, a response filter, a middleware-built page): every channel × every exit × every render API needed its own rule. **Rule: isolate by scope, and mark at ONE explicit channel.** Middleware, API routes and actions run in the request's handler scope; the page render runs in its own fresh scope and cannot reach the handler's state at all (there is no reference path, so nothing to infer). Data reaches the page only through `ctx.locals`: `provideRequestLocals` hands the page a frozen snapshot and marks the request per-visitor when any key holds a value; one exit (`HandlerScope.finish`) applies the header rule to every response, and ISR asks the mark, never a header. Code: `runtime-server/src/request-scope.ts`, `server/src/locals.ts`. Tests: `query/src/tests/server-handler-scope*.ssr.test.ts`.

---

### A module slot written per request on the server.

`setCookieSource(header)` called per request, a module-level theme or locale signal a render writes (`setTheme`, `setSSRThemeDefault`, `setLocale`): one value per PROCESS, so a render that resumes after an await (a loader, an async component, a streamed boundary) reads the value the last request wrote, i.e. another visitor's. A JSDoc "call once at startup" does not stop a per-request call (#5068, #5069). Contract:
  - Per-request input comes from the request scope, never from a slot a request writes. The request's frames carry its `Request` (a render frame inherits its parent frame's, or takes `runWithRequestContext(fn, { request })` / `renderPage`'s `request`); read it with `currentRequest()` (`@pyreon/server`), or from a client-safe package through `globalThis.__PYREON_CURRENT_REQUEST__` (`useCookie` does). Undefined outside a request.
  - A module signal apps may write on the server is a request-scoped facade (`requestScopedSignal`, `packages/zero/zero/src/request-signal.ts`): inside a request it reads and writes that request's own signal in `__PYREON_REQUEST_REGISTRY__`, created from the module value; outside one it IS the module signal, so a startup default stays every request's default and no request overwrites it. "Inside a request" is "the registry answers", never a `typeof window` guess.
  - A setter that is only safe once per process (a string slot) is removed or refused, not dev-warned.
  - Reading the request during a page render marks it per-visitor, at ONE point (`currentRequestOfFrame` in `runtime-server/src/index.ts`): the page now depends on the visitor (including a visitor who sent no cookie, or an anonymous render would be stored and served to the next visitor). A handler frame is not marked. A STREAMED page renders while its body is read, so ISR reads the mark again after consuming the body (`markedNow` in `isr.ts`), never only when the handler returns.
  - **Every route to the request goes through that point, including the ones the framework hands out (#5132).** A loader's `ctx.request` is an accessor built in ONE place: the router hands the request over in `withRequest` (`router/src/loader-context.ts`) through `__PYREON_LOADER_REQUEST__`, and the server renderer installs it (`attachLoaderRequest` in `runtime-server/src/index.ts`; with no renderer it is a plain property, and a browser bundle carries only the hand-off). A read marks TWO frames: the OWNER, the render frame the context was built in (the request whose data the getter returns), and the READER, the active frame as `currentRequest()` marks it. Marking only the reader leaked: a loader handing its context to a batcher whose flush timer another request set, or to a worker started at module load, read it in a foreign frame or none, and the owner's page was stored and served to the next visitor, also under a pathname `cacheKey`. Assigning `ctx.request` replaces the value; reading it back still marks. Handing a loader (or any user callback that runs in a page render) the `Request` object directly bypassed the mark, and ISR stored an anonymous render that a signed-in visitor then got as a HIT. A custom `cacheKey` does not lift the mark. The flip side: framework code must never read the accessor on the user's behalf. A spread, `Object.assign`, destructuring or a logger that walks the context reads every getter and would mark every page per-visitor (ISR silently off): copy a context with `Object.defineProperties({}, Object.getOwnPropertyDescriptors(ctx))` (`queryReadKeys()` does). The ONE unmarked look is preview: the accessor's context also carries a non-enumerable function under `Symbol.for('pyreon.loaderRequestIn')` that answers only whether the request is in a `WeakSet` (checked with the intrinsic `WeakSet.prototype.has` captured at load, so it never hands the request out); it answers WITHOUT marking only for zero's own preview set (`Symbol.for('pyreon.zero.previewRequests')`), and marks like a read for any other set (an app's `loggedIn` set would otherwise store member content unmarked). `isPreview(ctx)` / `getCollection(name, ctx)` use it. It is safe only because ISR bypasses its cache for any request carrying the preview cookie; do not grow it into a general unmarked reader. Tests: `router/src/tests/loader-request-accessor.test.ts`, `runtime-server/src/tests/loader-request.test.ts`, `zero/src/tests/loader-request-per-visitor.test.ts`, `zero/src/tests/loader-request-owner.test.ts`.
  - Tests: `query/src/tests/server-request-cookies.ssr.test.ts` (overlapping requests and Alice → anonymous → Bob through createHandler, zero and createISRHandler, string and stream), `zero/src/tests/request-scoped-theme-locale.test.ts`.

---

### A process-wide list a server request appends to

(`registerErrorHandler` called in a component or middleware, #5070): it grows by one per request forever, and every later error runs every earlier visitor's handler. Each registration is its own RECORD `{ handler, request }` (`core/src/telemetry.ts`). `request` is the request's IDENTITY shared by all its frames (`__PYREON_REQUEST_GROUP__`, keyed by the frames' shared mark in `runtime-server`), never a frame's owner scope: middleware runs in a handler frame and the page in its own render frame, and a per-frame key made a middleware-registered handler deaf to its own page's errors. `request.onEnd(unregister)` removes the record when the request's LAST frame ends (after the render and a streamed body; at once if it already ended). Unregister removes the record, never "every record with this function": the same function registered at startup and during a request is two registrations (class A). A request's records hear only that request's errors. Tests: `runtime-server/src/tests/request-error-handler.test.ts`, `query/src/tests/server-request-error-handlers.ssr.test.ts`.

---

### A module first loaded during a request runs its top-level code in that request.

On Node, a dynamic `import()` evaluates the module inside the importer's async context. So a lazily loaded layout's top-level `registerErrorHandler` / `setSSRThemeDefault` was treated as per-request: tied to the first request that reached the route, gone or invisible for every later one. Every framework point that first loads app modules while serving goes through ONE seam: `_loadOutsideRequest` (`runtime-server/src/request-scope.ts`, `AsyncLocalStorage.exit`), published as `__PYREON_LOAD_OUTSIDE_REQUEST__` for client-safe callers (router `preloadComponents`, zero's `loadOutsideRequest`, and zero's GENERATED server routes, whose page `validateSearch` (loaded first, by the router's prepare step), guards and loaders import the page module before its lazy component: `__pyreonLoadOutside(() => import("…"))`, server graph only, the import kept literal for chunking). Core's `lazy()`, Solid's `lazy()` and Vue's `defineAsyncComponent()` go through `_loadOutsideRequest` from `@pyreon/core/internal`, which reads that global. A new load point (a lazy chunk, a manifest of `() => import()` thunks) uses this function; never fix a single consumer instead. Bun does not reproduce the inheritance; vitest (Node) does. Tests: `zero/src/tests/request-scoped-theme-locale.test.ts` ("a lazily loaded route module…"), `zero/src/tests/request-lazy-route-modules.test.ts` (generated routes from a real folder), `runtime-server/src/tests/lazy-ssr-process.test.ts` (`lazy()` in a real Node process).

---

### A `globalThis` bridge recognised by truthiness

In a browser, an element with `id="<name>"` is a truthy named global, so `if (g.__bridge__) return` never installs the bridge and `g.__bridge__?.(…)` throws "not a function". Check `typeof … === 'function'` both where the bridge is installed and where it is called (`__pyreon_report_error__` in `core/telemetry.ts` and `reactivity/effect.ts`; `__PYREON_REQUEST_REGISTRY__` / `__PYREON_CURRENT_REQUEST__` readers). Tests: `core/src/tests/telemetry.test.ts`, `zero/src/tests/request-scoped-theme-locale.test.ts`. The dev-only `__pyreon_count__?.()` sink (about 120 call sites) still reads by optional call.

---

### A render API that inherits a non-render request frame.

`renderToString` / `renderToStream` inherited ANY active request context, so an email an API route rendered for carol saw the admin's stores, query cache, context and ids (#5031 round 6, G8). A render API inherits only a RENDER frame (`runWithRequestContext`, a page render, a nested render); from a handler frame it opens a fresh request, exactly as with no frame at all. Its styler bag follows the same rule (`withStylerSSRScope` reuses an active bag only inside a render frame). Test: `runtime-server/src/tests/handler-scope.test.ts`.

---

### A cache object the APP creates at module scope in server-rendered code (`const queryClient = new QueryClient()` in a layout module)

A module is evaluated once per server process, so an object it creates is shared by every request. A query client there is one cache for every visitor: a server render runs `useQuery`'s `queryFn`, loaders call the client, and `dehydrate(client)` serialises the whole cache, so one visitor's data can be rendered, dehydrated or (behind ISR) cached for another, and the cache grows for the life of the process. `@pyreon/query`'s `QueryClient` (#4998) is therefore request-scoped as an OBJECT, not per call site:
  - While a server request is active, every method of the client and of its caches runs on that request's own client and caches, created on first use, starting empty, and cleared when the request ends. The request is identified by its owner scope (`_requestOwner()` from `@pyreon/reactivity/internal`), never by `typeof document` (a server may register DOM globals). Per-request state lives in a `WeakMap` keyed by that scope, and anything with timers is cleared in `scope.add(fn)`.
  - Deny by default: what code outside a request writes to the client (startup, jobs, a custom server that opens no request scope) is never rendered by a request, and Pyreon's `dehydrate` on a server outside a request returns an empty state for a request-scoped client. There is no API that copies shared data into requests. Public data every request may read: a memoised `queryFn` (a module-level cache of the PUBLIC value, so each request's query resolves from memory), or a second client created with `shareAcrossRequests: true` used only for public data. Callbacks a request passes in (`removeQueries` / `findAll` predicates, `setQueriesData` updaters, `shouldDehydrateQuery`) must only ever receive that request's own objects.
  - The default caches are Pyreon's and request-scoped, and `getQueryCache()` / `getMutationCache()` return the client's own Pyreon cache inside and outside a request (never the request's copy), so a reference kept at module scope or obtained during a request and kept is safe. No routed method may hand the request's private copy to user code: the `client` TanStack passes to a `queryFn` / `mutationFn` is the user's routing instance (a request's caches build queries and mutations with it), and a query still belongs to the request cache that built it. A plain TanStack cache passed in is NEVER mutated (no prototype swap: the user may share it with another client): each request gets a cache built from it (same `config`, events forwarded to its listeners, the user's constructor not re-run), and a module-scope reference to it is not request-scoped (dev warns once at construction on a server). Per-client settings are never stored on a cache object two clients can share: a Pyreon cache's scoping is fixed by the clients that use it, and giving one Pyreon cache to a request-scoped and a `shareAcrossRequests` client throws. Observers and queries are NOT request-scoped: they are request objects. Never create a `QueryObserver` at module scope on a server; the hooks create theirs on the request's client.
  - Defaults (`defaultOptions`, `setQueryDefaults`) set outside a request are shared configuration for every request: never put data (`initialData`, `placeholderData`) or a credential-carrying `queryFn` in them.
  - A subclass's overrides run on the user's one instance (so its `#private` fields work) with `super` calls reaching the request's client; mutable state in its fields is shared by every request.
  - Not covered: code outside a request (startup, jobs, a custom server that opens no request scope) shares the instance among itself; middleware, API routes and server actions under `createHandler` / Zero run in the request's handler scope (#5012), and the page render is a scope of its own, so what they write never reaches the page (`ctx.locals` is the channel); `dehydrate` imported from `@tanstack/query-core`, and `getQueryCache().getAll()`, outside a request read the shared instance; observers, queries and caches kept at module scope; a plain TanStack cache captured at module scope; objects obtained inside a request and kept past it, other than the client and its Pyreon caches (a `Query` / `Mutation`, an observer, a plain TanStack cache's per-request copy, `useQueryClient()` of a TanStack client), including at the top level of a module the app's own code first imports during a request (route modules, islands and actions the framework loads run outside it); two copies of `@pyreon/reactivity` in one process turn isolation off silently; a callback that lost its async context, or one registered by one request and invoked by another's code, uses the wrong client; mutable state in subclass instance fields is shared; defaults are shared configuration; a client constructed from `@tanstack/query-core` (isolated only in hooks; only a TanStack cache subclass's `config` and `notify` run per request). Opt-out for a client of public data only: `new QueryClient({ shareAcrossRequests: true })`.
  - Delivery (#5019): the scoping is server-only code, so it ships only in the DEFAULT entry. `src/client.ts` defines the classes once; `src/index.ts` (the default entry: `pyreon-server`, `workerd`, `worker`, `edge-light`, `deno`, and Node / Bun through `import`) calls `installRequestScoping()` from `request-client.ts` at load; `src/browser.ts` (the `browser` condition, its own `./browser` key so the build tool emits it into the same shared chunks) is the same exports without it. Server keys come BEFORE `browser` (Wrangler, Vercel Edge and test runners match `browser` too); `pyreon-server` is first and `@pyreon/vite-plugin` sets it for every non-client environment (node and webworker SSR) and for test runs. The install is a top-level call, so `package.json` lists the default entry under `sideEffects`: with `sideEffects: false` rolldown (Vite SSR) drops it for a `useQuery`-only import. Backstop for the browser build on a server, decided per PROCESS, never per call site (a per-call-site guard leaked through TanStack's own methods: a plain query-core cache's `build`, `refetchQueries`, `invalidateQueries`, `Query.setData`, and `dehydrate` outside a request): when a request-owner reader exists (`@pyreon/runtime-server` loaded, in either order, noticed through `_onRequestOwnerReader`) and the scoping is not installed, every TanStack method of the three classes gets a throwing wrapper (`_poison`, installed only in that state, so real browsers run unwrapped), and the hooks, `useQueryClient`, `dehydrate`, `defineQueryClient` getters and the constructor throw too, inside and outside requests. The state is checked per call, not latched: a default entry installed later deletes the wrappers before wrapping (a module runner evaluates the shared chunk before the default entry's body, with I/O between, which is also why there is no timed startup report). Not covered by the backstop, as by the default entry: plain query-core caches, `Query` / `Mutation` objects and observers the app holds and uses directly, and a client from `@tanstack/query-core`. `@pyreon/vite-plugin` keeps Vite's client conditions (`module`, `browser`, `development|production`) next to `bun`; with `['bun']` alone every Pyreon client bundle resolved a package's server build.
  - Code: `packages/fundamentals/query/src/request-client.ts`, `client.ts`, `index.ts`, `browser.ts`. Tests: `query/src/tests/browser-entry.test.tsx`, `browser-entry-backstop.ssr.test.ts` (the review's leak probes), `browser-entry-both.ssr.test.ts`, `browser-entry-built.test.ts` (the built pair by package name in child processes), `browser-entry-bundle.test.ts` (which entry esbuild and Vite pick per condition, and what each carries), `vite-plugin/src/tests/server-condition.test.ts`, `query/src/tests/ssr-request-scope.ssr.test.ts`, `ssr-request-client-isolation.ssr.test.ts`, `ssr-request-client-boundaries.ssr.test.ts`, `ssr-request-client-config.ssr.test.ts`, `request-client-gc.ssr.test.ts`, `request-client-escape.ssr.test.ts`, `request-client-worker.test.ts`, `request-client-shape.test.ts`, `ssr-request-scope-dom-globals.test.ts`, `create-zero/src/tests/no-module-scope-query-client.test.ts`.

---

### A JSON data block given the generic script-body rewrite

`<\!--` breaks the comment opener in script CODE (where `\!` is an identity escape), but `\!` is not a JSON escape, so a JSON-LD, speculation-rules or import-map block whose data contained `<!--` stopped parsing and was dropped silently. Pick the escape by what reads the body back: a `JSON.parse`d block takes `escapeJsonForScript` from `@pyreon/core` (`<` → `\u003C`, U+2028/U+2029), the one helper `@pyreon/head` and `@pyreon/zero`'s `jsonLd()` share. Fix: `packages/core/head/src/serialize.ts` (`isJsonScriptType`). Lock: `head/src/tests/script-json-and-title.test.ts` (parse5 + `JSON.parse` oracle).

---

### A user string passed as a `String.prototype.replace` replacement

`$&`, `` $` ``, `$'` and `$$` in the replacement are patterns, even when the search is a literal string, so a title like `Sale $' today` pulled the template's tail into `<title>`, and rendered HTML spliced into a template re-inserted the placeholder. Pass data through a function replacer: `s.replace(re, () => value)`. Funnels: `packages/core/head/src/title.ts` (`applyTitleTemplate`, shared by SSR and client), `server/src/html.ts:processTemplate`, `zero/src/not-found.ts`. Sweep: `grep -rnE '\.replace(All)?\([^,]+, *[a-zA-Z_`]'` over runtime code.

---

### Opt-in per-page hook wired by only some callers

`renderPage`'s `collectStyles` was passed only by SSG, so SSR shipped styler class names with no `<style>` (wrong first paint only).
  - Give such hooks a safe default at the choke point: `renderPage` defaults to `globalThis.__PYREON_STYLER_COLLECT__`, registered by `@pyreon/styler` on SSR init (string-mode twin of `__PYREON_STYLER_FLUSH__`; the two seams are independent).
  - A defect masked by another has no symptom until the mask is removed; this FOUC appeared only once hydration adopted server DOM.
  - Assert "every styler class in SSR HTML has a matching rule" on the raw HTTP response, not the hydrated DOM.
  - Code: `packages/core/server/src/render-page.ts`, `packages/ui-system/styler/src/sheet.ts`. Tests: `render-page.test.ts`, `styler/__tests__/ssr-flush-global.test.ts`, `e2e/ui-showcase-regression.spec.ts` ("SSR styler CSS emission").

---

### Replay plan compiled from row 0 applied to N rows without per-row shape check

`replayRowPlan` checked only the DOM positions it binds, so a row whose vnode diverged (conditional `onClick`, extra child, per-item `ref`) was adopted with row 0's bindings — dead handlers, no warning. `verifyRowShape` in `packages/core/runtime-dom/src/hydration-plan.ts` records a row-shape signature (tags, prop-key order, child kinds/counts, walk completeness) and bails divergent rows to the interpretive walk; row-root `ref` is wired too. Verify every instance against the plan's full shape, not just the bound positions. Test: `runtime-dom/src/tests/hydration-plan-specialization.test.tsx`.

---

### A speculative load that runs a loader on its own authority

A prefetch (`<RouterLink prefetch>` on hover, focus or viewport, `prefetchLoaderData` for a URL the router is not at, zero's `<Link>` / `prefetchRoute`, `ssg.speculationRules`) is for a page the visitor may never open and whose guards have not run. Guards cannot run speculatively (side effects, redirects), so the rule is: **a prefetch warms code, and runs a loader only when its record opted in (`prefetchLoader: true`, zero `export const prefetchLoader = true`)**, which states the loader is safe for a visitor who may never open the page or whom its guards refuse. Server loaders are never prefetched, and a prefetch never makes the server render or answer a route. **One helper decides, `router._loadersApproved(path)`: `path` is the exact URL the router is at (path AND query, because a guard may read the query; the current URL, not the first) and its initial gate is open.** Every caller that starts a loader outside a navigation asks it right before the loaders run (`prefetchChain`, `preloadRoute`, `runServerLoaders`, `revalidate()`), after the initial navigation has started: until then the gate is not armed for guards added with `router.beforeEach()`. A server creates the router at the URL it renders, query included: `createRouter({ routes, url: path })`, then `preloadRoute(router, path, request)`. Speculation Rules list only links to prerendered (static) pages. Any new speculative path (a preload on intent, a view-transition warm-up, a new prefetch mode) follows the same rule. Code: `router/src/loader.ts:prefetchChain`, `router/src/components.tsx:prefetchRoute`, `zero/src/link.tsx:doPrefetch`, `zero/src/ssg-enhance.ts:injectSpeculationRules`. Tests: `router/src/tests/loaders-need-approval.test.ts`, `prefetch-never-runs-loaders.browser.test.tsx`, `prefetch-loader-opt-in.test.ts`, `prefetch-loader-opt-in-ssr.test.ts`, zero `prefetch-loader-export.test.ts`, `ssg-enhance.test.ts`, `e2e/ssr-node.spec.ts` ("zero &lt;Link&gt; prefetch").

---

### `rel="modulepreload"` with a route path as href

The path returns `text/html`, so every hover logs a strict-MIME error and wastes a request. The chunk URL lives inside the route record's `loader()` closure and cannot be derived from the path.
  - Warm the chunk with `router.preloadComponents(path)`. No `rel="prefetch" as="document"` either: it is a credentialed GET that makes the server run the route's middleware, guards and loaders (see "A speculative load that runs a loader on its own authority").
  - Write `router?.preloadComponents(...)?.catch(...)` — a bare `.catch` on an optional chain throws when `router` is null.
  - Code: `packages/zero/zero/src/link.tsx:doPrefetch`. Tests: `link-prefetch.test.ts`, `e2e/ssr-node.spec.ts` ("zero &lt;Link&gt; prefetch") — only real Chromium shows the MIME error.

---

### [FIXED, 2026-11] Treating a missing range marker as "unknown extent, rebuild"

(#4448): an accessor whose server content carries no `<!--$-->` markers (the server rendered the same content without an accessor: `props.children` on one side, `<Provider>{props.children}</Provider>` on the other) removed ONE server node and mounted fresh, silently, in dev and production. A multi-node value also re-created the following sibling. The markers only say where output ENDS; the first value says the same, as a static child's vnode does. Walk the first value against the server nodes inside `mountReactive`'s first run (`adoptUnmarkedRange` in `hydrate.ts`), then place the boundary after what the walk claimed, never past the parent's own boundary (the walk's cursor skips comments, including the enclosing range's markers; a boundary placed beyond it made the range's cleanup delete the parent's marker, caught by the compiled parity fuzz, seed 297). Test: `runtime-dom/src/tests/hydrate-adopt-not-remount.test.tsx`.

---

### [FIXED, 2026-11] A polymorphic text slot whose server content is elements was rebuilt, not adopted

(#4385): `{parts(row)}` lowers to a text binding over one `' '` placeholder, but renders `['a ', <Code/>, ' b']` as elements. The verifier refused the element (sole slot) and `_textSlot` cleared the range (trailing/mid), so every such cell was re-created at hydration, identical and unreported (pyreon.dev's comparison table, every row). Park a placeholder where the content is and let the binding adopt it through the slot hydrator; sweep placeholders a raw `.data` binding cannot adopt, or the server's nodes stay beside the written text. Code: `runtime-dom/src/parked-text.ts`, `hydration-plan.ts` (`soleTexts`), `template.ts` (`_textSlot`, `buildTpl`). Tests: `compiled-text-slot-adopts-elements.test.tsx` + `.browser`.

---

### [FIXED, 2026-11] Cloning a `<template>`'s content and handing the clone to user code before insertion

(#4390): a clone of `template.content` belongs to the template's INERT document (`ownerDocument.defaultView === null`) until it is inserted, and compiled refs run on the clone. `@pyreon/virtual`'s TanStack core read the window from the scroll element's document at ref time, found `null` and never observed scroll. happy-dom gives template content the page document, so only a browser shows it. Import the clone SOURCE into the page document once at parse (`document.importNode`), never per clone. Same PR: a compiled ref never received `null` on unmount (the bind returned no disposer for it); refs now lower to `_ref`, which returns one.

---

### [FIXED, 2026-11] Treating a missing range marker as "unknown extent, rebuild"

(#4448): an accessor whose server content carries no `<!--$-->` markers (the server rendered the same content without an accessor: `props.children` on one side, `<Provider>{props.children}</Provider>` on the other) removed ONE server node and mounted fresh, silently, in dev and production. A multi-node value also re-created the following sibling. The markers only say where output ENDS; the first value says the same, as a static child's vnode does. Walk the first value against the server nodes inside `mountReactive`'s first run (`adoptUnmarkedRange` in `hydrate.ts`), then place the boundary after what the walk claimed, never past the parent's own boundary (the walk's cursor skips comments, including the enclosing range's markers; a boundary placed beyond it made the range's cleanup delete the parent's marker, caught by the compiled parity fuzz, seed 297). Test: `runtime-dom/src/tests/hydrate-adopt-not-remount.test.tsx`.

---

### [FIXED, 2026-11] A polymorphic text slot whose server content is elements was rebuilt, not adopted

(#4385): `{parts(row)}` lowers to a text binding over one `' '` placeholder, but renders `['a ', <Code/>, ' b']` as elements. The verifier refused the element (sole slot) and `_textSlot` cleared the range (trailing/mid), so every such cell was re-created at hydration, identical and unreported (pyreon.dev's comparison table, every row). Park a placeholder where the content is and let the binding adopt it through the slot hydrator; sweep placeholders a raw `.data` binding cannot adopt, or the server's nodes stay beside the written text. Code: `runtime-dom/src/parked-text.ts`, `hydration-plan.ts` (`soleTexts`), `template.ts` (`_textSlot`, `buildTpl`). Tests: `compiled-text-slot-adopts-elements.test.tsx` + `.browser`.

---

### [FIXED, 2026-11] A component that decorates its child assumed the child is a VNode

(#4382): a literal element child compiles to a `_tpl` item on the client and to raw HTML (`_ssr`) on the server, neither of which has props to merge. Kinetic's per-item hidden class/style was dropped on the server (initially-hidden items prerendered VISIBLE, a flash before hydration); runtime-dom's `<Transition><div/></Transition>` treated the `_tpl` item as a component, warned, and never animated; `_ssr` dropped `key` while the client kept the keyed element on `h()`, so a group saw different keys on each side.
  - Decorate every child shape: VNode (merge props), `_tpl` item (apply at mount; `wrapNativeItem` in kinetic, `NativeTransitionChild` in runtime-dom), server raw HTML (`withRootAttrs`). Declare the client decoration with `_declareRootDecoration` so hydration adopts the decorated server root instead of re-creating it.
  - A keyed root is never lowered to `_ssr` on the server (it stays a VNode, key included). On the client it is a `_tpl` item that carries the same `key` (`_tpl`'s fourth argument), so readers of child keys see the same keys on both sides: read a child's key as `child.key` on ANY object child, never only after an `isVNode` check (kinetic's group did, and tracked compiled keyed children by position). A child's own `style` may be a STRING: merge it as text (kinetic `mergeStyles`), never by object spread. A numeric custom property (`--i: 2`) takes no unit (`normalizeStyleValue`).
  - Tests: kinetic `ssr-compiled-children.test.tsx` (h()-path oracle, both renderers, hydration adopts), runtime-dom `transition-compiled-child.test.tsx`, compiler `native-equivalence` (keyed-root cases).

---

### [FIXED, 2026-11] A renderer coercing a child value on its own

(#4386): ten pieces of code turn a child value into text (`mountChild`, `_setChild`, `_setChildAt`, both `_bindText` tiers, the poly text core, `_fuse`, `renderNode`, `streamNode`, `_esc`, hydration), and each had its own rule. `['a', 'b']` rendered `a,b` through the compiled text sinks (`String(array)`, or the DOM's `textContent =` coercion) and `ab` through SSR and `h()`. `true` rendered "true" on the server and nothing in a compiled template, which bakes a literal `{true}` away. `false` at a `_setChildAt` slot rendered "false". A bigint or a `Date` threw a `TypeError` inside `renderElement`. A component's server HTML and client DOM differed in characters, and hydration rewrote the adopted text silently.
  - One rule in `@pyreon/core` (`child-text.ts`): `_isStructuralChild` (a VNode/NativeItem, a function, or an array holding one at any depth mounts) and `_childText` (everything else is text: booleans and nullish render nothing, arrays concatenate, other objects render `String()`). Every sink calls them; hot paths keep the primitive branch inline and call `_childText` only for an object.
  - Never hand an object, array or boolean to `textContent`/`createTextNode`/`.data` and let the DOM coerce it (`String(['a', 'b'])` is `a,b`, `String(true)` is `true`). A string or a NUMBER goes to the DOM as is: WebIDL `DOMString` conversion is ECMAScript `ToString`, and a JS-side `String(n)` grows V8's Number→String cache (see the `String(n)` entry). happy-dom's `textContent = 0` writes `''`; `vitest.setup.ts` fixes that for the unit tests.
  - Tests: `runtime-dom/src/tests/child-text-parity.test.tsx` (every value kind x every sink, real compiler, fresh mount = `renderToString` = `renderToStream` = hydrated, nothing reported) and its `.browser` twin.

---

### Recognising a VNode by its keys (`'type' in v && 'props' in v`)

A plain object is data, and data is text, whatever its keys are. What JSX, `h()` and the compiled templates create carries a mark, `$$pyreon`, whose value is a registered symbol: JSON cannot express it, `{ ...vnode }` keeps it, and it matches across two copies of `@pyreon/core`.
  - One test in `@pyreon/core/internal` (`vnode-mark.ts`): `_isVNode`, `_isNativeItem` (a compiled template), `_isVNodeLike` (either). Every renderer, compat layer and helper calls it. Code that builds a VNode by hand uses `h()`, or `_createVNode` when it has the children array already: one object literal shape, so one hidden class.
  - A VNode in state is one value: a merge (`reconcile`, `deepPatch`, Solid's `setStore`, ui-core's `merge`) replaces it and never writes keys into it, or the mark would stay on what is now data. New merge code asks `_isPlainRecord` from `@pyreon/reactivity/internal`.
  - Code that clones or wraps a VNode asks `_isVNode` first and returns anything else as it is.
  - A VNode does not survive `JSON.stringify` and makes `structuredClone` throw. A channel that must carry JSX tags it itself (the island props codec); any other sends `null` in its place, never drops the data around it, and warns with the path (`_withoutJsx`, `_jsxPath` from `@pyreon/core/internal`; loader data only warns). Never send that `null` over JSX the browser creates itself: a store field with JSX that still holds its setup value is not in the page. JSX compiled for the server (`_ssr`) is not a VNode: `_isJsx` knows it, and its `toJSON` gives `null`. In dev, rendering an unmarked object that has the VNode keys warns once.
  - Tests: `runtime-dom/src/tests/plain-object-is-text.test.ts`, the `parsed JSON` rows of `child-text-parity.test.tsx`, `plain-object-child.test.ts` in each compat package, `jsx-state-hydration.test.ts` in the store. Gate: `scripts/check-vnode-shape-tests.ts` fails on a new copy of the shape test and on a VNode made by hand.

---

### SSR↔hydration parity bugs are cursor/extent errors; fuzz them

`packages/core/runtime-dom/src/tests/hydration-parity-fuzz.test.tsx` (and `hydration-parity-fuzz-compiled.test.tsx`) hydrate each seeded tree and compare against a fresh client mount: zero mismatches, identical normalized DOM, identical DOM after identical flips, root identity reused, plus a ground-truth fresh mount with flipped values. `PYREON_FUZZ_SEEDS` raises the seed count; CI's count is not a proof.
  - Any SSR construct whose client extent is ambiguous (0, 1 or many nodes) needs a range marker (`<!--$-->…<!--/$-->`, `<!--k:-->`, `<!--pyreon-for-->`).
  - Markers must be uniform per construct; a value-conditional scheme reopens cursor gaps.
  - **A client `<!>` placeholder pairs with a server range, by construction** (#4385 D). Every non-sole, non-literal expression child of an element the client lowers to `_tpl` is a placeholder, whatever its value; the server brackets it in exactly one `<!--$-->…<!--/$-->` (a sole child is elided on both sides). An accessor gets its range from `renderNode`; a FIXED child (`{flag ? <b/> : null}`, `{row.name}`, `{children}`) used to get none, so the verifier swapped in a clone (identical, unreported, the whole element re-created). The SSR compile now tracks which elements the client templates (`ssrEnterElement` / `ssr_enter_element`: the client's own `tryTemplateEmit` gate, its `templatizeComponentChildren`, text fusion, and RAW inside anything the client slices into a bind) and emits `_slot(x)` (h() path) or `<!--$-->` + `_escSole(x)` + `<!--/$-->` (`_ssr` path). The state only ever errs toward "not templated", which keeps the old bytes: a range where the client walks an h() child would break that walk. Never make the verifier guess an unmarked extent instead. Tests: `runtime-dom/src/tests/ssr-placeholder-markers.test.tsx` (matrix + a pairing oracle that reads only client templates and server HTML) + `.browser`.
  - The HTML parser merges adjacent text children; hydration must `splitText` each child's prefix.
  - A text node mounted into a live parent through a reactive boundary must return a real remover; `noop` is valid only under `_elementDepth > 0`.
  - A reactive text binding is polymorphic (`bindPolymorphicText`); it may later yield a VNode.
  - Adding markers changes raw SSR strings; make string assertions marker-tolerant.
  - A static setter on an adopted element (`!_freshBind`) must hydrate, never `mountChild`: `_setChild` routes accessors AND VNode/VNode-array values to the marker-less slot hydrator. `<For>` plan replay admits rows 2..N at row 1's spots only, so a cell that held a string in row 1 can hold a VNode in row 2 (#4370). Test: `setchild-vnode-hydration.test.tsx`.

---

### [FIXED, 2026-11] A recovery that is not bounded by the range it runs in

(#4764). Four shapes of one class, all after a server/client divergence:
  - A `<For>` with no block at its cursor claimed "the rest of the parent" and deleted to the parent's end: inside a reactive range that took the range's own boundary marker and every later sibling (`<App> threw during hydration: … insertBefore … not a child`). With no cursor it inserted at the parent's end, past `anchor`. Delete up to `anchor`, insert before `domNode ?? anchor` (`insertMarker` takes the reference node).
  - The cursor skips plain comments and stops only at structural markers, so a walk inside `adoptReactiveRange` reached the range's `<!--/$-->` PAST `mountReactive`'s boundary comment. Walk with the structural `end` as the anchor, then move the boundary after what the walk mounted (`adoptUnmarkedRange` already did this).
  - A static child's tag/text recovery leaves the server node at the cursor for the next sibling. A sibling whose server output opens with a MARKER cannot claim it and took it as content: no row adopted, later siblings re-created; a later static element was re-created too (typed input lost). `skipRefused` (one identity slot, emptied on every walk entry and exit in `setHydrating`) skips the stale element/text run up to that marker, or up to the first element with the static sibling's tag, and drops it; it never passes a comment or `anchor`. It does not prove the target is this child's (an unmarked #4448 accessor can take the next accessor's range); the walk that follows repairs any difference.
  - A compiled literal slot in a marked range (`_setChildAt`) never swept what its value left unclaimed before the close marker: `sweepUnclaimed(parent, cursor, first, end)` is now the one bounded sweep (the async-range sweep uses it too), keeping its "nothing claimed, keep the markup" rule.
  - The SSR emit does not bracket static children in an h()-rendered parent, by choice (bytes per child): the recovery is the client's.
  - An adopted reactive range carries no start marker (`adoptReactiveRange`): content plus `mountReactive`'s boundary, exactly a fresh mount's shape, so user code that positions by child index (a ref inserting "in the middle") gets the same result on both paths. Its start is the node before the range, read once. The run's cleanup is the walk's own cleanups (they remove what they own); the claimed set lives only for the adoption-time stale filter, because keeping it for teardown pinned every adopted top-level node for the accessor's life (leak class H; `hydration-recovery-4764.test.tsx` GC test).
  - A static slot's scope-owned cleanup (`_setChild`, `_setChildAt`) runs inside `_detachAsUnit`: a ref that throws from the ref tail stops the scope after the slots adopted, and must dispose effects without removing server nodes, as the h() path keeps them.
  - Tests: `runtime-dom/src/tests/hydration-recovery-4764.test.tsx` + `.browser`.

---

### [FIXED, 2026-11] Compiled refs ran before their element's children

(#4764): the compiler emitted `_ref` at the attribute's position, and `_applyProps` / `_bindSpread` (the emit of that time) applied a spread's `ref` there too, before the slot lines and before the template's attribute effects. A ref that cleared its element removed the `<!>` / `' '` placeholders, and a client MOUNT threw (`_setChildAt`, `_textSlot`, `mountElement` insertBefore); a static `_setChild` overwrote what a ref added; a ref read an empty computed `class`; during hydration a ref saw server content before it was claimed (false mismatch reports). The h() path calls a ref after the element's children and props. Rule: every ref that reaches a template element (literal or spread-carried) runs from one post-order ref tail after every other bind line, in BOTH backends; never patch the slot helpers to tolerate a detached placeholder. Tests: `hydration-recovery-4764.test.tsx` (literal / spread / dynamic-spread ref x child-shape matrix, mount and hydrate), compiler `jsx.test.ts`, `native-equivalence.test.ts`.

---

### Unclaimed server DOM must be removed before `hydrateRoot` returns

The hydration barrier promises everything on screen is live. Otherwise a warm-server/cold-client divergence (rows vs "Loading…") shows both, and the server rows have no handlers.
  - `adoptReactiveRange` snapshots the server range before the walk and removes every unclaimed node in the first render. Stop the snapshot at `mountReactive`'s own anchor (it sits inside the range), or the boundary is swept and the accessor never renders again.
  - `hydrateElement` and `hydrateRoot` sweep from the residual cursor to the element/container end. The sweep is skipped when nothing precedes the cursor, so a component whose setup throws keeps its inert server markup instead of going blank (matching a degraded page, not destroying it).
  - That guard is for code that can throw: a client value that renders nothing statically (nullish, boolean, `''`, or an array of those: `rendersNothing`) sweeps and reports (`tag`, expected nothing), on `hydrateElement` and on a compiled marked slot (#4764). An `h()` element whose only child is `[]` is flattened to no children and keeps the old behaviour.
  - A static-text mismatch replaces the stale node and advances, so the next sibling adopts its own server node.
  - Parity fuzz cannot see this (its oracle is zero mismatches). Tests: `runtime-dom/src/tests/hydrate-mismatch-sweeps-server-range.test.tsx`, `hydrate-boundary-sweep.test.tsx` (hydrate-vs-cold-mount oracle). Compiled-emit test harnesses must provide every helper the emit imports (`_setChild`, `_setChildAt`, `_fuse`) and assert that they do.

---

### Elide range markers by construct, and restate the guard they provided

An accessor that is its element's sole child needs no `<!--$-->` markers — the tag boundary is the extent. Decide by static vnode shape (`children.length === 1 && typeof children[0] === 'function'`), never by the rendered value. All four surfaces must agree: both SSR paths (`renderElement`, `streamElementNode`), `hydrateElement` and both replays, and the `_escSole` emit in both compiler backends. A function as the ROOT is the same construct with the container for a tag: `renderToString` and `renderToStream` write no markers for it, and `hydrateRoot` does not let it take the first range it meets (#5483). The markers also served as a per-row "slot still holds a text node" proof in `replayRowPlan` and `replayAdoptPlan`; both now check `nodeType === 3 && nextSibling === null` directly. Before removing a redundant-looking artifact, list every consumer that reads it. The compiled emit needs a runtime `typeof v === 'function'` check (`_escSole`), because `{() => sig()}` arrives as a function and `{sig()}` as a value. Code: `packages/core/runtime-server/src/index.ts:soleAccessorChild`/`_escSole`, `runtime-dom/src/{hydrate.ts,hydration-plan.ts}`. Test: `sole-accessor-marker-elision.test.tsx`.

---

### Every consumer of an elided marker must agree, including the compiled client path

`h()` render, `h()` hydration, the compiled SSR emit and the compiled client template are four readers. `<div>{items.map(…)}</div>` stays `h()` on SSR but becomes `_tpl(…<!>…) + _mountSlot` on the client.
  - One adoption core serves the marked range, the compiled marker-less slot and the `h()` sole child: `adoptReactiveRange` in `packages/core/runtime-dom/src/hydrate.ts`, with a synthesized close for elided markers. `hydrateChild` cleanups dispose bindings but do not remove nodes; adopting through a bare `hydrateChild` strands server nodes on the first flip.
  - The runtime cannot decide soleness from the DOM: a sole slot's value can start with its own nested range, and `<main>{null}{acc}</main>` / `<span><>{acc}</></span>` are not sole to SSR. The compiler passes the verdict: `_mountSlot(…, true)` from the same `ssrSoleChild` predicate the SSR emit uses, in both backends. Pass compile-time decisions down instead of re-deriving them.
  - A mount hole (`data-pyreon-hole`) and a trailing `<!>` slot are disjoint; the hole check also requires `!slotAtEnd`. When deleting a gate, grep for comments and invariants that cite it.
  - Code: `compiler/src/jsx.ts:processChildren` (+ `native/src/lib.rs`), `runtime-dom/src/template.ts:_mountSlot`, `hydration-plan.ts:matchDomAgainstTemplate`. Test: `runtime-dom/src/tests/sole-slot-verdict.test.tsx`.

---

### Compiled `_tpl` root must adopt the server node, gated on a byte-equal skeleton

Cloning and `replaceChild`-ing the SSR subtree wipes typed input, focus, scroll and third-party listeners. `hydrateComponent` arms the one-shot adopt target with the component's cursor; `hydrateChild` skips the swap when `native.el === domNode`. The slot is claimed by whichever `_tpl` runs first (for an `h()`-rooted component, an inner template), so adoption requires the template's static skeleton (tags, static attributes, static text) to match the target — a wrong claimant then only adopts an identical node. A one-shot slot claimed by position must be verified structurally. Code: `packages/core/runtime-dom/src/hydrate.ts:hydrateComponent`, `hydration-plan.ts:matchDomAgainstTemplate`. Test: `hydrate-component-tpl-adoption.test.tsx`.

---

### Skipping verification for hole-free templates is not a hydration win

A fully static subtree already lowers to `_tpl(html, () => null)`, so the only remaining cost is the verify that makes adoption safe. Hole-free templates are also rare where hydration walks (0.0% of template instances on the app-page bench, 0.6% on a docs page), because data-free subtrees do not repeat. Instance-weight a code shape before optimizing it; a per-call-site census overstates it 30–50× (probe: `examples/benchmark/probe-holefree-census.ts`). The finer-grained idea (skipping unbound elements inside bound templates) is unmeasured and would weaken the skeleton gate.

---

### `@pyreon/zero` hydration retention depends on the client's first render matching

Zero's route is a reactive child of `RouterView`. `startClient` (`packages/zero/zero/src/client.ts`) calls `router.preloadComponents(path)` before `hydrateRoot` so the first render is the real page, not a `lazy()` fallback, and both accessor-hydration paths adopt the server range. If the first client render is a placeholder, the server range is still dropped. When measuring retention (`examples/benchmark/probe-ssr-retention.ts`), stamp nodes from a synchronous end-of-body `<script>`, never `DOMContentLoaded` (module scripts run before it and a DCL stamp reports ~100%); run a positive control such as `islands-showcase`.

---

### Text-run hydration cost is the marker walk; text fusion removes it

Per 1,000-row bench the `$`-marker handling was walk ~90ns + verify ~160ns + remove ~55ns per row, dominated by DOM property crossings (~25ns each). `TreeWalker`, `querySelectorAll` batching, flattened hop lists and `childNodes.length` verify all measured slower or no better; dropping the `.data` compares was rejected because it removes the text-vs-VNode guard (probe: `examples/benchmark/probe-marker-cost.ts`). The compiler now fuses mixed text runs (`<p>Hello {name}!</p>`, `<td>{a}{b}</td>`) into one sole-child accessor `() => _fuse("Hello ", name(), "!")` on the `_tpl`, `_ssr` and `h()` paths, so they emit no markers. `_fuse` returns the parts array when any part is a VNode/array/function.
  - The fusion boundary must be identical in both backends (`native-equivalence` covers all three paths), and the SSR fuzz oracle must apply the same fusion.
  - Docs-site pages barely change (prose is markdown via `innerHTML`); JSX text runs in app code are where it applies.
  - Code: `compiler/src/jsx.ts:fuseTextChildren`, `native/src/lib.rs:fuse_text_children`, `core/src/props.ts:_fuse`. Tests: `runtime-dom/src/tests/text-fusion.test.tsx`, `compiler/src/tests/text-fusion-emit.test.ts`.

---

### Literal expression children must bake like JSX text

`{"t"}`, `{54}`, `{null}` used to emit a placeholder + `_setChildAt`; the server renders them as plain text with no markers, so the verifier bailed on the whole element. Anything the compiler can render exactly as the server does must be baked. Rules: escape literal strings unconditionally (including `>`), merge adjacent texts into one entry, bake nothing for null/boolean/undefined, and bake a number only when its source equals its `String()` form (`1.50`, `1e3`, `-1` keep the runtime path). `<textarea value="0">` routes to the one-time `_setValue` instead of baking a dead attribute. Tests: `compiler/src/tests/template-literal-children-bake.test.ts`, `runtime-dom/src/tests/compiled-literal-children-adoption.test.tsx`.

---

### Hand-rolling `const isBrowser = typeof window !== 'undefined'`

Use `isServer` / `isClient` from `@pyreon/reactivity` (re-exported by `@pyreon/core`; `isServer = typeof document === 'undefined'`). `typeof window` misreports polyfilled or DOM-capable environments, and per-package copies drift. The flags are runtime constants, not an export-condition fold. Use them for small env guards; for DOM access in components prefer `onMount` (an `effect()` in the component body runs on the server too), and for heavy server-only code a `/server` subpath. `no-window-in-ssr` accepts an `isClient`/`isServer`/`isBrowser`/`isSSR` guard only when imported from `@pyreon/reactivity` or `@pyreon/core`. Reference: `packages/core/reactivity/src/environment.ts`.

---

### Running loaders but not resolving lazy route components before synchronous SSR

`renderToString` is synchronous, and `RouterView` renders an uncached `lazy()` route as nothing, so the page renders blank inside its layout. The handler calls `preloadRoute(router, path, req)`, which resolves lazy components into `_componentCache` and runs loaders (forwarding the request and loader redirects). `prefetchLoaderData` stays loaders-only because `RouterLink` hover prefetch uses it. An SSR e2e must assert the route's own page content in the raw HTTP response (`page.request.get`); layout content and hydrated DOM both mask an empty page. Code: `packages/core/server/src/handler.ts`, `packages/core/router/src/loader.ts:prefetchLoaderData`. Tests: `server.test.ts`, `loader.test.ts`, `e2e/ssr-node.spec.ts`.

---

### [FIXED, 2026-12] Streaming SSR with no head context (#5011).

`createHandler({ mode: 'stream' })` pushed the template's `<head>` before rendering and ran the render with no `HeadContext`, so every `useHead()` was a no-op: wrong `<title>`, no `robots` / `description` / OpenGraph for crawlers, while string mode had them. **Rule: write the head collected so far at the stream's first flush point (first real wait, first 4 KB, or end of shell), never later, so progressive streaming keeps its timing; deliver anything registered afterwards as a keyed DELTA by script, computed from what the server already delivered, never from the live DOM (a browser hides a CSP nonce on live elements, so a DOM comparison re-ran every nonce'd inline script).** The handler provides `createStreamHead`'s context at request scope; `renderToStream({ shellPrefix, interleave })` calls `shellPrefix` at the first flush point (a wait inside a Suspense boundary is not one) and `interleave` after the shell, each swap and at the end. `htmlAttrs` / `bodyAttrs` known at the shell go into the shell's own `<html>` / `<body>` tags (#5009's writer, with the ownership markers); the inline applier for later changes duplicates the client's class-token rule, so a parity test runs both over one table of cases. **Two more rules of the class: every real wait on the shell path is a flush point (a structural test scans the stream render functions for an `await` without `flushStream()`), and shared keys resolve by RENDER POSITION (`_renderPosition`: a late boundary takes its slot where it sits in the tree), never by arrival order, which made the streamed title depend on which boundary resolved first. And the streamed head must be the head of the document AFTER the swaps: a fallback's entries are retracted at its swap (they never override a key set outside the fallback), a timed-out, throwing or aborted boundary's content entries are retracted (`_renderPosition().live()`).** Locks: `server/src/tests/{stream-head,stream-head-document-attrs,stream-head-order,stream-head-retract}.test.ts`, `runtime-server/src/tests/stream-shell-waits.test.ts`, `head/src/tests/{stream-head-update,stream-attrs-parity}.test.ts`, `zero/src/tests/stream-head.test.ts`.

---

### [FIXED, 2026-12] A late Suspense boundary resolved on the shared, already-trimmed context stack.

`streamSuspenseBoundary` ran its async children with the request's stack as it was when they RESOLVED: every ancestor component had trimmed its `provide()` frames by then, and concurrent boundaries pushed and trimmed on the same array. A late child read every context at its default (router, head, theme, locale). **Rule: async work that renders later must capture the context stack when it is scheduled.** The boundary runs on `forkRequestCtx` (a copy of the stack at creation; holds, owner scope and registries forwarded to the request). Lock: `runtime-server/src/tests/stream-suspense-context.test.ts`.

---

### Streaming SSR emitting CSS-in-JS only at end of stream

`renderToStream` sends `<head>` before render, so styles collected later arrive after Suspense boundaries and cause FOUC. A CSS-in-JS engine that supports streaming needs a delta-flush API with a watermark, called once after the shell and inside each Suspense boundary before its `<template>`. Pyreon uses `globalThis.__PYREON_STYLER_FLUSH__` (no `runtime-server → styler` dependency; no-op without styler). A second flush with no new rules returns `''`; the watermark resets per request (`reset()`/`clearAll()`/`resetSSRBuffer()`). Do not re-emit all rules per boundary. **Styles that arrive in the app's container do not survive hydration**, which removes what no component claims, while the content of a late boundary waits for its code: what the shell used goes into the head slot, and the swap helper moves later styles there before their content shows. **A delta is taken once per request, so it may only go to the main output**: written into a buffer that is still held back (a `<For>` row), it keeps the styles of a part that is on the page already. The shell also writes them before each real wait, where its content can stand for seconds. An element that takes no `<style>` goes out as one string (`WHOLE_ELEMENTS`), so the main output never ends inside one, and the styles of what it holds stand in front of it. Code: `packages/ui-system/styler/src/sheet.ts:takePending`, `packages/core/runtime-server/src/stream-styles.ts`, `packages/core/runtime-server/src/index.ts` (`writeStyles`). Tests: `styler/src/__tests__/streaming-flush.test.ts`, `runtime-server/src/tests/styler-stream-flush.test.ts`, `ui/components/src/tests/streamed-page.browser.test.ts`.

---

### A tag that goes into a stream in pieces

A compiled `_ssr` template has one string per dynamic attribute, and `streamPart` wrote and awaited each of them. Three things are written at a place the shell does not choose: a late boundary and the styles of the shell wherever the render waits, and the redirect of a component behind the last chunk, which ends after any string once 4 KB are there. Each of them could land inside `<section class="…"`. **Nothing is awaited between `<` and `>`, and a tag goes out as one string**, and so does every element in which a `<style>`, a `<template>` and a `<script>` are not three HTML elements of the page (`WHOLE_ELEMENTS`: `<title>`, `<textarea>` and the others that hold text, `<svg>`, `<math>`, `<select>`, `<colgroup>`, `<template>`). It holds back only itself, not the template around it. Test a new write into the stream with `_setStreamFlushBytes(1)`: every chunk must end where a following tag is an element for parse5. Lock: `runtime-server/src/tests/stream-whole-tags.test.ts`, `stream-whole-elements.test.ts` (compares the list with a parser).

---

### A place in streamed HTML that is marked with an ordinary element

(#5281). A late `<Suspense>` stood in a `<div id="pyreon-s-N">` until its content came. The HTML parser has rules for each parent: it moves a `<div>` out of a `<table>`, ends an `<svg>` or a `<math>` with it, closes a `<p>` for it, reads it as text in a `<title>`, and in some browsers drops it in a `<select>`. So the content came to another place, or not at all, and only in stream mode. What the parser takes in every element that can hold elements is a comment and an empty `<template>`: mark the place with the comment range string mode writes anyway, and an empty `<template id>` in front to find it by. Late content for an `<svg>` or a `<math>` is parsed inside a root of that name (`foreignRoot`), except in the parts of them whose content is HTML (`<foreignObject>`, `<mtext>`, `<desc>`). An element whose content is text to the parser, and a `<template>`, hold no place: wait for the content (`CLOSED_ELEMENTS`). Fallback rows get a `<tbody>` from the parser, so the end of the range can be one level below its start. Test every kind of parent in a real browser against the string-mode page, comments and namespaces included (`_stream-places.ts`), and random ones: the fixed table did not have an `<svg>` in an `<mtext>`.

---

### Animation wrappers must not gate children out of SSR

`<Transition show={() => false}>` (and `Stagger`, `kinetic('x')` with falsy `show`) used to render nothing on the server, so scroll-reveal content was missing from prerendered HTML. Content is structural, animation is visual. On initially-hidden `show`, render children with hidden-state classes (`leaveTo`, else `enterFrom`) and animate the same element when `show` flips; initially-visible keeps the `<Show>`-gated mount. `applyEnter` clears residual `leave*` classes. Trade-off: for initially-hidden transitions, `unmount: true` does not remove the element after a later leave. Apply this to any new visibility wrapper. Code: `packages/ui-system/kinetic/src/Transition.tsx` (`wasInitiallyShown`; also `kinetic/{Transition,Collapse}Renderer.tsx`). Test: `Transition.ssr.test.tsx`.

---

### A skip-animation path that skips the end state too

The initially-hidden render bakes the hidden state (class/style) onto the element, and only the animated enter cleared it. `@pyreon/kinetic`'s reduced-motion branch fired the callbacks and completed the state machine without touching the element, so a scroll-reveal stayed at `opacity: 0` forever for users with `prefers-reduced-motion: reduce` (#4336). The collapses' reduced branch also waited for the inner content ref, which a reopen mounts on the same stage change, and stuck at `height: 0px` (the animation-end listener, the only other way out, is off under reduced motion). Any instant / no-animation / skip path must land on the same END state the animated path reaches (enter: `enterTo` + `enterToStyle`, hidden classes removed; leave: `leaveTo` + `leaveToStyle`) and must not depend on DOM the animation needs but it does not. Code: `packages/ui-system/kinetic/src/reduced-motion.ts:applyReducedMotionEnd`, the collapses' `reducedMotion()` branch. Tests: `__tests__/reduced-motion-end-state.test.tsx`, `__tests__/reduced-motion-reveal.browser.test.tsx` (CDP-emulated media).

---

### Resetting a process-wide CSS-in-JS sheet at a request boundary

`@pyreon/server`'s `collectStyles` example, the styler README/docs and `reset()`'s own JSDoc all recommended `sheet.getStyleTag(); sheet.reset()` per request. `reset()` also drops the definition-owned rules nothing re-inserts (module-level `keyframes`, static `createGlobalStyle`), so every response after the first shipped without them. Request isolation is already automatic: `runWithRequestContext` opens a per-request styler scope. Rule: at a request boundary, read (`getStyleTag(nonce)`, or omit `collectStyles` for the default collector); `reset()` is for tests and teardown. Reference: `packages/core/server/src/handler.ts` (`collectStyles` docs), `packages/ui-system/styler/src/sheet.ts:reset`; demonstrated by `styler/src/__tests__/ssr-reset-at-request-boundary.test.ts`.

---

### Non-reflecting property on the client vs attribute on the server (reset default)

Setting `input.value`/`textarea.value` as a property never creates the content attribute that `form.reset()` restores, so reset cleared a client-mounted field and restored a hydrated one. `applyValueProp` (compiler: `_setValue`) sets the property and establishes `defaultValue` on the first application only — re-establishing it on every keystroke of a controlled input turns reset into a no-op. The first-write marker is a `Symbol`-keyed own property, not a module-level Map. `select` and media `muted` are deliberately left diverging (React, Preact and Solid do the same). Code: `packages/core/runtime-dom/src/props.ts:applyValueProp`, both compiler backends' `attrSetter`/`attr_setter`. Tests: `input-default-value.browser.test.tsx`, `compiler-integration.test.tsx`, the parity fuzz's `input.value`/`textarea.value` entries.

---

### A value the browser changes when it is written.

`input.value = 150` before `max="200"` leaves 100 on a range, and `type`, `min` and `step` cut a value the same way. Writing `value` last is no fix: `max` can rise later, and a spread, a signal or a batch brings its own order. Remember the text the app wrote and what the browser made of it, and write it again after each such attribute (`runtime-dom/src/input-limits.ts`). Like the late options of a select it stays out of plain `mount`: the compiler emits `trackInputLimits()` only for an `<input>` that can need it (`isInputWithLimits` / `is_input_with_limits`, byte-identical). A spread alone does not count, because `{...form.register('email')}` is how most fields are written; a development hint (`hintInputLimits`) covers a `type: 'range'` in a spread. Forget the text when the user changes the control (`input`, `change`) or the app writes again, or a later change overrides the user. Read `defaultValue` from the app's text, not from the property. Tests: `input-value-limits.browser.test.tsx`.

---

### Applying `select.value` before its options exist (PZ-09)

`<select>` has no `value` content attribute, and the property setter needs matching `<option>`s present; an early assignment is dropped silently. Apply it after children, as a property, in every pipeline:
  - Compiler: never bake `select value`; defer its bind lines after the children lines (`processAttrs` → `deferredLines`, both backends).
  - Runtime: `mountElement`/`hydrateElement` skip `value` in the pre-children `applyProps` pass and apply it via `applySelectValueProp` afterwards.
  - SSR: drop the attribute and mark the matching `<option selected>` (String()-coerced first match; option text fallback). The select frame reaches options via `AsyncLocalStorage`.
  - `value == null`/boolean emits nothing. Known gaps: a spread `value` on the template path still applies before children (broken only with dynamic options); array values on `multiple` are unsupported on both sides.
  - **Options that arrive AFTER mount (#4820)**: applying once after the first children mount is not enough — a `<For>` over a list that loads later appends options to a select whose value was already dropped. A select whose value matches NO option yet observes its own children (`MutationObserver`, `childList`+`subtree`, only while unmatched), applies the value once the option exists and disconnects, also when the user picks an option first (`setValueWait`). **Never re-apply a value that already matched** (maintainer decision: do not fight the user — re-applying undid picks, declining `onChange`s and removed options, and blanked an unmatched select); `multiple` and nullish are skipped. **Keep it out of plain `mount`** (maintainer: an edge case must not cost every app ~150 B): `applyValueProp` (compiler `_setValue`, now also emitted for `<select value>`) calls a nullable `selectWaitHook`, installed by `trackSelectOptions()` from `select-wait.ts`; the compiler emits `import { trackSelectOptions as _$trackSelectOptions } …; _$trackSelectOptions();` (its own name, since an app may import the public one) in each client module containing `<select value>` or `<select {...spread}>` (a spread may carry `value`; `isSelectWithValue` / `is_select_with_value`, byte-identical), `setStaticProp` routes a select `value` from a spread through `applyValueProp` too, and `h()`-only apps call it themselves. `mount` +32 B gz.
  - happy-dom models select semantics correctly here. Tests: `runtime-dom/src/tests/select-value.test.tsx` (+ `.browser.test.tsx`), `compiler/src/tests/select-value-emit.test.ts`, native-equivalence "select value binding (PZ-09)", `runtime-server/src/tests/select-value-ssr.test.ts`.

---

### [FIXED, 2026-11] A string-template hole that BUILDS JSX renders it when the hole is evaluated, not where h() would.

`ssrTemplate` kept an expression child it could not lower (`{xs.map(x => <Row/>)}`, `{c ? <Comp/> : null}`) as generated text inside `_esc(...)`/`_escSole(...)`. An `_ssr(...)` argument evaluates at the call site, so a module-level `const frag = <ul>{xs.map(x => <Row/>)}</ul>` rendered `Row` before any provider ran (context defaults; the client then hydrates against different markup), and the walker never saw that JSX, so a `.map` item holding a component (`<li><Link/></li>`) went through `jsx()`/`h()` per element. Rule: an expression hole that contains JSX is either PRESERVED (`_esc(`/`_escSole(` around the untouched range, re-walked so its own roots template — only when `sliceExpr` returns the source verbatim) or, when it must stay generated, makes the whole call `_ssrDeferred`. Code: `compiler/src/jsx.ts:ssrSerializeExprChild` (+ `native/src/lib.rs`). Tests: `runtime-dom/src/tests/ssr-template-differential.test.tsx` (MODULE-CONST expression-hole cases), `compiler/src/tests/ssr-lowering-bails.test.ts`, parity in `native-equivalence.test.ts`.

---

### Lean SSR attr helper chosen by attribute name drops branches the name cannot decide

`ssrTemplate` routes dynamic attrs to `_ssrAttr` (= `renderProp`) or lean `_ssrAttrGen`/`_ssrAttrUrl` by name. The lean helpers must resolve function values first (a bare identifier holding an accessor otherwise serializes its source, e.g. `d="() =&gt; …"`), and before the URL guard. `<textarea value>` bails to the `h()` path, since `_ssrAttrGen` never sees the tag. A fast path selected on one dimension must still cover every oracle branch that dimension cannot exclude; prefer bailing to the proven path. A differential test is only as strong as its input matrix — cover one input per oracle branch. Code: `packages/core/runtime-server/src/index.ts:_ssrAttrGen`/`_ssrAttrUrl`, `compiler/src/jsx.ts:ssrSerializeAttr` (+ `native/src/lib.rs`). Tests: `runtime-dom/src/tests/ssr-template-differential.test.tsx`, `runtime-server/src/tests/ssr-template.test.ts`.

---

### Conditional element children in the compile-to-string SSR path

`{cond && <el>}` / `{cond ? <el> : …}` lower the DOM-element operand to a nested `_ssr(...)` (`ssrLowerNestedElements`, same builder as a top-level element), leaving the `&&`/`?:` structure and the marker decision untouched. Output is byte-identical to the `h()` path for every value, since `_esc`/`_escSole` treat RawHtml like a VNode and return falsy left operands verbatim. Only elements without component children lower. It applies in recursed mode only: conditionals inside `.map`/`<For>` rows keep the VNode path, because `_ssrItem` may return a raw string that `_escSole` would double-escape. The SSR fuzz oracle must wrap a child in an accessor exactly when `shouldWrap` does. Code: `packages/core/compiler/src/jsx.ts:ssrLowerNestedElements` (+ `native/src/lib.rs`). Tests: `runtime-dom/src/tests/ssr-template-differential.test.tsx`, `ssr-template-fuzz.test.tsx`.

---

### An app's registered policy goes before a browser default.

The `innerHTML` prop asks `setSanitizer`'s function first, then `el.setHTML`, then the built-in allowlist (`applyStaticProp` in `runtime-dom/src/props.ts`), so an app's rules hold in every browser. Feature-detect only between defaults. Lock: `runtime-dom/src/tests/custom-sanitizer.browser.test.ts`.

---

### Sanitized `innerHTML` prop must not be emitted raw by SSR

`innerHTML` is the sanitized prop (client `applyStaticProp` runs a `DOMParser` allowlist), while `dangerouslySetInnerHTML` is raw by design. The sanitizer cannot run in Node, and a string sanitizer is mXSS-prone on the SVG surface, so the SSR/SSG/stream renderers throw a `[Pyreon]` error naming the remedy (client-only island/SPA route, or `dangerouslySetInnerHTML` with a server-safe sanitizer). Escaping as text is wrong. A client-side security guard needs an SSR twin, because the browser parses the initial HTML before any JS runs; if the guard cannot run on the server, fail loudly. Code: `packages/core/runtime-server/src/index.ts:throwSsrInnerHtmlUnsupported`. Tests: `runtime-server/src/tests/ssr-innerhtml-xss.test.ts`, `runtime-dom/src/tests/ssr-innerhtml-xss-parity.test.ts`.

---

### A serializer that judges a value in a different form than its consumer reads it

A guard is only as good as the representation it inspects. Decide on what the CONSUMER will see after its own decoding/normalisation, at the one funnel every emit goes through. Rules:
  - **A second emit path skips the first path's guard.** `@pyreon/rich-text`'s pre-mount/server `html()` is `jsonToHtml`, not TipTap, so the Link extension's URI allow-list never ran and a stored `javascript:` href came out live. Every URL attribute a serializer writes goes through one predicate (`@pyreon/core`'s `isUnsafeUrl`); an HTML importer judges the `getAttribute` value, which is already entity-decoded. Reference: `packages/fundamentals/rich-text/src/html.ts` (`safeUrl`); `tests/url-safety.test.ts`.
  - **A value inside an HTML attribute is entity-decoded before CSS/URL parsing.** Stripping `;` `(` `)` from the raw string misses `&#59;`. Decode to a fixed point, strip, then remove every remaining `&` (no character reference forms without one, including named ones a decoder does not know). Reference: `packages/fundamentals/document/src/sanitize.ts:sanitizeCss`; `tests/css-entity-decode.test.ts` (oracle: a real parse of the emitted markup).
  - **`encodeURIComponent` does not make a path segment inert.** A value that is exactly `.` / `..` is a dot segment that WHATWG `fetch` and OkHttp resolve, and so is `%2E` — the request (with its credentials) reaches another endpoint. Encode the dots twice (`%252E`). The web (`@pyreon/http` `encodePathParam`), the native compile-time literal path (imports the web function), both native runtimes (`PyreonURL.encodePathParam`) and lathe's generated runtime must apply the same rule. Reference: `packages/fundamentals/http/src/url.ts`; parity in `native/compiler/src/tests/native-url-encoder-parity.test.ts` (executed).

---

### A WebSocket endpoint that authenticates by cookie without checking `Origin`

WebSockets are not subject to CORS, and the browser attaches the endpoint's cookies to an upgrade that ANY site's page opens (cross-site WebSocket hijacking). Refuse a browser upgrade whose `Origin` is neither same-origin with `Host` nor explicitly allowed, before the auth hook runs; an upgrade with no `Origin` is not a browser page. Reference: `packages/fundamentals/sync/src/server.ts` (`allowedOrigins`, close 4403); `tests/server-origin.test.ts`.

---

### A compiled binder that corrects adopted server DOM without reporting it

(#4419): `_tpl` adoption hands the server's nodes to the compiled bind, and `_setChild`, `_setChildAt`, `_bindText`, `_bindProp`, `bindPolymorphicText` and `_textSlot` all overwrote divergent server text silently. A verifier bail swapped the server element for a clone, also silently. The h() walk reports both, so a JSX app (where nearly everything compiles to `_tpl`) heard about none of its SSR/client divergences. **Rule: every compiled write into adopted server DOM goes through the dev-only report in `hydration-debug.ts`.** Binders call `reportFirstText` inside their existing first-run (`written === null`) branch, and static writes call `reportTextWrite` in a separate `process.env.NODE_ENV !== 'production'` block that repeats the write. The adoption window is `_bindWithAdoption(true, …)` in `buildTpl`, closed for clone binds and for slot/hole hydration (the h() walk reports those itself). Swaps report the first real DOM difference (`reportSwappedTemplate`), never the bail itself. A mismatch is reported exactly when hydration changes server text, so production keeps byte-identical binders. The h() walk had the same gap for an accessor that renders text over an EMPTY server element or range; it now reports that too (in production as well, like every h()-path report), and so does the compiled sole `_mountSlot` over an empty element. A STRUCTURAL value there (an element, an array, a component's output) stayed silent until #4582: the check looked at the value's type, so every non-text shape fell through. `mountOverEmpty` (`hydrate.ts`) now reads the DOM the mount inserted and reports its first element or non-empty text, so a value that renders nothing is never reported and no shape needs its own arm. Locks: `runtime-dom/src/tests/hydrate-compiled-mismatch-report.browser.test.tsx` (real Chromium, recorded real compiler output) and its happy-dom twin, which regenerates that record; the compiled parity fuzz's O1 oracle (no report on agreement).

---

### [FIXED, 2026-11] A memo keyed on a SUBSET of the inputs a user callback reads hands one input's result to another

(#4434). The styler's class caches were keyed `$rocketstyle` → `$rocketstate` (rocketstyle) and theme → `$element` bundle (elements), but a style callback may read any prop: the documented `cursor: pointer` gate reads `onClick` / `href`. Every instance with the same key got the class of the first instance resolved in the process, so an SSG build (one process, many pages) and a hydrating island resolved the same button to different classes, and hydration rewrote the class on an adopted node, which no removal check sees. **Rule: a cache in front of a user callback keys on what the callback actually READ, not on what the cache author expected it to read.** The miss resolves through a Proxy that records the props read (`get`, `in`, `getOwnPropertyDescriptor`); the entry stores their values (primitives by value, objects through a `WeakRef` so the cache holds no prop objects, functions by presence, absent as absent) and a hit compares them; a callback that enumerates its props is not cached. **Corollary: once a cache keys on reads, a shared helper on the read path that enumerates its input switches the cache off for everyone, silently.** `makeItResponsive`'s `({ theme = {}, ...props })` did exactly that for every ui-components base; correctness tests stayed green, only a resolve count showed it. Lock the hit rate with a counter test over real shipped components, not only the correctness. **The same holds for a name that is a hash of its content**: the class was hashed from the CSS text without the layer, so two components with equal CSS in different layers shared one rule, and the first render picked its layer (#5413). Hash everything that changes the emitted rule (`ruleKey` in `styler/src/sheet.ts`, lock `styler/src/__tests__/layer-in-key.test.ts`). Reference: `packages/ui-system/styler/src/styled.tsx` (`ClassEntry`); locks `styler/src/__tests__/class-cache-prop-reads.test.tsx`, `ui/components/src/tests/warm-mount-class-cache.test.ts`, `ui/components/src/el-prop-read-class-cache.browser.test.tsx` and the `trackIslandClasses` check in the site e2e specs (`e2e/site-islands.ts`), all bisect-verified.

---

### [FIXED, 2026-12] A component catch that only the browser runs (#5185).

`<ErrorBoundary>` recovers through its reactive accessor (the child's throw sets its error signal, the accessor re-runs). A server render does not run an accessor again, so `renderToString` rejected (the page answered 500) and the stream wrote `<!--pyreon-error-->` where the fallback belonged. Any component whose behaviour depends on an effect re-running needs an explicit server protocol (`ErrorBoundaryRender`), and the hydration side must agree with what the server then writes (`adoptServerFallback`).

---

### [FIXED, 2026-12] Async-scoped render state kept as a counter on the stream.

`StreamCtx.suspenseDepth` (rethrow inside a late Suspense resolution) was incremented by a resolution running CONCURRENTLY with the shell, so a shell component that threw while any boundary resolved rethrew and errored the whole stream instead of writing its `<!--pyreon-error-->` marker. State that belongs to one async branch of the render lives in an `AsyncLocalStorage` (`_catchAls`), never on the shared stream object.

---
