---
'@pyreon/styler': patch
'@pyreon/rocketstyle': patch
---

A project installed with npm gets one copy of `@pyreon/styler` and `@pyreon/rocketstyle`. npm could install several, and then importing `@pyreon/elements` or `@pyreon/unistyle` in Node stopped with "Multiple instances of @pyreon/styler detected". The cause was the optional peer dependency on `oxc-parser`; the two packages never used it at run time, and it is gone.
