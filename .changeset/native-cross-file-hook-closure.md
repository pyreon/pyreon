---
'@pyreon/native-compiler': patch
'@pyreon/http': patch
---

A hook or store imported from another source file and called where native code cannot inline it (inside a closure such as a `bearer(() => useAuth().store.token())` token, a handler, or at module scope) is now named by a warning instead of being emitted as a name that does not exist natively. The `@pyreon/http` advice for a middleware imported from the package root names the `@pyreon/http/middleware` subpath.
