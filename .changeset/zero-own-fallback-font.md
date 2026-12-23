---
'@pyreon/zero': patch
---

Drop the `@capsizecss/core` dependency: `fallbackAdjust` computes the size-adjusted fallback `@font-face` itself (`src/font-stack.ts`, an independent implementation). The output is the same except where the old one was wrong. An ascent, descent or line-gap override is no longer left out when the web font's raw number is 0 or happens to equal the system font's on a different em size, so the swap no longer shifts for those fonts. A family name that is not a plain CSS identifier (`3270`) is quoted, and quotes in a name are escaped.

`Trebuchet MS` works as a system fallback on Linux. Its metrics were looked up under a name with the wrong case, so a build there skipped the fallback with a warning.
