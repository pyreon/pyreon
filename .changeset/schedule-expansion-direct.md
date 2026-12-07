---
'@pyreon/schedule': patch
---

Expanding recurrence rules is 1.5× to 5× faster with the same occurrences. An n-th weekday of the month (`-1FR`, `2TU`) is computed from the month's first and last weekday instead of testing every day of the month; rules filtered by weekday alone no longer convert each candidate day to a calendar date; and occurrences are written as ISO strings from a two-digit table.
