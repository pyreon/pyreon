---
"@pyreon/head": patch
"@pyreon/core": patch
"@pyreon/server": patch
---

An island with a `HeadProvider` of its own no longer empties the head of a page that is static around it. The description, the canonical link, and the attributes and class names on `<html>` and `<body>` that the server wrote for the page stay when the island starts and when it goes. The island adds, changes and removes only what it sets itself, and so does each of several islands on one page.

Upgrade: none
