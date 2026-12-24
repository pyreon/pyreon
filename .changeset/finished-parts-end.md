---
'@pyreon/reactivity': patch
'@pyreon/runtime-dom': patch
---

When a component, or a row of a list, throws in its own build, everything it had finished in that build ends with it. A child component, a `<Show>`, a `<For>`, a `<Portal>` or an accessor that was already built kept its effects, and its place in memory, when a later part of the same component threw.

- `onUnmount` now runs, once, for a child that had finished its setup when a later part of its parent throws.
- When a write replaces the content of a slot and the same setup throws afterwards, the old content and the new one each end once.
- A `<Portal>` whose content throws leaves nothing in its target.
- When a hydration fails, the rows of a `<For>` that the server rendered stay on the page, as its other elements do. That includes the content of a row whose own `ref` throws.
- A root that a setup mounts with `mount()` or `hydrateRoot()` belongs to the function it returns, and stays when that setup throws.
