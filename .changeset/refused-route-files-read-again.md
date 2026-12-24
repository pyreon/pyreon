---
'@pyreon/zero': patch
---

The dev server gets the changes in `src/routes` on Linux and with `server.watch.usePolling` too: an edited, new or deleted route file is used without a restart. And after it refused a route file, such as a second `_layout` of a directory, the next request reads the routes folder again instead of repeating the old answer.
