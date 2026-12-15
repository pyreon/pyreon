---
'@pyreon/reactivity': patch
'@pyreon/runtime-dom': patch
---

Two visible changes in how a flush handles errors:

- **The flush continues after a throw.** When a render binding, a `_bind`, a `subscribe()` listener or a callback a write runs in place throws, the rest of the flush still runs. The first error is rethrown to the writer once the flush is done, and any later one goes to the error handler. Before, the throw ended the flush and left the rest unrun, for example a `<Show>` that was about to remove the binding. A frozen listener now throws once without stopping the write from reaching its other subscribers. Effects report their own errors as before.
- **No error from a child its owner removes in the same flush.** `<Show when={isIn}><p>{user()!.email}</p></Show>` no longer throws on `user.set(null)` when the binding runs just before the boundary that removes it. The update order is unchanged; the binding's error is dropped because its owner removed it in that flush. An error from a watcher disposed any other way (by itself, by stopping its scope, by a sibling) is still reported.

Also fixed: code the core runs from inside another run (the flush, a write's in-place delivery, a disposal's teardown, the error handler, a computed's `_v`) no longer links its reads to that run. A render binding whose first run throws is now unsubscribed instead of staying subscribed as an orphan.
