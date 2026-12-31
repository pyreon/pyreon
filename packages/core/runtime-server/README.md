# @pyreon/runtime-server

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction).

VNode → HTML renderer with progressive streaming and per-request `AsyncLocalStorage` isolation.

Walks a VNode tree and produces an HTML string or a Web-standard `ReadableStream` of chunks. Signals are read once, while the page renders, and the page becomes live after hydration. `renderToStream` flushes progressively and resolves Suspense boundaries out-of-order (fallback first, then a `<template>` + inline swap script). Every `renderToString` / `renderToStream` / `runWithRequestContext` call runs in its own ALS store so concurrent requests never share `provide()` frames; the `@pyreon/store`, `@pyreon/storage` and `@pyreon/state-tree` registries are isolated per request automatically (`configureStoreIsolation()` is kept for existing callers and changes nothing). Most apps consume this transitively through `@pyreon/server.createHandler` or `@pyreon/zero` rather than calling directly.

## Install

```bash
bun add @pyreon/runtime-server @pyreon/core @pyreon/reactivity
```

## Quick start

```ts
import { createRouter, preloadRoute } from '@pyreon/router'
import { renderToString, renderToStream, runWithRequestContext } from '@pyreon/runtime-server'

// One-shot HTML
const html = await renderToString(<App />)

// Progressive stream
const response = new Response(renderToStream(<App />), { headers: { 'content-type': 'text/html; charset=utf-8' } })

// Pre-fetch loader data + render, all under one isolated request context
const page = await runWithRequestContext(async () => {
  const path = url.pathname + url.search
  const router = createRouter({ routes, url: path })
  await preloadRoute(router, path, request)
  return renderToString(<App router={router} />)
})
```

## renderToString

```ts
function renderToString(root: VNode | null): Promise<string>
```

One-shot HTML. Awaits async components. Each call gets its own context stack — no cross-request leakage even under high concurrency. Returns the complete document fragment for the rendered tree (the surrounding `<!doctype html>` shell is your responsibility).

## renderToStream

```ts
function renderToStream(root: VNode | null, options?: RenderToStreamOptions): ReadableStream<Uint8Array>
```

Progressive flush. Synchronous subtrees stream as soon as they're rendered. `<Suspense>` boundaries are streamed **out-of-order**: the fallback is emitted in-place, and when the async work resolves the resolved children arrive later as a `<template>` element followed by an inline `<script>` that puts them in place of the fallback. No element is added around either, so the page ends as the one `renderToString` gives, also in a `<table>`, a `<select>` or an `<svg>`. The fallback has to be markup that is allowed there too (a `<tr>` in a `<tbody>`). A boundary in an element that holds only text (`<title>`, `<textarea>`) or in a `<template>` is waited for. The browser parses both inline-and-resolved without needing a second request.

```ts
return new Response(renderToStream(<App />), { headers: { 'content-type': 'text/html; charset=utf-8' } })
```

The chunks are UTF-8 bytes, so a `Response` takes the stream in Node, Bun, Deno and edge runtimes. To read it as text: `renderToStream(<App />).pipeThrough(new TextDecoderStream())`.

**30-second Suspense timeout**: if a boundary hasn't resolved within 30 seconds, the fallback stays in place forever and a dev-mode warning fires. No error is thrown — the stream completes cleanly with the fallback persisted.

## Per-request context isolation

Pyreon's `provide()` / `useContext` use a module-level context stack at runtime — fine for a browser process with one document. On the server, concurrent requests would share that stack. `runtime-server` wraps each render in an `AsyncLocalStorage` store, so every `renderToString` / `renderToStream` / `runWithRequestContext` call gets its own isolated context frames.

```ts
// Outside any render? Use runWithRequestContext to isolate manual API calls.
// `{ request }` makes the context serve that request: currentRequest() and
// useCookie() inside read it (createHandler / zero pass it for you).
await runWithRequestContext(async () => {
  const path = url.pathname + url.search
  const router = createRouter({ routes, url: path })
  await preloadRoute(router, path, request)
  return renderToString(<App router={router} />)
}, { request })
```

## Store isolation

Nothing to wire. Each request gets its own `@pyreon/store`, `@pyreon/storage` and `@pyreon/state-tree` registry: this renderer publishes one per-request resolver (`__PYREON_REQUEST_REGISTRY__`) on `globalThis`, and each package asks it on every access, so load order does not matter. `configureStoreIsolation()` is kept for code that still calls it and changes nothing. To scope stores to a context of your own (a test harness, another renderer), call `setStoreRegistryProvider` from `@pyreon/store`: the map it returns wins, and where it returns `undefined` the store uses the request registry, then the process default.

## SSR-safe contracts the renderer enforces

- **One render.** Signals are read once, while the page renders. An `effect()` in a component body runs too; `onMount` does not. `useHead`, `useStore`, and similar APIs run their setup once and read the resulting value.
- **HTML escape + URL sanitization.** All text content is escaped. URL attributes (`href`, `src`, `action`, `formaction`, `poster`, `cite`, `data`, `xlink:href`) reject `javascript:`, `vbscript:` and `data:` URIs, except a safe `data:image/*` on an image element. `dangerouslySetInnerHTML` is written as it is; the `innerHTML` prop throws, because its sanitizer needs a DOM.
- **Event handlers omitted.** `on*` props are stripped from the output — the server can't bind them. Hydration on the client wires them up.
- **Key markers of `<For>` and of a keyed `.map()`** (the key list on `<!--/pyreon-for:k0 k1 …-->` for single-element rows, `<!--k:KEY-->` per row otherwise) are URL-encoded so user-controlled keys cannot break out of the HTML comment. Everybody can read them: use an id, and nothing private. Companion `decodeKeyFromMarker(comment)` helper available for hydration / devtools consumers.
- **Compiler-emitted reactive props** are resolved via `makeReactiveProps` before each component invocation — parity with the CSR mount.ts path. SSR-rendered HTML matches what the client would render.

## When to use this directly

Most Pyreon apps use:

- **`@pyreon/server.createHandler`** — full SSR request handler with loader prefetching, error handling, head injection
- **`@pyreon/zero`** — full meta-framework wrapping the above plus routing, SSG, ISR

Use `@pyreon/runtime-server` directly when you need to:

- Render a fragment for a non-page response (RSS feed, OG image SVG, email body)
- Compose your own custom SSR pipeline outside of `@pyreon/server`
- Generate static HTML at build time without an HTTP layer

## Dev-mode gates

Server packages use `typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'` for dev-only diagnostics — the server-runtime convention. Server code doesn't go through Vite's bundle-time replacement (it runs in Node at startup), so the typeof guard reads correctly at runtime.

## Documentation

Full docs: [pyreon.dev/docs/runtime-server](https://pyreon.dev/docs/runtime-server) (or `docs/src/content/docs/runtime-server.md` in this repo).

## License

MIT
