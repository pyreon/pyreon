---
'@pyreon/native-compiler': patch
'@pyreon/native-runtime-swift': patch
'@pyreon/native-runtime-kotlin': patch
---

JavaScript truthiness now follows one rule in every position that turns a value into a boolean: `!v`, `!!v`, `Boolean(v)`, and the condition of an `if`, a `while` or a ternary. `''`, `0`, `NaN`, `false`, `null` and `undefined` are falsy on both native targets as on the web. Before, each position had its own table, and some gave wrong values with no warning:

- `!v` and `!!v` on an optional string or boolean tested presence only, so `!''` and `!false` gave `false` (#5191).
- `Boolean(v)` on an optional boolean did the same.
- No position treated `NaN` as falsy.
- A plain number used as a condition (`if (count)`, `n ? a : b`) did not build.

A fractional number is tested through the new runtime helper `pyreonTruthy`, which evaluates its argument once.

`Boolean(c ? a : b)` keeps the ternary's grouping. It gave `((c ? a : b ?? 0) != 0)` before, a wrong value on both targets (#5207).

`join` on a fractional array prints a whole number as JavaScript does: `[0.5, 1.5, 2].join(',')` is `0.5,1.5,2`, not `0.5,1.5,2.0` (#5199). `toString()` on a fractional number follows the same rule. An array literal mixing whole and fractional numbers (`[0.5, 2]`) is now typed as a fractional array; before, it was untyped and Swift `joined` did not build.

A destructured prop default that is a ternary, a logical or an arrow keeps its grouping: `({ size = COMPACT ? 10 : 20 })` read `(size ?? COMPACT) ? 10 : 20` before (#5208).

A helper that reads or writes a module-scope signal and returns its value (`function tick() { count.set(count() + 1); return count() }`) is typed through the signal and emitted. Before, it was dropped as un-inferable, and every handler naming it failed to build (#5151).

A camelCase function with no JSX anywhere, no return annotation, and a body that does more than `return null`, whose returns are all `null` / `undefined`, is a helper, not a component that renders nothing. It is now named by the helper path's "add a return-type annotation" warning, instead of becoming a view whose `if` was dropped (#5152).
