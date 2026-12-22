---
'@pyreon/validate': patch
'@pyreon/document': patch
---

Format checks take linear time. `s.string().emoji()` reads each code point once: its pattern is one character class instead of two alternatives, and accepts exactly the same strings. In `@pyreon/document`, the check of an `rgb()` / `hsl()` colour is linear in the length of the value and accepts the same colours. So are the worksheet name of the Excel renderer and the escape at the start of a line in a Discord message, with the same output, and `isDisposableEmail` looks up only the parts of a domain that are short enough to be listed. Every built-in string format of `@pyreon/validate`, and every sanitizer and text renderer of `@pyreon/document`, is now covered by a test that counts matcher steps and requires them to grow in proportion to the input.
