---
'@pyreon/server': minor
'@pyreon/store': minor
'@pyreon/reactivity': patch
'@pyreon/zero': patch
---

Store state filled on the server now reaches the browser on streamed pages too.

Before, only string rendering (`renderPage`) wrote store state into the page, and only as one `window.__PYREON_STORE_STATE__` script. A streamed page (`mode: 'stream'`) sent none, so every store started from its initial value in the browser and hydration rendered different text than the server did.

Now the server sends store state through a small transfer channel (`self.__PYREON_TRANSFER__`), in both modes:

- string rendering writes one transfer script next to the loader data;
- streaming writes one after the shell, one after each late Suspense boundary, and one at the end, each holding only the top-level store fields that changed since the previous one. The browser patches exactly those fields, so a late write never resets a field the visitor changed after hydration;
- a store whose state cannot be serialized (a `BigInt`, a cycle) is reported with its id and left out; the other stores are still sent;
- it works on a server that has a `document` (happy-dom, a DOM polyfill) too;
- every script carries the request's CSP nonce, escapes `<`, U+2028/U+2029 and `__proto__`, and is never written for a redirected or guard-refused page;
- `ssr: false` stores are never sent, and an app that does not use `@pyreon/store` writes nothing.

The server does all of the work (it reads the stores from the registry a store access uses, a `setStoreRegistryProvider` map included, then diffs, serializes and reports), so `@pyreon/store`'s browser code only applies state. In the browser the client entry that hydrates (`startClient`, `hydrateIslands`, zero's `startClient`) applies each script, the ones a stream writes after hydration started included, and patches a store already in use; a store module that loads later (a lazy chunk) applies what was written before it. Each script applies once.

`hydrateStores()` called twice now merges per field: a later snapshot that carries only some fields of a store keeps the others from the earlier one.

An older `@pyreon/store` with this `@pyreon/server` still gets its state, written the old way (`window.__PYREON_STORE_STATE__`).

Upgrade: manual — a custom client that read `window.__PYREON_STORE_STATE__` written by `renderPage` no longer finds it. Use `startClient` / `hydrateIslands` (or import `@pyreon/store` in the client entry, which applies the scripts written before it loaded), or, for a fully custom server, keep writing `dehydrateStores()` yourself and call `hydrateStores()` in the client.
