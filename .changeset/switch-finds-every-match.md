---
"@pyreon/core": patch
---

`<Switch>` finds a `<Match>` that comes from a list, a fragment or a condition: `{tabs().map((tab) => <Match …>)}` and `{isAdmin() && <Match …>}` work, in the browser, on the server and at hydration. The first one in the order of the page wins. Before, `<Switch>` showed its fallback without a word. A `<Match>` inside another element or component, such as `<For>`, is still not found. In development a warning names it now.

Upgrade: none
