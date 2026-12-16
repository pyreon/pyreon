---
'@pyreon/native-compiler': patch
---

A write inside a callback that a built-in runs during the call (`forEach`, `map`, `filter`, `reduce`, `some`, `every`, `find`, `flatMap`, `sort`, and `Map` / `Set` `forEach`), on a receiver known to be an array, `Map` or `Set`, is judged where the call is, once per element. `ids.forEach((i) => byId.set(i, …)); return byId` and `items.forEach((i) => out.push(i)); return out` no longer warn. A copy taken in one run, a value the callback returns, and a write to the array being walked are still named, and the last of these is now named where it was silently wrong on iOS before. A callback passed to any other function keeps the closure rule. On Kotlin, a new array from a call (`s.split(',')`, `xs.filter(f)`) that is then mutated is a mutable list, so a later `push` builds.
