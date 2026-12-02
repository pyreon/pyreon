---
'@pyreon/query': minor
'@pyreon/vite-plugin': minor
'@pyreon/reactivity': patch
'@pyreon/compiler': patch
---

`@pyreon/query`'s server request scoping no longer ships to browsers. The package has two entries with the same exports, classes and types: the default entry installs the request scoping at load, and the `browser` export condition resolves a build without it (browser bundles: about 5965 B to 4888 B gzipped). The default entry is what Node, Bun and Deno resolve, Vite SSR and Vitest through `@pyreon/vite-plugin`, and Cloudflare / Vercel Edge / Netlify Edge through `workerd`, `worker`, `edge-light` and `deno`. A plain custom server needs no extra import.

Behaviour changes:

- `@pyreon/query`: a process that loads the browser build AND `@pyreon/runtime-server` (a server bundle or test runner that resolved `browser`) now throws `[Pyreon] @pyreon/query's browser build is running on a server` from every `QueryClient` / `QueryCache` / `MutationCache` method, hook, `useQueryClient`, `dehydrate`, `defineQueryClient` getter and constructor, inside and outside requests. Such a setup was request-scoped before. Fix: add the `pyreon-server` export condition to that build (esbuild `conditions`, Rollup `exportConditions`, Jest `testEnvironmentOptions.customExportConditions`). `diagnoseError` from `@pyreon/compiler` explains it.
- `@pyreon/query`: the package's `exports` gain the conditions `pyreon-server`, `workerd`, `worker`, `edge-light`, `deno` and `browser`, and a `./browser` subpath. `sideEffects` now lists the default entry.
- `@pyreon/query`, browser build only: `shareAcrossRequests` has no effect there, as before, and giving one cache to a `shareAcrossRequests` client and a request-scoped one no longer throws in the browser build (it still throws on the server).
- `@pyreon/vite-plugin`: client builds keep Vite's default resolve conditions (`module`, `browser`, `development|production`) next to `bun`. Setting `resolve.conditions` to `['bun']` replaced them, so Pyreon client bundles resolved every dependency's server build instead of its `browser` build. Dependencies now resolve as in plain Vite, including their `development` builds in dev and `production` builds in a build.
- `@pyreon/vite-plugin`: every non-client environment (Vite SSR on node and on `ssr.target: 'webworker'`) gets the `pyreon-server` condition, and so does the client environment in test mode (Vitest), because a DOM test suite may also render on the server. A webworker SSR target without Zero now resolves `@pyreon/query`'s default entry.
- `@pyreon/reactivity`: new internal `_onRequestOwnerReader(fn)` (one-shot notification when `@pyreon/runtime-server` installs its request reader).
