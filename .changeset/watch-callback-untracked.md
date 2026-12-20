---
'@pyreon/reactivity': patch
---

`watch()` runs its callback untracked, as documented. Signals read inside the callback no longer subscribe the watcher, so changing one of them no longer calls the callback again with an unchanged source. Only `source` is tracked. This also applies to `useUpdateEffect` from `@pyreon/hooks`, which is built on `watch`.

Effects created in the callback and `onCleanup` calls made there still belong to that run: they are disposed before the next change and when the watcher stops. If the callback throws, the next call now receives the value from the failed call as its previous value.
