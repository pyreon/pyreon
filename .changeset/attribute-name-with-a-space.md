---
'@pyreon/runtime-dom': patch
'@pyreon/compiler': patch
---

An element that gets a name the browser refuses for an attribute, like `first name` from the columns of a table export, is rendered without it: `h('li', row)` and `<li {...row}>` show the row with its other attributes. Browsers from 2024 also refuse a name like `2024` or `price(EUR)`; the element is there in them too. In development a warning says which name was left out.

Upgrade: none
