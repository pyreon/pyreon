---
'@pyreon/router': patch
'@pyreon/compiler': patch
---

`router.invalidateLoader()` now also covers loads that are still running. A loader result that started before the call is no longer cached, no longer shared with a later navigation, and never committed: a navigation that was waiting for it loads again. The predicate form reaches running loads that have no cache entry yet. A `staleWhileRevalidate` route whose data was invalidated waits for a fresh load on its next visit instead of showing the old copy first.

Typical case: a sign-out that calls `router.invalidateLoader()` while a prefetch or a navigation is still loading.

Also fixed: a loader run that a newer one replaced, and that answers last because it ignores `ctx.signal`, no longer overwrites the newer data in the cache. Two overlapping `revalidate()` calls keep the newer answer, and both promises wait for it.
