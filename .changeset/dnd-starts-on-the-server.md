---
'@pyreon/vite-plugin': patch
---

A page that uses `@pyreon/dnd` renders on a built Node server. In a project installed with npm the drag library behind it stayed outside the server bundle, and Node refuses its folder imports (`ERR_UNSUPPORTED_DIR_IMPORT`): the page answered 500, and a server that loads every page at its start did not start. The dev server did not show it. The library is bundled into the server now, like the `@pyreon/*` packages. Only the server files of an app that uses `@pyreon/dnd` grow.
