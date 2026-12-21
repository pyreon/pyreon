---
'@pyreon/router': patch
'@pyreon/compiler': patch
---

Guards that start each other's navigation with `push()` / `replace()` synchronously are now stopped in the browser too (#5146). Before, only returned redirects were capped there, so two guards pushing each other locked the tab.

A `push()` that a step (guard, middleware, loader, route `redirect` function, `afterEach`) calls synchronously while it runs starts its navigation one step call deeper. A navigation started 11 step calls deep is stopped in every build: that `push()` rejects with a `[Pyreon]` error (in development naming the routes in the cycle and the steps that started them; in production a short message with a docs link), and the router stays on its last committed route.

What decides is whether the `push()` is made inside a step call, not whether the hops commit: an `afterEach` ping-pong that pushes synchronously commits every hop and is stopped at 11 too.

What is not stopped:
- **A push made outside a step call** (after an `await` in the step, from a timer, or from the app's own code) spins as before, in every build. From outside it looks the same as a person typing or dragging a slider faster than the loader. Development warns once when 500 such navigations start with none committing. Production carries no counter and no warning. One whose hops commit is neither stopped nor warned about, as before.

Clicking a link again while its page loads restarts the navigation, as before. Returned redirects keep their cap of 10.

`pyreon doctor diagnose` and the MCP `diagnose` tool explain the stopped step loop (development and production text) and the development warning.
