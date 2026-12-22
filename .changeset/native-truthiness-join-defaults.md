---
'@pyreon/native-compiler': patch
'@pyreon/native-runtime-swift': patch
'@pyreon/native-runtime-kotlin': patch
---

JavaScript truthiness now follows one rule in these positions: `!v`, `!!v`, `Boolean(v)`, and the condition of an `if`, a `while` or a ternary. There, `''`, `0`, `NaN`, `false`, `null` and `undefined` are falsy on both native targets, as on the web. Not covered yet: the value of `a && b` / `a || b` over non-boolean operands (#5316), and a `filter` / `some` / `every` predicate that returns a non-boolean (#5241). Before, each covered position had its own table, and some gave wrong values with no warning:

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

A camelCase function with no JSX anywhere, whose returns are all `null` / `undefined` and whose body does more than return (or whose return is annotated), is a helper, not a component that renders nothing (#5152). It returns an optional of no value (Swift `Never?`, Kotlin `Nothing?`), typed with the nils its returns can give; a bare `return` and a path that falls off the end return `undefined`. Every read of its result lowers:

- Reads that do not ask which nil lower for every such helper: `??`, `== null` / `!= null`, a condition, `!`, an optional parameter or prop, a declared optional return, an array element (`[maybe(1), 'x'].join('-')` is `-x`), a container child (renders nothing, also as a ternary or `&&` branch and as a `.map` result), a `<Text>` / `<Heading>` child (adds ""), a ternary arm beside a value (`` `A${on ? u(1) : 'z'}` `` prints `Aundefined`), and a statement. Swift converts the value through the new runtime helper `pyreonAbsent` where a typed optional is expected; Kotlin tests it through the new `pyreonIsAbsent`, so kotlinc does not warn that the condition is always true.
- Reads that ask which nil (its text in a template, `String(…)`, `+` or `console.log`; `=== null` / `=== undefined`; `typeof`) take the answer from the helper's returns: an `undefined`-only helper prints `undefined`, is `=== undefined` and not `=== null`, and its `typeof` is `"undefined"`; a `null`-only one prints `null` and its `typeof` is `"object"`.
- For a helper that can return both, such a read is a compile error that names the helper and the read: natively there is one nil, so no answer would match the web's (#5310).

`typeof x` lowers from the static type (`"string"`, `"number"`, `"boolean"`, `"function"`, `"object"`, and for an optional `"undefined"` or `"object"` when absent). Before, it was not supported and emitted "". A value whose type the compiler cannot tell is named and still emits "". `join` prints an absent element as "" on both targets (Kotlin printed `null`). `console.log` of an optional prints `undefined` / `null` as the web does (Swift printed `nil` or `Optional(…)`).

On Android, a `<Heading>`'s text goes through the same builder as `<Text>`, so a nil-only helper child adds "" (it printed `null`) and a whole Double prints `2` (it printed `2.0`). A container ternary with a branch that is not a view (`{on() ? maybe(1) : 'x'}`, or a nested ternary) gives each branch its own child on Android, as on iOS. The value branch was a bare string inside a Compose block, which showed nothing. On iOS, a nested ternary branch in parentheses lowers as a conditional view too (it did not build).

A file-scope helper named like a SwiftUI `View` member (`hidden`, `padding`, `body`, …) builds when a component calls it. Inside the component's `View` struct, the bare name resolved to the member, and swiftc rejected the call. The Swift emit calls the helper through a file-scope forwarding function with the helper's own parameters, so a call that leaves a defaulted parameter out builds too (a `let` alias, which is a closure, had no defaults). The member list is generated from the iOS SDK (`swiftui-view-members.ts`). It now includes the protocol's own `body`, and a test regenerates it against the installed SDK to catch drift. Kotlin needs no equivalent: a Compose component is a function, so no member can capture the name.

A fractional search start (`xs.indexOf(1, xs.length / 2)`) gets the web's ToIntegerOrInfinity on both targets: NaN is 0, a fraction truncates toward zero, and ±Infinity lies past either end. It did not build on Kotlin, and on Swift a positioned search over NaN or Infinity trapped.

Still refused, each with an issue to lower before the rc: an integer-typed array or struct field given a fraction (#5314; a prop: #5286), a helper annotated `number[]` that returns fractions (#5315), `&&` / `||` over non-boolean operands (#5316), concat or spread of an integer list with fractions on Swift (#5317), and the both-nils reads above (#5310).
