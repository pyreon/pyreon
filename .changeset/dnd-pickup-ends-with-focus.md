---
"@pyreon/dnd": patch
---

`useSortable`: an item that is picked up with the keyboard goes back to its place when the focus leaves it (Tab, a click somewhere else, a button in the item), as it does with Escape. Before, it stayed picked up, and the arrow keys on another item moved it. The focus stays where the person put it, and "Reorder cancelled" is announced once. Another window or browser tab does not cancel.

A drag that starts while an item is picked up cancels the pickup first. When the picked item is removed from the data, the pickup ends without a move. In a sortable list inside an item of another one, the keys act on the inner list only, also when both have an item with the same key.
