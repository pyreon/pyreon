---
'@pyreon/native-compiler': patch
---

Emit fixes found while restoring the native compiler's coverage floor, each with a regression test:

- A JSX fragment used as a child (`<Stack><><A /><B /></></Stack>`) was stringified into `Text(verbatim: "\(…)")` / `Text(text = "${…}")`, which compiles on neither target. It is now views: a `Group` on Swift, and on Kotlin its children in the parent's place, also as a branch of a ternary child (`{c ? <><A /><B /></> : <C />}` inside an `<Inline>` kept A and B stacked in a `Column`).
- A zero-argument call of a binding that holds a function was emitted without its call (`cb`): `const cb = f`, `const cb = c() ? f : g`, `let g: (() => string) | undefined` assigned later, a component value `const h = go`. Whether a binding holds a function is now decided by its declared type or by what its initialiser evaluates to, and it is called on both targets in every shape the regression test compiles. On Kotlin a function declared with `fun` (a top-level helper, a component handler) bound to a value is now its callable reference (`val cb = ::stamp`; it was `val cb = stamp`, which does not compile).
- Kotlin: a local declared with an optional type and no initialiser (`let s: string | undefined`) starts as `null`, as on the web; a path that never assigned it did not compile ("variable 's' must be initialized").
- An empty `<Tabs>` (no usable `<Tab>` children) renders nothing on iOS and Android; it now says so with a warning.
- A Map's or Set's `.size` assigned to a number on Kotlin (`count.set(m.size)`) did not compile (Kotlin's `Int` against a TS integer's `Long`). It is read as `.size.toLong()`.
- `new Map(xs.map((x) => ([k, v])))` with a parenthesised pair is now the pairs idiom, like the bare pair, instead of a warning.
- A render callback for an OPTIONAL callback prop of a sibling's component, declared as a union (`cell?: ((item: Item) => VNodeChild) | undefined`), is now typed from that declaration like any other callback prop; the parenthesised function type was not recognised, so its parameters stayed untyped natively.
- The Swift reserved-name rename now renames `M.Task` in an `extends` / `implements` clause through a namespace import, and `export { local as Task }` in a file with no other reserved name; two synthesized reserved types can no longer be given the same new name.

One unreachable check is removed from custom-hook inlining (an "it returns early" refusal that no statement shape the preceding check accepts can trigger).
