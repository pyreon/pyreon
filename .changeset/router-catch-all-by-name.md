---
'@pyreon/router': patch
---

In a push by name a catch-all param has the name that the page reads

For the route `/files/:rest*`, `router.push({ name: 'files', params: { rest: 'a/b' } })` opens `/files/a/b`. So the params of a page can go back into a push, and into `buildPath`. The key `rest*` works too; when both are given, `rest` wins. A slash in front of the value is left out.

Upgrade: none
