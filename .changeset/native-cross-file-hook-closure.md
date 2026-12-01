---
'@pyreon/native-compiler': patch
'@pyreon/http': patch
---

A hook or store imported from another source file and called where native code cannot inline it (inside a closure such as a `bearer(() => useAuth().store.token())` token, a handler, or at module scope) is now named by a warning instead of being emitted as a name that does not exist natively. The `@pyreon/http` advice for a middleware imported from the package root names the `@pyreon/http/middleware` subpath.

The warning names only a call no compiled file declares: a plain function a compiled sibling `.tsx` exports (emitted there as a module-level function) is not named; a store or other value, a `.ts` home, an import through a path alias and a namespace import (`auth.useAuth()`) are.
