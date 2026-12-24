---
'@pyreon/vite-plugin': patch
'@pyreon/zero': patch
'@pyreon/compiler': patch
---

An `island()` without a `name` gets its name in `.ts` files as well as in `.tsx` files, and in an app on a compat layer.

An island is named and put into the browser's registry however its call is written: with a comma behind the last argument, a type argument, a typed variable, a type assertion, an `async` loader or one with a body, a `name` in quotes or backticks, and with comments anywhere. A commented-out `name` is no name.

Islands and exported signals are found in an app whose `root` is a link, as in `node_modules` of a Bun or pnpm workspace, and in a source folder that is a link.

A page that shows the code of its own files through `?raw`, `?url` or `?worker` keeps the islands and signals of those files. Files ending in `.mts` and `.mjs` are read at the start as well.

When an app starts its islands from the registry, the build names each island whose loader the registry cannot repeat, and says how to write it.

Server actions: the action's id goes in front of the handler, also with a comment between `defineAction` and its arguments.

The project map (`.pyreon/context.json`) shows the registry name of an island with a type assertion around its call.
