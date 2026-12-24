---
'@pyreon/vue-compat': patch
---

- Every `onCleanup()` of a watcher runs. With two in one callback only the last one ran, so an event listener or a timer of the first stayed. A cleanup that throws does not stop the next one, and a watcher does not follow what its cleanup reads.
