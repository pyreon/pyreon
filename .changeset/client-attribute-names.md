---
'@pyreon/core': patch
'@pyreon/compiler': patch
'@pyreon/runtime-dom': patch
'@pyreon/runtime-server': patch
'@pyreon/head': patch
---

An attribute name that starts with `on` is treated as an event handler everywhere, in the browser, on the server and in compiled templates; ordinary words such as `once` or `online` are written as before.
