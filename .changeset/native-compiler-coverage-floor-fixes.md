---
'@pyreon/native-compiler': patch
---

Six emit fixes found while restoring the native compiler's coverage floor, each with a regression test:

- A JSX fragment used as a child (`<Stack><><A /><B /></></Stack>`) was stringified into `Text(verbatim: "\(…)")` / `Text(text = "${…}")`, which compiles on neither target. It is now views: a `Group` on Swift, and on Kotlin its children in the parent's place.
- A zero-argument call of a handler-local binding that holds a function (`const cb = f; cb()`, or `let g: () => string` assigned later) was emitted without its call (`cb`). It is now called on both targets.
- A Map's or Set's `.size` assigned to a number on Kotlin (`count.set(m.size)`) did not compile (Kotlin's `Int` against a TS integer's `Long`). It is read as `.size.toLong()`.
- `new Map(xs.map((x) => ([k, v])))` with a parenthesised pair is now the pairs idiom, like the bare pair, instead of a warning.
- A render callback for an OPTIONAL callback prop of a sibling's component, declared as a union (`cell?: ((item: Item) => VNodeChild) | undefined`), is now typed from that declaration like any other callback prop; the parenthesised function type was not recognised, so its parameters stayed untyped natively.
- The Swift reserved-name rename now renames `M.Task` in an `extends` / `implements` clause through a namespace import, and `export { local as Task }` in a file with no other reserved name; two synthesized reserved types can no longer be given the same new name.

One unreachable check is removed from custom-hook inlining (an "it returns early" refusal that no statement shape the preceding check accepts can trigger).
