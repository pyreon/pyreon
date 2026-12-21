---
'@pyreon/native-compiler': minor
'@pyreon/http': minor
'@pyreon/query': minor
---

An endpoint imported from another file whose `createHttp` client has `use: [bearer(() => store.token())]` lowers on iOS and Android (#5162). The importing file used to decline every request of that client with a warning, yet its view still read the dropped query (swiftc "cannot find 'list' in scope") and the mutation's handler became empty, while `check` exited 0. The bearer token is now rebuilt where the request is sent, reading the same store. These shapes work:

- `useSession().store.token()` from a `defineStore` in a third file;
- the store imported under an alias in the client's file;
- a screen that also imports the store itself;
- a client re-exported through a barrel;
- several `use` entries.

A `use` entry that still cannot lower in the importing file is named with its reason (#5283): a custom middleware function, a token that reads a binding of the client's file, a store name the importer shadows or imports under an alias.

**Breaking: `pyreon-native check` now fails (exit non-zero) where it used to warn and exit 0, on emits that could not build.** Each of these is now a compile error that names the read, the declaration and every reason:

- a declaration that does not lower (any plugin, same file or imported) and that the component still reads;
- a `mutate`, `upload` or endpoint call that cannot build its request (it used to become a handler that did nothing natively);
- an app import native code cannot reach (an aliased import, a module the build does not compile, one not found) that the file still reads;
- a plain (non-`use*`) function that calls a hook such as `useQuery`.

Each of these emitted a name nothing declares, or did nothing, so the app did not build or misbehaved on device. A declined declaration that nothing reads stays a warning. The match is by scope: a closure parameter of the same name is another binding.

Migration: for each error, either make the construct lower, or stop reading it in the native build. To make it lower, follow the reason listed under the error: use a middleware entry or a URL that lowers, import the declaration under its declared name, or rename a helper that calls a hook to `use*`. To stop reading it, move that read, or the whole component, out of the files the native build compiles.

Plugins can refuse a compile the same way through the new `ParseContext.fail` / `ModuleParseContext.fail`.

Swift no longer emits a `??` on a non-optional left side after a narrowing. With a required `items`, `data !== undefined && !(data?.items ?? []).some(…)` lowered to `data.map { data in !((data.items ?? []))… }`, which swiftc warns about ("left side of nil coalescing operator '??' has non-optional type"). The dead fallback is now dropped when every link of the chain is declared non-optional, and kept when any link is optional. The same fix removes the warning from the ternary and `guard` forms. Values are unchanged.
