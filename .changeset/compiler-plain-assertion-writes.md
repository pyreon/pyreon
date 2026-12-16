---
'@pyreon/compiler': patch
---

Plain Mode now treats a write through a TypeScript assertion or parentheses as a write to the state, on both compiler backends: `(count as any) = 1`, `count! = 1`, `(count satisfies number) += 1`, `(<any>count) = 1`, `(count) = 1`, `(count as any)++` and wrapped destructuring targets such as `[(count as any)] = xs` all become `.set(…)`. They used to compile to code that does not parse (`(count() as any) = 1`), overwrite the variable holding the signal (`(<any>count) = 1`), or drop a parenthesis (`(count) = 1`). A wrapped for-in / for-of head, or a wrapped write to imported state, is left as written with the same warning as the bare form. A read through `<T>` (`<number>count`) is now rewritten too.

A parameter default no longer sees a `var` or function declared in the function's body: `function f(a = count) { var count = 1 }` reads the plain state, as JavaScript does.
