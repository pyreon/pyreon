---
'@pyreon/compiler': patch
---

A name that a scope declares again hides a signal in that scope, and only there. The name of a function or class expression, a `const` in a block and the variable of a loop no longer read as the signal inside, and the signal is read again after the block.

`new item.Row()` with a signal `item` makes what the signal holds: `new (item()).Row()`.
