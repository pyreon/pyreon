---
"@pyreon/head": patch
"@pyreon/core": patch
"@pyreon/runtime-dom": patch
---

A part of a server-rendered page keeps its styles while its code loads. The HTML of a `lazy()` component or an async component stayed on the page during hydration, but the stylesheets, the other tags and the attributes of `<html>` and `<body>` that it had set with `useHead` were removed, and came back as new elements when the code arrived. They now stay until the part has taken them over, has failed or has left the page.

Upgrade: none
