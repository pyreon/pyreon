---
"@pyreon/router": patch
---

The router is smaller. What listens to the end of the page (`beforeunload`) comes with `useBlocker` now, so an app without a blocker does not carry it. The search for the nearest `notFoundComponent` is shorter and finds the same page as before.

Upgrade: none.
