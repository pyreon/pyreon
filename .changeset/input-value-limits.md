---
'@pyreon/runtime-dom': minor
'@pyreon/compiler': patch
---

A form control shows the value the app gave it, whatever order its attributes are written in.

- **`<input type="range" value={150} max={200} />` shows 150.** It showed 100 when `value` stood before `max`, and also when both signals changed together. The same holds for `min`, `step`, a `type` that changes, and `defaultValue`. A `max` that falls and rises again gives the value back. Only an app with such a field ships this. The compiler finds it by the `type` on the element; for a `type: 'range'` in a spread, in `h()` or with a compat package, call the new `trackInputLimits()` from `@pyreon/runtime-dom` once. A warning in development says when that is needed.
- **What the user chooses stays.** A range that was moved keeps its value when a limit changes. A `<select>` whose value waits for its option no longer replaces an option that the user picked in the meantime. One exception: `selected` on an `<option>` written with `h()` or in a spread now sets the choice itself, as in a template, so it follows later writes, and hydration sets the app's choice even if the visitor picked another option before it.
- **`trackSelectOptions()`** is the public name of `_selectWait()`, the call for an app that builds a `<select value>` without the compiler. The old name still works. A module that makes one of these calls itself and also has such a field no longer fails with "has already been declared".
