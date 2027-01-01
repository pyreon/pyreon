---
"@pyreon/zero": patch
---

In `zero dev` the not-found page gets the request and the `locals` of the middleware in every `mode`: a loader of its layout can read a header, the page has the query, and a `redirect()` of that loader is the answer.

Upgrade: none
