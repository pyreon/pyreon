---
'@pyreon/styler': patch
---

On a page that the server rendered as a whole, the client takes over every component rule in it. It used to find only those outside a layer, so it wrote each rule in an `@layer` a second time, also the `keyframes` and the order of the layers. A page with components of `@pyreon/elements`, `@pyreon/coolgrid` or `@pyreon/rocketstyle` had about twice the rules it needs.

The rules of the server are now also removed when the sheet evicts a class that no element uses. A second sheet from `createSheet()` on the same page does not remove them.
