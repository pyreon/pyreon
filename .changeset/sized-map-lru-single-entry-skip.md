---
'@pyreon/sized-map': patch
---

An LRU `get` on a map that holds a single entry no longer deletes and re-inserts it: the only key is already the most recent one. Eviction order is unchanged.
