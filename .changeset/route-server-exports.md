---
'@pyreon/zero': minor
'@pyreon/server': minor
---

A route gate written as the docs show it works in `zero dev`. In 0.59, `export const middleware = requireUser({ redirectTo: '/login' })` in a layout or a page stopped the app in the dev server with an error about `node:async_hooks`; so did `useSession()` and `useNonce()` in a component. Production builds were not affected.

- **The browser's copy of a route file has no `middleware`, `getStaticPaths` and `og`.** Only the server reads them. Zero takes them out in dev and in a build, together with the imports and declarations of the file that only they used, so a gate may import server code. What the component or the loader also uses stays, and so do `import './x'` and what a top-level declaration needs to run.
- **`@pyreon/zero/session` and `@pyreon/zero/csp` load in the browser**, for `useSession` and `useNonce`.
- **`@pyreon/server/client` exports `useRequestLocals`.** Import it from there in a component: `import { useRequestLocals } from '@pyreon/server/client'`. The export of `@pyreon/server` stays, for code only the server loads.
- `generateRouteModule` puts `getStaticPaths` only into the server's route records (`{ serverLoaders: true }`).

Upgrade: manual — if other browser code imports `middleware`, `getStaticPaths` or `og` from a route file, move the value to a file of its own and import it from there in both places.
