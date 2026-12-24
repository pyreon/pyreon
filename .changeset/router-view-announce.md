---
'@pyreon/router': patch
---

`<RouterView announceRouteChanges={…}>` follows a value that changes after the view was shown. The `router` of `<RouterProvider>` and `<RouterView>` is read once, when they are mounted; the reference says so.
