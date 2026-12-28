---
'@pyreon/feature': patch
---

`useSearch()`: two searches with the same text and other `params` each keep their own result. Before, they shared one, so the second search could show the records of the first.

`useSearch()` follows every option that `useList()` follows. Before, `page`, `pageSize` and `enabled` had no effect. A page that is a signal, and `params` that a getter reads from a signal, load the search again when the signal changes.
