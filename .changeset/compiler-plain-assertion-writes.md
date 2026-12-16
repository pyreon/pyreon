---
'@pyreon/compiler': patch
---

Plain Mode now treats a write through a TypeScript assertion or parentheses as a write to the state, on both compiler backends: `(count as any) = 1`, `count! = 1`, `(count satisfies number) += 1`, `(<any>count) = 1`, `(count) = 1`, `(count as any)++` and wrapped destructuring targets such as `[(count as any)] = xs` all become `.set(…)`. They used to compile to code that does not parse (`(count() as any) = 1`), overwrite the variable holding the signal (`(<any>count) = 1`), or drop a parenthesis (`(count) = 1`). A wrapped for-in / for-of head, or a wrapped write to imported state, is left as written with the same warning as the bare form. A read through `<T>` (`<number>count`) is now rewritten too.

A parameter default no longer sees a `var` or function declared in the function's body: `function f(a = count) { var count = 1 }` reads the plain state, as JavaScript does.

A destructured props pattern is kept as written, with a warning, when live `props.*` reads would compute something else: a prop that is written in the function (`a = 2`, `(a as any) = 2`, `(a!)++` — the output used to reference the removed local; `rest = {}` on a `...rest` local, which used to write the emitted `const`), a body `var` that re-declares a prop (`var a; return a` or `if (c) { var a = 1 } return a` used to lose the prop's value; such a `var` starts with it), or a default that reads a name the body re-binds (`{ a = count } … var count = 1` used to read the body's `count`, not the outer state), or a prop read in a local `enum` initializer (which the pre-pass does not walk; it used to read the removed local). Its props are then read once, not live; components without such a collision compile exactly as before.
