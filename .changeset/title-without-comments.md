---
'@pyreon/runtime-server': patch
'@pyreon/compiler': patch
---

A `<title>` or a `<textarea>` with an expression, a component or a `<Suspense>` in it no longer shows `<!--$-->` as text, in a page from the server and in the browser. Whatever is rendered in one is its text.
