---
'@pyreon/compiler': minor
---

`pyreon plain --write` converts a signal that is used above its declaration, for example in a function written before `const count = signal(0)`. It used to leave such a signal as it was. Uses in a class `static` block are converted too, and a signal declared with `var` in an inner block is converted with its uses in the whole function.

In Plain Mode, `if (open) { var n = state(1) }` makes `n` a state in the whole function, as `var` does in JavaScript. Where the same function also has another `n`, such as a parameter, the state stays in its block and a warning says to declare it with `let`.

Upgrade: manual — `'forward-reference'` is no longer a `PlainDeclineCode`; remove a comparison with it. A signal that is declared twice with `var` in one function is now declined (`reassigned`): give the second one its own name.
