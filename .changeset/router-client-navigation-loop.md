---
'@pyreon/router': patch
---

Guards that start each other's navigation with `push()` / `replace()` are now stopped in the browser too (#5146). Before, only returned redirects were capped there, so two guards pushing each other locked the tab or kept navigating until the page closed.

A navigation belongs to the current chain when a step (guard, middleware, loader, route `redirect` function, `afterEach`) calls `push()` synchronously while it runs, when it is a returned redirect, or when it starts while another navigation of the chain is still in flight and none of the chain has committed. A commit closes the chain to the latter; it ends once a navigation settles with nothing pending. A navigation started 11 step calls deep, or the 501st start of one chain, stops it: that `push()` rejects with a `[Pyreon]` error (in development naming the routes in the cycle and the steps that ran; in production a short message with a docs link), and the router stays on its last committed route.

Not stopped, by design: a loop with a `setTimeout` between hops settles between hops (the tab stays responsive). Clicking a link again while its page loads restarts the navigation, as before. Returned redirects keep their cap of 10.
