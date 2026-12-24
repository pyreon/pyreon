---
'@pyreon/cli': patch
---

`pyreon doctor` finds duplicate `@pyreon/*` versions in a project installed with Bun. The `check-dedup` gate could not read a real `bun.lock` and reported no duplicates.
