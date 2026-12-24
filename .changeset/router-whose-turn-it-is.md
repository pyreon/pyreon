---
'@pyreon/router': patch
---

A redirect gives way to a newer navigation, and a loader's not-found page keeps its layouts' data

- When a guard, a middleware or a loader redirects while another navigation starts, the newer navigation wins.
- A browser that takes over a page whose loader answered `notFound()` on the server has the data of the page's layouts, also when the route has a guard.

Upgrade: none
