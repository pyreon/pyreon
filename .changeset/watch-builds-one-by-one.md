---
'@pyreon/zero': patch
---

`vite build --watch` finishes a build before it starts the next one. When a file was saved while the pages of a static app were written, the next build emptied the output folder under them, and pages or their addresses in the sitemap were missing until the next change. The same holds for the server bundle, the output of the adapter, the service worker, the security headers and the search index of `@pyreon/zero-content`.

A page that cannot be prerendered makes the build a failed one in watch mode too: a tool that watches gets the event `ERROR`. The next change is built, as before.

In watch mode the `closeBundle` hook of a plugin from another package runs after these steps.
