---
'@pyreon/compiler': patch
---

Plain Mode now rewrites a read of plain state (`count` → `count()`) in more positions, on both compiler backends: destructuring and parameter defaults (a destructured props default's own reads too), computed keys, decorators, class fields, `accessor` fields, abstract members and static blocks, `import()` options and `#p in x`. The JavaScript and native pre-passes used to disagree on four of them. These positions read the value once, where they are evaluated; to pass the signal itself, use `signalOf(count)`. A decorator that gains a call is parenthesized (`@count.x` becomes `@(count().x)`).

Name resolution follows strict-mode JavaScript, as TypeScript resolves it. A function declaration (a body-less `declare function` or overload signature included) shadows plain state of the same name in its own block — also when it is declared after the read — and nowhere outside that block. A named function or class expression shadows it inside itself.

Plain Mode does not rewrite reads inside `namespace` / `module` bodies or `enum` initializers: write `count()` there.
