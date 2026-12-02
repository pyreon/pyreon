---
'@pyreon/query': minor
'@pyreon/vite-plugin': minor
'@pyreon/reactivity': patch
'@pyreon/compiler': patch
---

`@pyreon/query`'s server request scoping no longer ships to browsers. The package has two entries with the same exports, classes and types: the default entry installs the request scoping at load, and the `browser` export condition resolves a build without it (browser bundles: about 5965 B to 4915 B gzipped). The default entry is what Node, Bun and Deno resolve, Vite SSR and Vitest through `@pyreon/vite-plugin`, and Cloudflare / Vercel Edge / Netlify Edge through `workerd`, `worker`, `edge-light` and `deno`. A plain custom server needs no extra import.

Behaviour changes:

- `@pyreon/query`: a process that loads the browser build AND `@pyreon/runtime-server`, even indirectly (a server bundle or a test runner that resolved `browser`), now throws `[Pyreon] @pyreon/query's browser build is running on a server` from every `QueryClient` / `QueryCache` / `MutationCache` method, hook, `useQueryClient`, `dehydrate`, `defineQueryClient` getter and constructor, inside and outside requests, including in purely client-side tests in that process. On main such a setup was request-scoped. `diagnoseError` from `@pyreon/compiler` explains it. Setups that need action, each fixed by adding the `pyreon-server` export condition where that code is bundled or resolved:
  - esbuild `platform: 'browser'` for a Worker or server bundle: `conditions: ['pyreon-server']` (or `platform: 'node'` / `'neutral'`).
  - Rollup with `@rollup/plugin-node-resolve` `browser: true`: `exportConditions: ['pyreon-server']`.
  - webpack with a browser or webworker target for server code: `resolve.conditionNames: ['pyreon-server', '...']`.
  - `Bun.build({ target: 'browser' })` for a Worker: `conditions: ['pyreon-server']`, or `target: 'bun'`.
  - Vite `ssr.target: 'webworker'` WITHOUT `@pyreon/vite-plugin`: `ssr.resolve.conditions: ['pyreon-server', 'module', 'browser', 'development|production']`. With the plugin nothing is needed.
  - Jest with `testEnvironment: 'jsdom'` (or any DOM test runner that does not run through `@pyreon/vite-plugin`) whose suite loads `@pyreon/runtime-server`: `testEnvironmentOptions: { customExportConditions: ['pyreon-server', 'browser'] }`. Vitest with `@pyreon/vite-plugin` needs nothing, whatever `--mode`.
- `@pyreon/query`: the package's `exports` gain the conditions `pyreon-server`, `workerd`, `worker`, `edge-light`, `deno` and `browser`, and a `./browser` subpath. `sideEffects` now lists the default entry.
- `@pyreon/query`, browser build only: `shareAcrossRequests` has no effect there, as before. Giving one cache to a `shareAcrossRequests` client and a request-scoped one no longer throws when both clients are built through the browser build before the default entry loads (it still throws on a server, and when either client is built after it).
- `@pyreon/vite-plugin`: client builds keep Vite's default resolve conditions (`module`, `browser`, `development|production`) next to `bun`. Setting `resolve.conditions` to `['bun']` replaced them, so Pyreon client bundles resolved every dependency's server build instead of its `browser` build. Dependencies now resolve as in plain Vite, including their `development` builds in dev and `production` builds in a build.
- `@pyreon/vite-plugin`: every non-client environment (Vite SSR on node and on `ssr.target: 'webworker'`) gets the `pyreon-server` condition. So does the client environment when Vitest runs Vite (detected from the runner: `process.env.VITEST` on a dev server, whatever `--mode`), because a DOM test suite may also render on the server. A build never gets it on the client, whatever its `--mode` or `NODE_ENV`. A webworker SSR target without Zero now resolves `@pyreon/query`'s default entry.
- `@pyreon/reactivity`: new internal `_onRequestOwnerReader(fn)` (one-shot notification when `@pyreon/runtime-server` installs its request reader; every waiter runs even if one throws, then the first error is rethrown).
