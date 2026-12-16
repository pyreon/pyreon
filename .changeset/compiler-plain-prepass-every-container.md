---
'@pyreon/compiler': patch
---

Plain Mode now rewrites a read of plain state (`count` → `count()`) in more positions, on both compiler backends: destructuring and parameter defaults (a destructured props default's own reads too), computed keys, decorators, class fields, `accessor` fields, abstract members and static blocks, `import()` options and `#p in x`. The JavaScript and native pre-passes used to disagree on four of them. These positions read the value once, where they are evaluated; to pass the signal itself, use `signalOf(count)`. A decorator that gains a call is parenthesized (`@count.x` becomes `@(count().x)`).

A function declared later in a block, `try` / `catch` / `finally` body, `switch` body or class static block, and a body-less `declare function` or overload signature, now shadow plain state of the same name, as TypeScript resolves them.

Plain Mode does not rewrite reads inside `namespace` / `module` bodies or `enum` initializers: write `count()` there.
