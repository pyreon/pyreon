---
'@pyreon/zero': patch
'@pyreon/vite-plugin': patch
---

`zero dev` works under a base path (`zero({ base: '/app/' })`). The browser gets Vite's client and every module the page imports (`/app/@vite/client`, `/app/@id/…`), so the page hydrates, hot reload runs and the error overlay is there. Before, zero answered these URLs with its 404 page and the page stayed static in development; builds were not affected. API routes with a dot in the URL (`/app/api/files/report.csv`) and an API that a plugin serves under the base are reached, too. In `spa`, `ssg` and `isr` mode a page is left to the browser, as it is without a base, so a page that reads `window` works, and `/app` leads to `/app/`. A page in a file under `src/routes/api/` is rendered in `ssr` mode.

A page whose address starts with `@` (`/@ada` of `src/routes/[handle].tsx`) runs its middleware in `zero dev`, and `ssr` mode renders it.

`@pyreon/vite-plugin` loads its development error messages from under the base path.
