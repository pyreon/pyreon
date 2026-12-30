---
'@pyreon/compiler': patch
'@pyreon/vite-plugin': patch
---

A text from your source that the compiler or the Vite plugin writes into code (a `key`, the `value` of a `<select>`, the name of an island) has `<`, `>` and the two Unicode line separators as escapes. It is the same text, and the code can also stand in a `<script>` of a page.
