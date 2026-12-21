---
'@pyreon/compiler': patch
---

Plain Mode keeps a destructured props pattern as written (with the "read before it is initialized" warning) when a default reads a later parameter, its own or a later key, or the rest inside a function passed to a call, `new` or tagged template, or used as one: `{ a = [1].map(() => b)[0] }, b`, `{ a = (() => b).call() }, b`, `{ a = call(() => b) }, b`, ``{ a = tag`${() => b}` }, b``. JavaScript throws a `ReferenceError` there when the prop is missing; the live rewrite returned a value instead. A closure that is the default value, or sits in an object or array literal that is, still reads its props live. A closure passed to a call that only stores it (`{ a = computed(() => b) }, b`) is now read once, with the warning.
