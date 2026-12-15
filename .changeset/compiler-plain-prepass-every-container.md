---
'@pyreon/compiler': patch
---

Plain Mode now rewrites a read of plain state (`count` → `count()`) in every position an expression is evaluated, on both compiler backends. It used to leave the read as the signal function in destructuring and parameter defaults, decorators, class fields, `accessor` fields and static blocks, enum initializers, namespace bodies, `import()` options and a few other positions, and the JavaScript and native pre-passes disagreed on four of them. A destructured props default's own reads are rewritten too. A read in a `const enum` initializer, which must be a constant expression, is left as written with a warning.

These positions read the value once, where they are evaluated; to pass the signal itself, use `signalOf(count)`. Name resolution follows TypeScript: a function hoisted in a block, static block or namespace body, a merged namespace's export, a merged enum's member, and a dotted namespace segment all shadow plain state, while a type-only namespace does not. A rewritten decorator member chain is parenthesized (`@count.x` becomes `@(count().x)`).
