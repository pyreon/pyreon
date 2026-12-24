---
'@pyreon/vite-plugin': patch
'@pyreon/cli': patch
---

Dev server: `const x = signal()` without a value works inside a component; it was a syntax error in dev.

The debug name and source location of a `signal()`, `computed()` or `effect()` call always go to that call. The plugin now reads the end of the arguments from the syntax tree, so an apostrophe, bracket or comma in a comment, a string, a template literal, a regex literal or JSX text cannot move them into another call, where they arrived as an extra argument or, after a trailing comma, were a syntax error.

Module-scope signals keep their value across a hot reload whatever comes before them in the file, and example code inside a template literal stays as written. Calls with a trailing comma, or with a comma inside their argument, now show their name in devtools. A module that does not parse is left untouched. Production builds never had these edits.

`@pyreon/vite-plugin/internal` no longer exports `_extractBalancedArgs`, `_reactiveCalleeStarts` and `_skipStringLiteral`, and the `internal-exports-subpath` codemod does not list them any more.
