---
'@pyreon/compiler': patch
'@pyreon/lint': patch
---

One reader for a route's `revalidate` export: `readRevalidateExport` / `revalidateExportProblem` (`@pyreon/compiler`, also on `@pyreon/compiler/fs-route-convention`) read the value from the AST, the number a literal denotes (`86_400`, `3_600 as const`, `0x3c`, `60.`) or `false`, also through `const revalidate = 60; export { revalidate }`, and say exactly what to write for `export let`, a re-export, a reference or an out-of-range value. `@pyreon/zero`'s route inliner and build manifest and `pyreon/revalidate-not-pure-literal` all use it, so lint and build cannot disagree. The rule and the `pyreon doctor` SSG audit no longer say a non-literal is "silently dropped": it is a build error in `@pyreon/zero`; the audit accepts `as const` / `satisfies` / parentheses around a number like the build does.
