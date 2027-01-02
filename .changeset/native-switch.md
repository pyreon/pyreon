---
'@pyreon/native-compiler': patch
---

A `switch` runs natively as on the web: a case without a `break` runs on into the next one, `default` may stand before other cases, a `break` inside an `if` or a `try` of a case leaves the `switch` on Android too, and `continue` in a case goes on with the loop around it. On Android a `switch` over a union of texts or a boolean may leave a value out. A label on a counting `for` or a `do … while` works like one on `for…of` and `while`. The warnings that asked to write these another way are gone.
