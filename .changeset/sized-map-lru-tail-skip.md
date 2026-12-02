---
'@pyreon/sized-map': patch
---

An LRU `get` on the key that is already the most recent entry no longer deletes and re-inserts it. Eviction order is unchanged.
