---
'@pyreon/zero': patch
---

`vite build --watch` keeps running when a page of a static app cannot be prerendered. It prints the page, its route file and the error, and the next change is built. The same goes for security headers that cannot be written. A build without `--watch` ends with the error, as before.
