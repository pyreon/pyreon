---
'@pyreon/compiler': patch
---

A name that an expression declares itself is no longer replaced by a const from the props with the same name. With `const step = props.step` in the component, `onClick={() => { for (const step of steps) save(step) }}` saves each `step` of the loop. The same holds for the variables of `for…in`, `catch` and `switch`, for a `var` that is read after its block, for destructuring with defaults and rest, and for the own name of a function or class expression.
