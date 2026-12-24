---
'@pyreon/react-compat': minor
'@pyreon/preact-compat': patch
---

`useTransition()` of `@pyreon/react-compat` is pending while an async function runs, as in React 19: `startTransition(async () => { await save() })`. `isPending` was always `false`. An error in the function reaches the nearest error boundary. In both layers `startTransition` stays the same function and returns nothing, so an effect that lists it runs once.
