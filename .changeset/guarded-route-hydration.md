---
'@pyreon/router': patch
'@pyreon/server': patch
---

A guarded route rendered by the server now hydrates instead of being rebuilt. The server marks the loader-data blob when its run of the initial route's guards approved the page, and the browser's router starts with the initial gate open, so the first client render uses the server's match and keeps its DOM (node identity, typed values, focus) while the browser's own guards run. The page changes only if they decide differently: a redirect replaces it with the target, a refusal, a throw or a failed preparation step shows nothing of the route. Without the mark (a SPA) nothing of a guarded route renders until the browser's guards approve it, as before. `@pyreon/server`'s `startClient` now awaits `router.preloadComponents` before hydrating, so a lazy route component hydrates too.
