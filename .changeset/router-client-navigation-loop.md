---
'@pyreon/router': patch
---

Guards that start each other's navigation with `push()` / `replace()` are now stopped in the browser too (#5146). Before, only returned redirects were capped there, so two guards pushing each other locked the tab or kept navigating until the page closed.

A navigation belongs to the current chain when a step (guard, middleware, loader, route `redirect` function, `afterEach`) calls `push()` synchronously while it runs (a traced start), when it is a returned redirect, or when it starts while another navigation of the chain is still in flight and none of the chain has committed (an untraced start). A commit closes the chain to untraced starts; it ends once a navigation settles with nothing pending. Within one chain, the 11th traced start of the same target, a navigation started 11 step calls deep, the 101st untraced start of the same target or the 501st untraced start in all stops it: that `push()` rejects with a `[Pyreon]` error (in development naming the routes in the cycle and the steps that ran; in production a short message with a docs link), and the router stays on its last committed route.

Behaviour change: a `push()` or `replace()` called from outside a step with the same target and options as the `push()`/`replace()` navigation still in flight now joins that navigation and returns its outcome instead of starting it over. Repeated clicks on a link whose page is still loading, or a held key, are one navigation and run its loaders once. A `replace()` versus a `push()`, or different `scroll` / `viewTransition` options, still start a new navigation.

Not stopped, by design: a loop with a `setTimeout` between hops settles between hops (the tab stays responsive). Returned redirects keep their cap of 10.
