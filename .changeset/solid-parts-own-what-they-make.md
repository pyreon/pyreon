---
'@pyreon/solid-compat': patch
---

- What an effect, a memo or a row of `mapArray()` makes no longer takes the place of a signal of the component. `createEffect(() => { const [open] = createSignal(false) })` in a component: at the next render the signal after it was `open`, so the page showed another value, or the component threw.
- `onCleanup()` in a memo runs before the memo runs again, and an effect or a memo made in a memo ends then, as in Solid. Each run used to add one that stayed.
- A root made in an effect or a memo ends its own cleanups, and `onMount()` in one of them runs once the page is there.
