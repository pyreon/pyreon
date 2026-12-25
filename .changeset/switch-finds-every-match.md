---
"@pyreon/core": patch
"@pyreon/runtime-dom": patch
"@pyreon/compiler": patch
---

`<Switch>` finds a `<Match>` that comes from a list, a fragment or a condition: `{tabs().map((tab) => <Match …>)}` and `{isAdmin() && <Match …>}` work, in the browser, on the server and at hydration. The first one in the order of the page wins. Before, `<Switch>` showed its fallback without a word. A `<Match>` inside another element or component, such as `<For>`, is still not found. In development a warning names it now, and `pyreon doctor diagnose` explains it. In an app with components of another framework (`@pyreon/react-compat` and the other compat packages), such a branch keeps its state when the component around the `<Switch>` renders again, as a `<Match>` directly in the `<Switch>` does.

Upgrade: none
