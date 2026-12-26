---
'@pyreon/elements': patch
---

`Overlay`: a centered layer near an edge of the window stays in the window. One that runs out on the left is aligned left with its trigger and one that runs out on the right is aligned right, and the same up and down; it moved further out. One that has no room for that stands at the edge, and one that is larger than the window shows its start (#5472).

A `disabled` `Overlay` with `openOn="hover"` stays closed for the pointer and for the keyboard, as it does for clicks, and follows a signal (#5461).

Upgrade: none
