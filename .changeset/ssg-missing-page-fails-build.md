---
'@pyreon/zero': minor
'@pyreon/server': patch
'@pyreon/runtime-server': patch
'@pyreon/compiler': patch
---

**A static build fails when a page is missing.** With `mode: 'ssg'`, `zero build` ends with a non-zero exit code when a page could not be prerendered. It still writes every other page and prints every error first. Before, it ended with exit code 0, so a CI job could deploy a site without the page. (#5414)

- An error that an `<ErrorBoundary>` caught counts as a failure, also on a page that answers `notFound()` and on the 404 page.
- The build also fails when it cannot write any page: `ssg.paths` is empty or not an array, or `index.html` is missing.
- Not a failure: a `redirect()`, a `notFound()` from a loader, a guard or a component below a `<NotFoundBoundary>`, and a page for which `ssg.onPathError` returns HTML.
- The error report moves out of the output folder, to `node_modules/.cache/pyreon-zero/ssg-errors.json`. The build prints the path.

**The same rule for every adapter: with a server the build goes on, without one it fails.**

- In `mode: 'ssr'` and `'isr'` the server renders a page that could not be prerendered. The HTML from `ssg.onPathError`, and the not-found page at a path whose loader answers `notFound()`, are therefore no longer written there.
- The `static` adapter has no server. With `mode: 'ssr'` or `'isr'` it now fails and names the pages that need a server. A page with `renderMode = 'spa'` gets the client shell, as in `mode: 'ssg'`. An adapter of your own can say the same with `filesOnly: true`.

**How to upgrade:**

- Fix the page the build names, or return the HTML to publish in its place from `ssg.onPathError`.
- When `getStaticPaths` throws, fix it, or catch the error inside it and return the pages you can build. `onPathError` is not called for it.
- Give a component that throws `notFound()` a `<NotFoundBoundary>`, or throw it from the route's loader.
- With `adapter: 'static'`, set `mode: 'ssg'`. The default mode is `'ssr'`.
- Remove a CI step that looked for `dist/_pyreon-ssg-errors.json`; the exit code replaces it.

A dynamic route without `getStaticPaths` still only prints a warning. One whose `getStaticPaths` returns `[]` now prints a line and still passes.

**API routes are no longer listed as pages.** Files in `src/routes/api/` are left out of `sitemap.xml` and get no prerendered page. `llms.txt` lists them under "API endpoints". A build without a server prints that nothing answers them and leaves them out of `llms.txt`. Middleware does not change: a layout's `middleware` still covers the API routes below it. (#5415)

**Not-found pages are not listed as pages.** A path whose loader answers `notFound()`, or that matches no route, is left out of a sitemap built with `useSsgPaths`, and a server answers it with status 404 instead of the prerendered file. The sitemap plugin now reads the route files from Vite's `root`. Prerendered pages are served from files on Node and Bun also when `useSsgPaths` is on.

**`_pyreon-ssg-paths.json` is written only in a build with a server.** It lists the prerendered pages for the server and its adapter, and is no longer copied into the client folder. A build without a server does not write it.

**With a server, an adapter is called once, with `kind: 'ssr'`.** Before, an app with a prerendered page first got a call with `kind: 'ssg'` too. An adapter of your own needs no change if it handles `kind: 'ssr'`.

**A failed client build shows its own error only.** The steps after it no longer run: no server bundle from older files, no summary, and with `mode: 'spa'` and `pwa` no second error about `sw.js` in place of the first.

**`pwa` with `mode: 'spa'` accepts an absolute `build.outDir`.** The service worker was written to a path below the project root, and the build failed.

**`adapter: 'deno'` works by name.** The config check refused it, although `denoAdapter()` worked.

**The build summary counts prerendered pages only.** It no longer counts the client shell as a page, or a page from `ssg.onPathError` as failed. (#5427) An `ssr` or `isr` build now also prints the error when `getStaticPaths` throws and no other page is static.

Upgrade: manual — fix each page the build names or return its HTML from `ssg.onPathError`, set `mode: 'ssg'` with `adapter: 'static'`, and stop reading `dist/_pyreon-ssg-errors.json`.
