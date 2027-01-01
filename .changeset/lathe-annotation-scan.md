---
'@pyreon/lathe': patch
---

No change in behavior: the check for `Any` fields in the generated Kotlin reads an annotation with `charAt` instead of by index, so that a test can count the characters it reads.

**Upgrade:** none.
