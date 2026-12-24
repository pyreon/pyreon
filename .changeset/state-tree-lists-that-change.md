---
'@pyreon/state-tree': patch
---

`applyPatch` applies the patches it was given, also when a listener records new ones into the same list.

Listeners and middlewares can change the list they are in while it runs:

- A listener of `onPatch`, `onSnapshot` or `onModelChange` that unsubscribes and subscribes again is called once for each change.
- A middleware that removes itself does not make the next one be skipped.
- A listener or middleware that is added while others run starts with the next change or action.
- When a listener of a child changes the list that holds the child, the parent gets one patch for the change of the child, not two.

`destroy` can be called again inside a `beforeDestroy` handler. After a handler that threw, the next `destroy` goes on with that handler and does not repeat the others. When an `afterCreate` handler destroys the instance, the `.lifecycle()` blocks after it do not run.
