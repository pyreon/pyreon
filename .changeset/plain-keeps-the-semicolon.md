---
"@pyreon/compiler": patch
---

Plain Mode: `const { title, ...rest } = props;` in the body of a component keeps its semicolon. The compiled line had none, so more code on the same line was a syntax error, and a next line that starts with `(` or `[` was read as its continuation. A `const { title } = props` that the compiler takes out leaves its semicolon too.
