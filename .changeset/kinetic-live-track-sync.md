---
'@pyreon/kinetic': patch
---

A reactive `class` or `style` on a kinetic element now follows its signal from the first change. The diff that applies the change used to load as a separate chunk on first use, so a change made right after the mount was applied only once that chunk had loaded, and never if the chunk failed to load. It is now part of the main bundle (+327 B gzip).
