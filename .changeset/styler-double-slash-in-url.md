---
'@pyreon/styler': patch
---

`//` and `/*` in a string or an unquoted `url(…)` are no longer read as the start of a comment. `background: url(//cdn.example.com/a.png); color: red;` lost everything after `url(`, as did `url(https://example.com//b.png)` and `content: "a // b"`. Comments behind a declaration are still removed.
