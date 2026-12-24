---
"@pyreon/svelte-compat": minor
---

Contexts answer as in Svelte. `getAllContexts()` returns the contexts of the component (it was always an empty map), `mount(Component, { target, context })` gives them to the root (the option was ignored), and `hasContext(key)` is true for a context that was set to `undefined`. A component that reads a context before it sets the same one gets the value from above on every render, not its own of the render before.
