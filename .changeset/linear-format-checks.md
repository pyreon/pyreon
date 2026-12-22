---
'@pyreon/validate': patch
'@pyreon/document': patch
---

Format checks take linear time. `s.string().emoji()` reads each code point once: its pattern is one character class instead of two alternatives, and accepts exactly the same strings. In `@pyreon/document`, the check of an `rgb()` / `hsl()` colour is linear in the length of the value and accepts the same colours. Every built-in string format of `@pyreon/validate` and every sanitizer of `@pyreon/document` is now covered by a test that counts matcher steps and requires them to grow in proportion to the input.
