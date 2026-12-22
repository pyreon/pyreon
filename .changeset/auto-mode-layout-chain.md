---
'@pyreon/zero': patch
---

`mode: 'auto'` infers a page's render mode from the page and every `_layout` above it. A page without a declared mode is `'ssr'` when it or a layout has `middleware` or a `guard`, unless the page exports `revalidate` (then `'isr'`, with middleware in front of the cache). `middleware` and `guard` come before `getStaticPaths`. A `loader` on a layout counts like one on the page: `'ssr'`, unless the page has `getStaticPaths` or `revalidate`. A page with only a `.server.ts` loader selects the server pipeline for the app.

Declarations (`renderMode`, `routeRules`) still win. After prerendering, in every mode, the build prints one warning when it wrote pages that have middleware or a guard: on the page, on a layout, or app-wide in `src/entry-server.ts`. It names the pages, the files and what to change. Middleware runs per request, so it does not run when a prerendered page is served as a file, and a guard runs once, during the build. When the entry does not spell its middleware out, one line says that the build cannot tell. `cspMiddleware` in the server entry gets a line of its own: set the header for prerendered pages at your host or CDN.

A route file with `export * from '…'` now gets a warning with the line to write when a `middleware`, `guard`, `loader` or other route export is behind it: zero reads route exports by name.

The build-time `_pyreon-revalidate.json` takes a path's `revalidate` from the page the router serves it with, also when two dynamic patterns match the path.

When a directory has two special files of one kind (`_layout.ts` and `_layout.tsx`, or `_404.tsx` and `_not-found.tsx`), a production build now prints which one it uses, as the dev server does.
