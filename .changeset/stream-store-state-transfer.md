---
'@pyreon/server': minor
'@pyreon/store': minor
'@pyreon/reactivity': patch
---

Store state filled on the server now reaches the browser on streamed pages too.

Before, only string rendering (`renderPage`) wrote store state into the page, and only as one `window.__PYREON_STORE_STATE__` script. A streamed page (`mode: 'stream'`) sent none, so every store started from its initial value in the browser and hydration rendered different text than the server did.

Now the server sends store state through a small transfer channel (`self.__PYREON_TRANSFER__`), in both modes:

- string rendering writes one transfer script next to the loader data;
- streaming writes one after the shell, one after each late Suspense boundary, and one at the end, each holding only the stores that changed since the previous one (the last value wins);
- every script carries the request's CSP nonce, escapes `<`, U+2028/U+2029 and `__proto__`, and is never written for a redirected or guard-refused page;
- `ssr: false` stores are never sent, and an app that does not use `@pyreon/store` writes nothing.

The store applies the state when its module loads, before hydration, and a script that arrives later patches a store already in use.

Upgrade: manual — a custom client that read `window.__PYREON_STORE_STATE__` written by `renderPage` no longer finds it. Import `@pyreon/store` in the client entry instead (it reads the transfer scripts itself), or, for a fully custom server, keep writing `dehydrateStores()` yourself and call `hydrateStores()` in the client.
