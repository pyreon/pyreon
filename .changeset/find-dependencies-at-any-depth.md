---
'@pyreon/vite-plugin': patch
---

A library that uses `@pyreon/zero/session`, or that declares a `serverIsland`, is found by the build also when the app reaches it only through a package that does not depend on Pyreon itself. Before, the build left out the client half, and `sessionMiddleware()` threw when the server started.

The search for users (`resetScope`, `<UserScope>`) counts the `devDependencies` of a workspace package too, because its sources may use them. Before, the build of an app stopped when such a package had Pyreon only there and signed out.
