---
'@pyreon/router': patch
---

After `resetScope()` or `destroy()`, what a router started before keeps nothing and starts nothing: a prefetch that still waited for the code of its page, or for another page's run of a shared layout loader, runs no loader, and `preloadRoute()` in a browser puts no data in place.
