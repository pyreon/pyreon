---
"@pyreon/runtime-dom": patch
---

An app that only mounts in the browser is about 0.8 KB (gzip) smaller: the code that takes over the markup of a server comes with `hydrateRoot` now, and an app that never calls it does not carry it. A page that is hydrated works as before.

Upgrade: none
