---
'@pyreon/command': patch
---

Ranking a command list is about 5× faster with the same results. A text that lacks a character the query needs is rejected by a bitmask before any scan; every word of a query is checked for a possible match before any word is scored; the scoring tables are reused instead of allocated per text; and with a `limit`, highlight ranges are built only for the results that are returned and the best results are selected without sorting every match. `PreparedText` and `PreparedQuery` gain the fields that carry the mask and the flat key string.
