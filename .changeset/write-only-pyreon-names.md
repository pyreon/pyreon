---
"@pyreon/compiler": patch
"@pyreon/cli": patch
"@pyreon/lint": patch
"@pyreon/mcp": patch
---

Where `pyreon check --fix` and `pyreon-lint --fix` go by a name such as `signal`, `For` or `useQuery`, they change your code only when the file imports it from a `@pyreon/*` package. A `<For key>` of Chakra UI, a `<p>{count}</p>` with a signal of Preact or a `useQuery` of TanStack Query stays as it is, in every project. Where the file does not say where a name is from, for example for a `<For>` out of `./ui` or from an auto-import, the finding stays and the code too.

`pyreon check --fix` leaves four more shapes alone that it changed into something else: a computed that is called with a value (it has no `.set`), another variable with the name of a signal, `count((n) => n + 1)` and other calls whose result is used or that mean `update`, and the `key` of a `<For>` that is itself in a list (`key={group.id}`). Both tools leave `count(next)` alone where `next` is a function, or can be one: it is from another file, its type has a name, or the variable can change. It also respects a `// pyreon-lint-ignore` comment above the line.

`migratePyreonCode()`, `detectPyreonPatterns()` and `analyzeReactivity()` take `{ isExcerpt: true }` for code that can come without its imports, as the MCP server gets it. Without it, code that does not import `signal`, `For` or `VNodeChild` is reported and not changed. The `fixable` of a finding is now true exactly when `migratePyreonCode()` changes it; it was true for every finding of its three codes.
