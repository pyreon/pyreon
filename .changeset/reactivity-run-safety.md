---
'@pyreon/reactivity': minor
'@pyreon/runtime-dom': minor
---

Teardowns and error handlers no longer attach to the run that happens to be active, and a binding whose first run fails no longer stays subscribed:

- **Behaviour change in hydration.** If a compiled text or attribute binding throws while hydrating and no `ErrorBoundary` catches it, the server's HTML now stays as it is. Before, the failed binding stayed subscribed and overwrote that HTML when the data arrived later, and it stayed subscribed after unmount. The `h()` path already behaved this way. The same applies to any `renderEffect`, `_renderBind` or `_bind` whose first run throws: it is unsubscribed. `effect()` is unchanged: it reports its own error and stays live.
- **Unmounting or stopping inside an effect no longer subscribes that effect.** When an effect disposes a root, stops an effect scope or disposes another effect, the cleanups that run (`onUnmount`, `onMount` cleanups, refs receiving `null`, `onScopeDispose`, `onCleanup`, a scope's disposers) no longer make the signals they read dependencies of that effect. Before, a later change to such a signal re-ran the effect for no reason.
- **The error handler runs on its own.** Signals it reads no longer become dependencies of the failing effect or of whoever read the failing computed. If the handler throws and your code catches it inside an effect or computed, that run keeps tracking. An `onCleanup` called inside an error handler is dropped. Effects created in a handler or in a teardown callback are not disposed with the run that was active; create them inside a scope you stop.
- **Reading a computed's `_v` is untracked**, as documented: refreshing a stale computed through `_v` inside an effect no longer subscribes the effect to it.

A throw in a flush still ends that flush, as before.
