---
'@pyreon/reactivity': patch
'@pyreon/runtime-server': patch
'@pyreon/store': patch
'@pyreon/storage': patch
'@pyreon/state-tree': patch
'@pyreon/http': patch
---

A module-level `computed` that reads something of the current request (context, a store, the request, the query cache) has one value per request on the server.
