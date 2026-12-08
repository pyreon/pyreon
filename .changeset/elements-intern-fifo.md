---
'@pyreon/elements': patch
---

Mounting an `Element` is slightly cheaper: the cache of interned `$element` bundles no longer refreshes an entry's recency on every hit. Each mount looks up a Wrapper bundle and a Content bundle in turn, so the least-recently-used policy deleted and re-inserted an entry on every lookup. The cache is still bounded at 256 bundles; the oldest inserted bundle leaves first.
