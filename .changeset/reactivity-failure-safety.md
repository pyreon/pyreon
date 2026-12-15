---
'@pyreon/reactivity': patch
'@pyreon/runtime-dom': patch
---

Errors during a flush, and reads that leaked into the wrong run:

- **The flush continues after a throw.** When a render binding, a `_bind`, a `subscribe()` listener or a callback a write runs in place throws, the rest of the flush still runs. The first error is rethrown to the writer once the flush is done, and later ones go to the error handler. Each watcher is reported at most once per flush, so a binding that throws and writes what it reads is reported once. A throwing error handler no longer loses the first error. Before, the first throw ended the flush and left the rest unrun, for example a `<Show>` that was about to remove the binding. Effects report their own errors as before.
- **Behaviour change: an error from a child its boundary removes in the same flush is not reported.** `<Show when={isIn}><p>{user()!.email}</p></Show>` no longer throws on `user.set(null)` when the binding runs just before the boundary that removes it. The update order is unchanged. This covers only what the framework itself disposes in a boundary's teardown (a `<Show>`/`<Switch>` arm, a compiled conditional, `<For>` rows, a polymorphic text slot, `<KeepAlive>` children). An error is still reported when the watcher is disposed by user code (`onUnmount`, an `onMount` cleanup, a ref, an effect's `onCleanup`, stopping a scope there), by itself, or by a sibling, and for every `subscribe()` listener. In development a dropped error is logged once as a `[Pyreon]` warning with the error attached.
- **Reads no longer leak into the wrong run.** Code the core runs from inside another run (the flush, a write's in-place delivery, a disposal's teardown, the error handler) no longer links its reads to that run. An effect that re-ran only because of such a leaked dependency no longer does, for example:
  - an effect reading a computed's `_v`, which is untracked;
  - an effect that disposed another effect whose `onCleanup` read a signal;
  - an effect that wrote a signal from its first run while a computed was being refreshed.
- **No orphan after a failed first run.** A render binding whose first run throws is unsubscribed instead of staying subscribed as an orphan.
- **Frozen listener.** A frozen `subscribe()` listener still throws out of the write (it cannot carry its queue flag), but no longer leaves the queue in a broken state.
