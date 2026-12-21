---
'@pyreon/server': patch
---

`startClient` now hydrates a server-rendered page after the route's components have loaded and the initial navigation's guards have decided (`router.preloadComponents`), as `@pyreon/zero`'s client does. A guarded or lazy route is adopted instead of rebuilt: node identity, typed values and focus survive. Until then the server's markup stays on screen untouched and no component of the route runs, so a guard that refuses or redirects in the browser never runs the refused page. Calling the returned cleanup before hydration removes the server's markup, as it does after hydration.
