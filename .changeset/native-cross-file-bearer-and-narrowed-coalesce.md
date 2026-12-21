---
'@pyreon/native-compiler': patch
'@pyreon/http': patch
'@pyreon/query': patch
---

An endpoint imported from another file whose `createHttp` client has `use: [bearer(() => store.token())]` lowers on iOS and Android (#5162). The importing file used to decline every request of that client with a warning, yet its view still read the dropped query (swiftc "cannot find 'list' in scope") and the mutation's handler became empty, while `check` exited 0. The bearer token is now rebuilt where the request is sent, reading the same store (`useSession().store.token()` from a `defineStore` in a third file works, also through a barrel and with several `use` entries). A `use` entry that still cannot lower in the importing file (a custom middleware function, a token that reads a function of the client's file, a store name the importer shadows) is named with its reason.

A declaration that does not lower but is still read by the component is now a compile error, not a warning: `pyreon-native check` exits non-zero and the message names the read, the declaration and every reason. This covers every plugin, the same-file case included (for example a client with `refresh(…)` middleware). A `mutate` or endpoint call that cannot build its request is also an error now, where it used to become a handler that did nothing. A declined declaration that nothing reads stays a warning. Plugins can refuse a compile the same way through the new `ParseContext.fail` / `ModuleParseContext.fail`.

Swift no longer emits a `??` on a non-optional left side after a narrowing: `data !== undefined && !(data?.items ?? []).some(…)` with a required `items` lowered to `data.map { data in !((data.items ?? []))… }`, which swiftc warns about ("left side of nil coalescing operator '??' has non-optional type"). The dead fallback is dropped when every link of the chain is declared non-optional, and kept when any link is optional. The same change removes the warning from the ternary forms (`data == null ? a : (data?.items ?? []).length`). The values are unchanged.
