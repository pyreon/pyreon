---
'@pyreon/runtime-server': minor
'@pyreon/server': patch
---

- **Breaking:** `renderToStream` returns a stream of UTF-8 bytes (`ReadableStream<Uint8Array>`) instead of strings, so `new Response(renderToStream(<App />))` works in Node, Bun, Deno and the edge runtimes (#5377). Node refused the strings. Upgrade, by hand: old code can fail without an error and print `60,112,62,…` instead of HTML.
  - `for await (const chunk of stream) html += chunk`, which TypeScript accepts too, becomes `for await (const chunk of stream.pipeThrough(new TextDecoderStream())) html += chunk`.
  - `stream.pipeThrough(new TextEncoderStream())`, added for Node, becomes `stream`.
- A streamed page no longer damages a character whose two halves are neighbouring text children, when a chunk ended between them. This also applies to `createHandler({ mode: 'stream' })`.
