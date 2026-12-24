---
'@pyreon/runtime-server': patch
---

A server render looks up the current request once for each component (twice in a stream), and writes an accessor that returns text without a render place of its own. The HTML is the same.
