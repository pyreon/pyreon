---
'@pyreon/router': patch
'@pyreon/compiler': patch
---

Guards that start each other's navigation with `push()` / `replace()` synchronously are now stopped in the browser too (#5146). Before, only returned redirects were capped there, so two guards pushing each other locked the tab.

A `push()` that a step (guard, middleware, loader, route `redirect` function, `afterEach`) calls synchronously while it runs starts its navigation one step call deeper. A navigation started 11 step calls deep is stopped in every build: that `push()` rejects with a `[Pyreon]` error (in development naming the routes in the cycle and the steps that ran; in production a short message with a docs link), and the router stays on its last committed route.

What is not stopped:
- **A loop through an `await`** spins as before, in every build. From outside it looks the same as a person typing or dragging a slider faster than the loader. Development warns once when 500 navigations start with none committing. Production carries no counter and no warning.
- **A loop where every hop commits** is neither stopped nor warned about, as before.

Clicking a link again while its page loads restarts the navigation, as before. Returned redirects keep their cap of 10.

`pyreon doctor diagnose` and the MCP `diagnose` tool explain the stopped step loop (development and production text) and the development warning.
