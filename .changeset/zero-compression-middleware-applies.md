---
'@pyreon/zero': patch
---

`compressionMiddleware()` now compresses responses. Until now enabling it did nothing: it recorded the chosen coding in `ctx.locals`, which nothing read, and added `Vary: Accept-Encoding` to an uncompressed body (#4992). Apps that enabled it get compressed responses from this release on.

It now compresses the final response of every request `createServer` answers (string and streamed SSR, flushed whenever the render pauses; API routes; ISR hits and misses, with the cache keeping the identity body; error pages) with the best of `br` / `zstd` / `gzip` the client's `Accept-Encoding` q-values allow (`encodings` sets the offer and the tie order, default `['br', 'zstd', 'gzip']`). It merges `Vary`, drops `Content-Length`, weakens a strong `ETag`, and leaves `HEAD`, 204/304/redirects, already-encoded responses, `Cache-Control: no-transform`, 206s, non-text types and bodies under `threshold` alone. A new `filter` option skips more (BREACH-prone routes, server-sent events behind a buffering proxy). Output honours backpressure and a client disconnect cancels the render; a source error ends the response with that error instead of crashing the server. Where `node:zlib` is not available, gzip goes through `CompressionStream` for bodies of known length only. On Vercel, Netlify, Cloudflare and Deno, whose platforms compress, it stands down (the adapters mark their entries), so nothing is encoded twice. `compressResponse()` streams instead of buffering and accepts `br` and `zstd`.

Static-file precompression is a new opt-in for the node and bun adapters: `nodeAdapter({ precompress: true })` / `bunAdapter({ precompress: true })` write `.br` / `.gz` siblings of compressible client files (not source maps) at build time, and the runners serve the best one the client accepts. Off by default, since it grows the build output and adds `Content-Encoding` / `Vary` to static responses.

The node runner also no longer crashes on a response body it cannot read (it answers 500), honours socket backpressure, and cancels the body when the client disconnects, so an endless server-sent-events stream stops.
