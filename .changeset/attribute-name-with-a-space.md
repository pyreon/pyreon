---
'@pyreon/core': patch
'@pyreon/runtime-dom': patch
'@pyreon/compiler': patch
---

An element that gets a name no attribute can have, like `first name` from the columns of a table export, is rendered without it: `h('li', row)` and `<li {...row}>` show the row with its other attributes. The browser now does what the server did already, and warns in development with the name.

Upgrade: none
