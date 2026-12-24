---
'@pyreon/compiler': patch
---

Four compiler faults where the output did not mean what the source says:

- **A parameter with the name of a signal.** With `const x = signal(0)` in the file and a function `(x) => …` that has an inner function `(x) => …`, the outer `x` was read as the signal below the inner function.
- **An `async` row on the server.** `{items.map(async (item) => <li>{await load(item)}</li>)}`, and the same function as the child of `<For>`, was written again without `async`, so the server module did not parse. It keeps its source now.
- **A comma expression with JSX as a child.** `{(log(), <b>x</b>)}` lost its brackets and became two arguments: the server rendered the result of `log()`, and the browser failed when it mounted `<b>`.
- **Class members, in the Rust backend.** After a method such as `m(y) { return <b>{y.name}</b> }`, `y` was treated as the props of a component in every member below it.
