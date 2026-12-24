---
'@pyreon/runtime-server': minor
'@pyreon/reactivity': patch
'@pyreon/http': patch
---

One process runs one Pyreon server. A second copy of `@pyreon/runtime-server` does not load on a server, whatever `PYREON_SINGLE_INSTANCE` says, and in production also when both servers are bundled into one file or when one bundle contains the package twice. The variable works as before for every other package, and in development and tests.

Copies of `@pyreon/http/server` in one process use one request store.

Upgrade: manual — if one process starts two Pyreon servers, start each in a process of its own, or give them one copy of `@pyreon/runtime-server`, in the bundle or in `node_modules`.
