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

A literal operand folds to its JS truth value: `!0`, `!''`, `!!'a'`, `if ('')` and `Boolean(0)` build and give the web's result. A sign on a string converts it as `Number(s)` does (`+'0'` is 0, so `!+'0'` is `true`), on its own as well: `+s` / `-s` lowered verbatim and did not build. A present object, array, map or function read by name or property path is truthy, so `!obj` is `false`.

`Boolean(c ? a : b)` keeps the ternary's grouping. It gave `((c ? a : b ?? 0) != 0)` before, a wrong value on both targets (#5207).

`join` on a fractional array prints a whole number as JavaScript does: `[0.5, 1.5, 2].join(',')` is `0.5,1.5,2`, not `0.5,1.5,2.0` (#5199). `toString()` on a fractional number follows the same rule. An array literal mixing whole and fractional numbers (`[0.5, 2]`) is now typed as a fractional array; before, it was untyped and Swift `joined` did not build. `indexOf` / `lastIndexOf` / `includes` on an array of numbers compare by value, as on the web, through the new runtime helpers `pyreonNumIndexOf` / `pyreonNumLastIndexOf` / `pyreonNumIncludes`: on Kotlin for every numeric list (a list spelled `listOf(1L, 2.5)` holds both kinds, and `List.indexOf` never matches `1L` with `1.0`), on Swift wherever the element type or the needle is fractional. `[1, 2.5].indexOf(1)` is 0, `[1, 2, 3].indexOf(1.5)` is -1, `includes(NaN)` finds a NaN and `indexOf(NaN)` does not, and a start position (negative counting from the end) works as on the web. A helper parameter typed `number[]` that a caller passes an array of fractions (`h([1, 2.5])`) is now stored as a fractional array, as a `number` parameter passed a fraction already was; before, it was an integer array and the call did not build. (A component prop has the same gap and keeps it for now: #5286.)

A destructured prop default that is a ternary, a logical or an arrow keeps its grouping: `({ size = COMPACT ? 10 : 20 })` read `(size ?? COMPACT) ? 10 : 20` before (#5208).

A helper that reads or writes a module-scope signal and returns its value (`function tick() { count.set(count() + 1); return count() }`) is typed through the signal and emitted. Before, it was dropped as un-inferable, and every handler naming it failed to build (#5151).

A camelCase function with no JSX anywhere, no return annotation, and a body that does more than `return null`, whose returns are all `null` / `undefined`, is a helper, not a component that renders nothing (#5152). It is emitted as a function with no result. Called as a container's child (`{maybe(2)}`, also as a ternary or `&&` branch: `{on() && maybe(1)}` lowers to `if on { … }`) it renders nothing, as on the web; as a `<Text>` / `<Heading>` child it runs and adds "" to the text, as on the web (it printed `()` on iOS and `kotlin.Unit` on Android); called as a statement it runs. Everywhere its value is read (an argument, a prop, a return, a template or concatenation, an operand, a `<For>` render function's result, a ternary or `&&` branch inside a `<Text>`), a named warning asks for a return-type annotation, since a function with no result cannot give one.

A file-scope helper named like a SwiftUI `View` member (`hidden`, `padding`, `opacity`, …) builds when a component calls it: inside the component's `View` struct the bare name was the modifier, and swiftc rejected the call. The Swift emit calls it through its file-scope alias, from a member list generated from the iOS SDK (`swiftui-view-members.ts`). Kotlin needs no equivalent: a Compose component is a function, so no member can capture the name.
