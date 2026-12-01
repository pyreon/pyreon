---
'@pyreon/server': minor
'@pyreon/runtime-server': minor
'@pyreon/head': minor
---

Streaming SSR now writes `useHead()` into `<head>` (#5011). `createHandler({ mode: 'stream' })` (zero's `ssr: { mode: 'stream' }`, and a hand-built `createServer({ config: { mode: 'ssr' } })`, which streams by default) sent the template's `<head>` before rendering and rendered with no head context, so every `useHead()` was dropped: wrong `<title>`, no `robots` / `description` / OpenGraph meta for crawlers and link previews, while `mode: 'string'` had them.

- The document now goes out once the app shell has rendered (everything outside Suspense boundaries that are still pending, including awaited async components), with every `useHead()` the shell registered in `<head>` of the first chunk. **Observable change:** the first byte now waits for the shell render (it used to be the template's head alone, sent before rendering); the shell's own content arrives at the same time as before, and the first byte never waits for a Suspense boundary. Measured on a 200-row shell: first byte about 0.3 ms later, time to the shell content unchanged.
- A `useHead()` inside a Suspense boundary that resolves after the shell left is applied on the client by an inline `<script data-pyreon-head-stream>` after that boundary (CSP nonce honoured, keyed so hydration does not duplicate tags). Crawlers that do not run scripts see only the shell's head. `htmlAttrs` / `bodyAttrs` reach the client through the same script.
- `@pyreon/runtime-server`: `renderToStream` takes `shellPrefix`, called once the shell has rendered and emitted ahead of it (nothing is flushed before that point while it is set). A Suspense boundary that resolves after the shell now renders with the context stack of the moment it was created, so a late child reads its ancestors' providers (router, head, theme, locale) instead of their defaults.
- `@pyreon/head/ssr`: new `createHeadCollector` and `headUpdateScript` for custom streaming pipelines. `renderWithHead` is unchanged.

The levels are `minor` because the first-byte timing of a streamed response changes observably and two packages gain API; nothing is removed or renamed.
