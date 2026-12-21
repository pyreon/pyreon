---
'@pyreon/native-compiler': patch
'@pyreon/native-runtime-swift': patch
'@pyreon/native-runtime-kotlin': patch
---

JavaScript truthiness now follows one rule in these positions: `!v`, `!!v`, `Boolean(v)`, and the condition of an `if`, a `while` or a ternary. There, `''`, `0`, `NaN`, `false`, `null` and `undefined` are falsy on both native targets, as on the web. Not covered yet: the value of `a && b` / `a || b` over non-boolean operands, and a `filter` / `some` / `every` predicate that returns a non-boolean (#5241). Before, each covered position had its own table, and some gave wrong values with no warning:

- `!v` and `!!v` on an optional string or boolean tested presence only, so `!''` and `!false` gave `false` (#5191).
- `Boolean(v)` on an optional boolean did the same.
- No position treated `NaN` as falsy.
- A plain number used as a condition (`if (count)`, `n ? a : b`) did not build.

A fractional number is tested through the new runtime helper `pyreonTruthy`, which evaluates its argument once. All three type gates know it (`pyreon native check --typecheck`, the stubs gate and the Kotlin gate), and a test now requires every runtime helper the compiler or a native plugin emits to be in all three. That test also found `pyreonSchemaObjectOf` (Kotlin) and `pyreonSchemaValue` (Swift), both emitted by the validation plugin.

A literal operand folds to its JS truth value: `!0`, `!''`, `!!'a'`, `if ('')` and `Boolean(0)` build and give the web's result. A present object, array, map or function read by name or property path is truthy, so `!obj` is `false`.

`Boolean(c ? a : b)` keeps the ternary's grouping. It gave `((c ? a : b ?? 0) != 0)` before, a wrong value on both targets (#5207).

`join` on a fractional array prints a whole number as JavaScript does: `[0.5, 1.5, 2].join(',')` is `0.5,1.5,2`, not `0.5,1.5,2.0` (#5199). `toString()` on a fractional number follows the same rule. An array literal mixing whole and fractional numbers (`[0.5, 2]`) is now typed as a fractional array; before, it was untyped and Swift `joined` did not build. Searching a fractional array for an integer (`[1, 2.5].indexOf(1)`, `ys.includes(n)`, `lastIndexOf`) converts the argument to `Double` on both targets.

A destructured prop default that is a ternary, a logical or an arrow keeps its grouping: `({ size = COMPACT ? 10 : 20 })` read `(size ?? COMPACT) ? 10 : 20` before (#5208).

A helper that reads or writes a module-scope signal and returns its value (`function tick() { count.set(count() + 1); return count() }`) is typed through the signal and emitted. Before, it was dropped as un-inferable, and every handler naming it failed to build (#5151).

A camelCase function with no JSX anywhere, no return annotation, and a body that does more than `return null`, whose returns are all `null` / `undefined`, is a helper, not a component that renders nothing (#5152). It is emitted as a function with no result. Called as a JSX child (`{maybe(2)}`) it renders nothing, as on the web, and called as a statement it runs. Where its value is read (`maybe(2) ?? 'none'`), a named warning asks for a return-type annotation, since a function with no result cannot give one.
