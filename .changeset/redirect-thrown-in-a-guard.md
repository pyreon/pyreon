---
"@pyreon/router": minor
---

A guard or route middleware that throws `redirect('/login')` redirects in the browser as well, on every navigation: the same as `return '/login'`. A route's own `redirect` function can throw it, too. So a function that a guard calls can send the visitor on, and one spelling works in loaders, guards and middleware, on the server and in the browser. On the server the redirect keeps its status, and development no longer reports it as a guard that failed.

Upgrade: manual — read each guard that throws `redirect()`: the browser goes to that page now, and `push()` resolves to `'committed'`. To stay on the page, return `false`.
