---
'@pyreon/native-compiler': patch
---

Native compiler fixes for helper functions and per-transform state:

- A camelCase top-level `function` with no JSX in any `return` is a helper whatever its parameter count (#5044). A zero-parameter one was emitted as a SwiftUI view (`struct computeTotal: View`, which does not compile) and a Kotlin `@Composable` returning `Unit`, so its callers silently got the wrong value. Non-exported and `async` ones are covered, and a helper's return type is now inferred through calls to the file's other helpers. A zero-parameter `use*` function stays a hook. A parameterless router guard that returns a value (`function allowNone() { return false }`) now gates the navigation instead of being dropped with a warning.
- The emitters' module-level state is reset at the start of every transform (#5076). A component `const` from one file was substituted into an unrelated helper of the next file compiled in the same process (a multi-file build, the dev server).
- An un-annotated `let u = undefined` / `= null` takes its type from the function's optional return annotation or from the values later written to it, and is warned by name when nothing types it; it emitted `var u = nil` / `var u = null`, which did not compile (#5077). A Kotlin file of top-level functions that reads `xs.length` now gets the TS-compat prelude.
- A function that turns out to be a helper no longer gets the component walk's warnings ("Component f: a top-level reassignment isn't emitted", a doubled "EMPTY object literal"), and an annotated empty `Record` (`const r: Record<string, V> = {}`) no longer warns.
