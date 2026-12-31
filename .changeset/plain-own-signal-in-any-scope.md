---
"@pyreon/compiler": patch
---

In Plain Mode, a variable, a parameter or a function named `signal`, `computed`, `effect` or `createStore` can stand in any scope: `let signal = state('green')` in a component is a state like every other one.
