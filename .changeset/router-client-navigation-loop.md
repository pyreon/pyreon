---
'@pyreon/router': patch
---

Guards that start each other's navigation with `push()` / `replace()` are now stopped in the browser too (#5146). Before, only returned redirects were capped there, so two guards pushing each other locked the tab or kept navigating until the page closed.

A navigation joins the current chain when it starts while another one is still in flight, or when a step (guard, middleware, loader, route `redirect` function, `afterEach`) calls `push()` synchronously while it runs. The chain ends as soon as a navigation settles with nothing pending. Within one chain, the 11th start of the same target, or a navigation started 11 step calls deep, stops it: that `push()` rejects with a `[Pyreon]` error naming the routes in the cycle and the steps that ran, and the router stays on its last committed route. Distinct targets never count against each other, so a navigation per keystroke, filter `replace()` runs, a URL-normalising `afterEach` and repeated clicks on a denied link are never stopped. Returned redirects keep their cap of 10.
