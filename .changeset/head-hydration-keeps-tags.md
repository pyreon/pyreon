---
'@pyreon/head': patch
---

`useHead(() => …)` in a layout no longer removes the head tags of the page inside it while a server-rendered page wakes up. They were removed and written again, so an inline script of the page could run twice.
