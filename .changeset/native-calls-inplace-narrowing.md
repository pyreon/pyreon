---
'@pyreon/native-compiler': patch
---

A call of a function value keeps its `()` on both targets: a function-typed parameter (`cb()`), an optional callback (`cb?.()`), a loop variable or callback parameter holding a function (`fs.map((f) => f())`), including over an array literal of arrows. It was dropped as if it were a signal read, so a callback never ran on Android and iOS did not build (#5161). A function-typed parameter that the body captures in a closure, stores or passes on is `@escaping` on Swift; one that is only called stays non-escaping.

An in-place array method on a local array or an array field of one changes it in place and gives the web's result, as a statement and as a value: `xs.reverse()`, `xs.sort(cmp)` and `xs.fill(v)` as statements did nothing before (#5160), `const n = xs.push(x)` gives the new length (it was `true` on Kotlin and did not build on Swift, #5150), and `unshift`, `pop` and `shift` now lower. A later write through an array a `reverse` / `sort` / `fill` result was bound to is named. An in-place method in a component-body constant (`const r = xs.reverse()` at component level, re-evaluated on every native render), on an optional receiver (`t?.pop()`), or on an array parameter itself (`xs.sort(cmp)` where `xs` is a parameter: natively a copy of the caller's array) keeps its copying form and is named.

`v !== undefined && v.length > 0`, `v != null && …`, a truthiness test in a condition (`if (v && v.length > 1)`), the `||` mirror (`v === undefined || …`, `!v || …`) and chains of them unwrap the optional on the right side, evaluating it once and in the web's order; Swift did not build before (#5078).
