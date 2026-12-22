---
'@pyreon/zero': patch
---

An ISR purge also covers renders in progress. Once `revalidateNow(key)`, `revalidateAll()` or `revalidateTag(tag)` resolves, a render that started before the purge leaves nothing in the store, whether it was still running, reading its body, or writing to a remote store. A request that arrives after the purge renders its own page instead of waiting for an earlier render, and it starts its own background revalidation.

`isr.revalidateTimeoutMs` now also bounds reading the body of a background render. A render that finishes after its timeout is not stored, so it cannot replace a newer page.

The purge covers the instance the method is called on. Another instance that shares the store can still finish a render it started earlier.
