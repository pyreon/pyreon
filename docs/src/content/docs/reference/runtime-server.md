---
title: "@pyreon/runtime-server — API Reference"
description: "SSR/SSG VNode→HTML renderer — renderToString, renderToStream (out-of-order Suspense), per-request ALS context/store isolation"
---

> **Generated** from `runtime-server`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [runtime-server](/docs/runtime-server).

Pyreon's server-side renderer: walks a VNode tree and produces HTML. Signals are read once, while the page renders; the HTML does not follow a later change, and the page becomes live after hydration. Async component functions are awaited, and so is a `lazy()` component whose chunk has not loaded yet. `renderToStream` flushes progressively and resolves Suspense boundaries out-of-order (fallback first, then a `<template>` + inline swap script). Concurrency-safe: every `renderToString` / `renderToStream` / `runWithRequestContext` call runs in its own `AsyncLocalStorage` store so concurrent requests never share context frames; the key-addressed registries in `@pyreon/store`, `@pyreon/storage` and `@pyreon/state-tree` are isolated the same way AUTOMATICALLY — this renderer publishes one per-request registry resolver (`__PYREON_REQUEST_REGISTRY__`) on `globalThis`, and each package asks it on every access, so load order does not matter and a consumer cannot forget to wire it; `configureStoreIsolation()` is kept for existing callers and changes nothing. Most apps consume this transitively through `@pyreon/server` (`createHandler` / `prerender`) rather than calling it directly.

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

server-side HTML rendering (SSR/streaming) — a web-platform concern with no native analogue

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- renderToString(vnode) → Promise&lt;string&gt; — one-shot HTML, awaits async components
- renderToStream(vnode, &#123; signal?, suspenseTimeoutMs?, nonce?, shellPrefix?, interleave?, beforePart?, onFlowControl? &#125;) → ReadableStream&lt;Uint8Array&gt; — UTF-8 bytes for a `Response` on every runtime, progressive, out-of-order Suspense (default 30s per-boundary timeout, configurable; signal threads AbortSignal end-to-end; nonce goes on every inline script/style it emits; shellPrefix writes what the render collected up to its first flush point ahead of it; interleave writes extra top-level markup after the shell, each swap and at the end; beforePart writes in front of each part that the stream waited for; onFlowControl hears of each `redirect()` / `notFound()` a component threw that the stream contained)
- Per-request ALS context isolation — concurrent requests never share provide() frames
- runWithRequestContext(fn) — isolated context+store for Pyreon APIs called outside renderToString
- configureStoreIsolation(setStoreRegistryProvider) — kept for existing callers; per-request @pyreon/store isolation is automatic
- Compiler-emitted reactive props resolved via makeReactiveProps (parity with CSR mount.ts)
- For-list key markers URL-encoded so user keys can never break out of the HTML comment
- decodeKeyFromMarker — symmetric inverse of the For-key marker encoder (devtools/future hydration)

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`renderToString`](#rendertostring-function) | function | Render a VNode tree to a single HTML string. |
| [`renderToStream`](#rendertostream-function) | function | Render to a Web-standard `ReadableStream<Uint8Array>` (UTF-8 since 0.60, strings before) that a `Response` takes as its… |
| [`runWithRequestContext`](#runwithrequestcontext-function) | function | Run an async function inside a fresh, isolated ALS context stack (and its own store registry). |
| [`configureStoreIsolation`](#configurestoreisolation-function) | function | Kept for code that calls it; you do not need it. |
| [`decodeKeyFromMarker`](#decodekeyfrommarker-function) | function | Inverse of the internal For-list key encoder. |

## API

### `renderToString` `function`

```ts
renderToString(root: VNode | null): Promise<string>
```

Render a VNode tree to a single HTML string. Each call runs in a fresh isolated ALS context stack (and its own store registry) so concurrent requests never bleed `provide()` frames into each other. Called while a request renders or loads (an e-mail in a loader, a preview in a component), it joins that request: it sees the context provided so far, the stores and the `Request`, on a context stack of its own. It is not the page, so a `@pyreon/query` query only it reads is not sent to the browser. Signals are read once, while the page renders: a `<div>{count()}</div>` gives the value of that moment and becomes live after hydration. Async component functions (`async function C()`) are awaited before the walk continues. Returns the empty string for a `null` root.

**Example**

```tsx
import { renderToString } from "@pyreon/runtime-server"

const html = await renderToString(<App />)
```

**Common mistakes**

- Expecting signal writes after `renderToString` to change the output — SSR is one-shot; the string is already produced. Reactivity is a post-hydration (client) concern
- Calling Pyreon context APIs (`useHead`, loaders) OUTSIDE `renderToString` and expecting per-request isolation — use `runWithRequestContext` for that; bare calls share the fallback stack across concurrent requests
- Reaching for `renderToString` directly when you have an HTTP handler — the `createHandler` in `@pyreon/server` wraps it with template precompilation, middleware, and loader-data injection; prefer that for request handling

**See also:** `renderToStream` · `runWithRequestContext`

---

### `renderToStream` `function`

```ts
renderToStream(root: VNode | null, options?: { signal?: AbortSignal; suspenseTimeoutMs?: number; nonce?: string; shellPrefix?: () => string; interleave?: (last: boolean) => string; beforePart?: () => string; onFlowControl?: (thrown: unknown) => void }): ReadableStream<Uint8Array>
```

Render to a Web-standard `ReadableStream<Uint8Array>` (UTF-8 since 0.60, strings before) that a `Response` takes as its body in Node, Bun, Deno and edge runtimes, with true progressive flushing — synchronous subtrees are sent in batches of about 4 KB and always before a part that waits, async component boundaries are awaited in order. Suspense boundaries stream OUT OF ORDER: the fallback is emitted inline at once, and the resolved children arrive later as a `<template>` + a tiny inline swap `<script>` that puts them in place of the fallback — without blocking the rest of the page. That is also so for a boundary that a compiled layout gets through its children, another prop or a call (since 0.62). Each call gets its own isolated ALS context stack. A Suspense boundary that does not resolve within the per-boundary timeout (default 30_000 ms, configurable via `options.suspenseTimeoutMs`; pass `Infinity` to disable) leaves its fallback in place and a dev-mode warning fires; a boundary that throws also leaves the fallback (no swap script emitted). Pass `options.signal` (e.g. `Request.signal`) to abort pending Suspense work when the consumer disconnects. Pass `options.nonce` (the per-request CSP nonce) and every inline `<script>`/`<style>` the stream emits carries it, so a strict `script-src 'nonce-…'` policy admits the Suspense swaps; `@pyreon/server` forwards `ctx.locals.cspNonce` automatically. Pass `options.shellPrefix` and it is called once, at the stream's FIRST flush point (the shell's first real wait outside a pending Suspense boundary: an awaited async component, a `lazy()` whose chunk is still loading, a Promise child or an async template hole; its first 4 KB batch; or the end of the shell, whichever comes first), and its return goes out ahead of everything rendered so far in the first chunk; nothing is delayed beyond the synchronous render up to that point, and what that render collected (the document `<head>`) can be written in front of it. Pass `options.interleave` and its non-empty return is written at the top level of the output after the shell, after each resolved boundary's swap and before the stream ends. Pass `options.beforePart` (since 0.62) and its non-empty return is written, as it is, in front of each part that the stream waited for: an awaited component or a promise of the shell, and a resolved boundary's swap; it can stand anywhere in the shell, so what it writes has to take itself out of the document before the app starts. `onFlowControl(thrown)` is called with each `redirect()` / `notFound()` a component threw that the stream contained (the component left out, or a late boundary keeping its fallback): the stream cannot answer it with a status once the response started, so the host decides (`@pyreon/server` answers a `redirect()` with a 3xx before the headers, a client-side redirect after). A throwing hook is logged and skipped. Both options were added in 0.56. `@pyreon/server`'s stream mode uses both for `useHead()`. A late Suspense boundary resolves with the context stack of the moment it was created, so it reads its ancestors' providers (router, head, theme, locale) as it does in string mode.

**Example**

```tsx
import { renderToStream } from "@pyreon/runtime-server"

return new Response(renderToStream(<App />, {
  signal: req.signal,
  suspenseTimeoutMs: 5_000, // ops-controlled per-boundary cap
}), {
  headers: { "content-type": "text/html" },
})
```

**Common mistakes**

- Assuming Suspense children arrive in source order — they are swapped in as each boundary resolves; the fallback ships first, resolved content can arrive in any order
- Expecting `@pyreon/head` tags registered inside a Suspense child that resolves after the shell to be in the document `<head>` bytes — the head leaves with the shell. `@pyreon/server` delivers them with an inline script after the boundary (crawlers that do not run scripts see only the shell's head); put a page's title and SEO meta outside Suspense
- Giving a boundary a fallback that is not allowed where it stands, like a `<div>` between the rows of a `<tbody>`: the browser moves it out of the table while it reads the page, and it stays there when the content arrives. The fallback goes out without an element around it, so in a `<tbody>` it is a `<tr>`, in a `<select>` an `<option>`, in an `<svg>` a shape
- Treating a timed-out boundary as an error of the request — by design the fallback simply stays, with a dev-mode `console.warn`. The page is not whole, though: ISR does not store it, and `prerender()` reports its path as an error. Tune `options.suspenseTimeoutMs` to match your SLA (5_000–10_000 typical for user-facing apps; `Infinity` to disable entirely for export jobs / reports)
- Reading the chunks as strings — they are bytes. Pipe the stream through `new TextDecoderStream()`, or use `await new Response(stream).text()` in a test
- Buffering the whole stream before responding — that throws away the progressive-flush benefit; pass the stream straight into the `Response`
- Forgetting `signal: req.signal` — without it, in-flight Suspense work keeps running (and tries to write to a closed stream) after the consumer disconnects

**See also:** `renderToString`

---

### `runWithRequestContext` `function`

```ts
runWithRequestContext<T>(fn: () => Promise<T>, options?: { request?: Request }): Promise<T>
```

Run an async function inside a fresh, isolated ALS context stack (and its own store registry). Use this when you need to call Pyreon context-aware APIs — `useHead`, `preloadRoute`, router resolution — OUTSIDE a `renderToString` / `renderToStream` call but still want per-request isolation. Without it those calls land on a process-global fallback stack shared by every concurrent request. `options.request` is the incoming `Request` the context serves, for a custom server that renders without `createHandler` / zero: `currentRequest()` (`@pyreon/server`) and `useCookie` inside then read THIS request. Omitted, the context serves the request of the frame it opens in (a `createHandler` / zero request), or none.

**Example**

```tsx
import { createRouter, preloadRoute } from "@pyreon/router"
import { renderToString, runWithRequestContext } from "@pyreon/runtime-server"

const html = await runWithRequestContext(async () => {
  const path = url.pathname + url.search
  const router = createRouter({ routes, url: path })
  await preloadRoute(router, path, request)
  return renderToString(<App router={router} />)
}, { request })
```

**Common mistakes**

- Calling `preloadRoute` / `useHead` before `renderToString` WITHOUT wrapping the whole sequence in one `runWithRequestContext` — the prefetch lands in a different (or the shared fallback) context than the render, so the render sees no loader data
- A custom server rendering without `{ request }` and expecting `useCookie` to read the visitor's cookies — there is no current request, so it renders the default
- Wrapping a synchronous function — the signature is `() => Promise<T>`; return the promise (or make the fn `async`) so the ALS scope spans the awaited work

**See also:** `renderToString` · `configureStoreIsolation`

---

### `configureStoreIsolation` `function`

```ts
configureStoreIsolation(setStoreRegistryProvider: (fn: () => Map<string, unknown> | undefined) => void): void
```

Kept for code that calls it; you do not need it. `@pyreon/store` asks this renderer's per-request registry resolver on every access, so every `renderToString` / `renderToStream` / `runWithRequestContext` call already gets its own store registry, disposed when the request ends (`@pyreon/storage` and `@pyreon/state-tree` likewise). Calling it installs a provider that returns that same per-request registry, so it changes nothing. To scope stores to a context of your own, call `setStoreRegistryProvider` from `@pyreon/store` directly: the map your provider returns wins, and `undefined` falls back to this renderer's request registry, then the process default.

**Example**

```tsx
import { configureStoreIsolation } from "@pyreon/runtime-server"
import { setStoreRegistryProvider } from "@pyreon/store"

// Not needed: isolation is automatic. Existing calls keep working.
configureStoreIsolation(setStoreRegistryProvider)
```

**Common mistakes**

- Believing you must call it — isolation per request is automatic; existing calls are harmless
- Calling it to supply your own registry — it installs the renderer's own per-request registry; use `setStoreRegistryProvider(() => als.getStore())` from `@pyreon/store` for a registry of your own

**See also:** `runWithRequestContext` · `renderToString`

---

### `decodeKeyFromMarker` `function`

```ts
decodeKeyFromMarker(encoded: string): string
```

Inverse of the internal For-list key encoder. `<For>` SSR, and that of a keyed `.map()` in an accessor, carries each item's key in a comment — on the closing marker (`<!--/pyreon-for:k0 k1 …-->`, space-separated) for a leading run of rows that each render one element (an element row, or a component that renders one), and as a per-item `<!--k:KEY-->` marker from the first row of any other shape on; the encoder writes a plain key (letters, digits, `_`, `.`, `:`, with single dashes between them, so also a UUID) as it is; every other key is URL-encoded, each `-` as `%2D`. So a user-supplied key can never form `-->` and break out of the HTML comment (an injection vector), and never contains the space that separates the list. `decodeKeyFromMarker` reverses that. The keys are read at hydration: hydration finds the client's item of each server row by its key and reuses its DOM, comparing the raw form and decoding only escaped keys, so it does not call this function — it is exported for devtools and other consumers that need the original key back.

**Example**

```tsx
import { decodeKeyFromMarker } from "@pyreon/runtime-server"

decodeKeyFromMarker("a%2D%2Db") // "a--b"
```

**Common mistakes**

- Assuming the runtime consumes this — it does not yet; it exists for forward-compat / devtools symmetry with the marker encoder

---

## Package-level notes

> **One render on the server:** Signals are read once, while the page renders: a `{count()}` expression gives the value of that moment and becomes live after hydration. An `effect()` in a component body runs on the server too, `onMount` does not. Put work for the browser into `onMount`.

> **Usually consumed via @pyreon/server:** `createHandler` (SSR HTTP) and `prerender` (SSG) in `@pyreon/server` wrap this renderer with template precompilation, middleware, and loader-data injection. Call `renderToString` / `renderToStream` directly only for custom integrations; for request handling prefer `@pyreon/server`.

> **Server dev-gate convention:** As a server package, `@pyreon/runtime-server` gates its dev-mode perf counters + warnings on the BARE INLINE `process.env.NODE_ENV !== "production"` at every call site — NOT the browser `import.meta.env.DEV` form, NOT a `typeof process` prefix, and NOT a local `__DEV__` const alias. `process` is always real in Node/Bun where this runs; the bare inline shape additionally lets edge/workerd SSR bundlers (which minify this file with a NODE_ENV define) fold every dev branch out of the deployed bundle — the alias/prefix forms made the gate non-constant and shipped the counters + warnings.
