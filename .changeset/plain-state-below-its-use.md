---
'@pyreon/compiler': patch
---

In Plain Mode it does not matter where a state is declared. A function above `let count = state(0)` reads and writes the state as one below it does: in the module, in a component and in every block, for `state`, `state.raw`, `state.from`, `derived` and deep state. A function above an inner `const count = 5` reads that `count`, not a state of the same name outside.

Two shapes stay as written, with a warning that says what to move: `const { name } = props` below a function that reads `name` (its props are read once), and an early return such as `if (loading) return <Skeleton />` above a name that a function further up uses (the condition is checked once).

Upgrade: none
