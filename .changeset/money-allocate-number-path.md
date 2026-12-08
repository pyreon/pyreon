---
'@pyreon/money': patch
---

`allocate` and `split` are about 3-4× faster for whole-number ratios (the common case): shares are computed in plain numbers whenever every product is an exact double, with the same result as before. Decimal or string ratios and very large amounts keep the bigint path.
