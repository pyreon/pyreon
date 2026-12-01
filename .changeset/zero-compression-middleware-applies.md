---
'@pyreon/zero': patch
---

`compressionMiddleware()` now compresses responses. Until now enabling it did nothing: it recorded the chosen coding in `ctx.locals`, which nothing read, and added `Vary: Accept-Encoding` to an uncompressed body (#4992). Apps that enabled it get compressed responses from this release on.

It now compresses the final response of every request `createServer` answers (string and streamed SSR, flushed whenever the render pauses; API routes; ISR hits and misses, with the cache keeping the identity body; error pages) with the best of `br` / `zstd` / `gzip` the client's `Accept-Encoding` q-values allow (`encodings` sets the offer and the tie order, default `['br', 'zstd', 'gzip']`). It merges `Vary`, drops `Content-Length`, weakens a strong `ETag`, and leaves `HEAD`, 204/304/redirects, already-encoded responses, `Cache-Control: no-transform`, 206s, non-text types and bodies under `threshold` alone. A new `filter` option skips more. On Vercel, Netlify, Cloudflare and Deno, whose platforms compress, it stands down (the adapters mark their entries), so nothing is encoded twice. `compressResponse()` streams instead of buffering and accepts `br` and `zstd`.

The node and bun adapters write `.br` / `.gz` siblings of compressible client files at build time and their runners serve the best one the client accepts; `/assets/*` used to go out uncompressed whatever middleware the app had. `nodeAdapter({ precompress: false })` / `bunAdapter({ precompress: false })` turn this off.
