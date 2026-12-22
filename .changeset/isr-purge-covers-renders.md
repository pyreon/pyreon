---
'@pyreon/zero': patch
---

An ISR purge also covers renders in progress. Once `revalidateNow(key)`, `revalidateAll()` or `revalidateTag(tag)` resolves, a render that started before the purge leaves nothing in the store, whether it was still running, reading its body, or writing to a remote store. The next request for the page is a cold render that does not wait for an earlier one.

When the store cannot delete a page, a purge still tries all the others, 16 at a time, and then rejects: `revalidateNow(key)` when that page is still there, `revalidateTag(tag)` also for a page an earlier purge left behind. The handler remembers such a page (up to 10,000 of them; it logs an error once when it reaches that number), and every later purge of any kind on the same instance tries it again.

Two limits: a store write that takes longer than `isr.revalidateTimeoutMs` is taken out when it lands, not before the purge resolves, and a custom store without `delete` keeps the pages it has until a revalidation replaces them (`revalidateNow` reports `dropped: false`).

`revalidateTag` drops the stored pages and, at the same time, asks `tagsForRequest` about all renders in progress. A lookup that fails, or does not answer within `isr.revalidateTimeoutMs`, counts as tagged.

A store that fails while saving a page costs the cache entry, not the request: the visitor gets the rendered page, and the failure is logged.

`isr.revalidateTimeoutMs` now also bounds reading the body of a background render. A render that finishes after its timeout is not stored, so it cannot replace a newer page.

The purge covers the instance the method is called on. Another instance that shares the store can still finish a render it started earlier.
