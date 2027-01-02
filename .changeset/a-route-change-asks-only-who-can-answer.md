---
'@pyreon/router': patch
---

A route change that no guard is there for costs less

On every route change the router worked out who leaves the page and walked over the steps of the navigation, once before the loaders and once behind them. It now does that only when somebody can be asked: a `beforeLeave`, a `middleware` or a `beforeEnter` of the records, a global guard, or `onBeforeRouteLeave`. A page with a `loaderKey` keeps the walk, because the walk calls that function. It looks this up before each walk, so the `onBeforeRouteLeave` of a part that opens while the new page loads is asked as before.

Between two simple pages a route change now makes 388 function calls instead of 412 and takes 10.2 KB of memory instead of 14.3 KB. Which guards are asked, in which order and how often has not changed.
