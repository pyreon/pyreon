---
'@pyreon/native-compiler': patch
'@pyreon/charts': patch
'@pyreon/flow': patch
---

A block-bodied accessor (`<For each={() => { const kept = …; return kept }}>`, `<Show when={() => { … }}>`, a block text child or primitive value prop) no longer lowers to an empty string on iOS and Android: at the component's JSX level it becomes a computed value, and anywhere it cannot be lowered it is named by a warning.

Every native reader of an accessor (`<WebView src>`, `<Field>` bounds, `<Select options>` included) now names a block it cannot lower, as well as an `async` accessor and a block with a path that returns nothing, and `<WebView>` value props lift like a primitive's. On Android a computed that reads a prop or a plain value binding is remembered keyed on them, so it recomputes when they change.

The chart hosts (`data` and every other accessor attribute) and Flow's `<path d>` (a custom edge's and an inline `<svg>`'s) read accessors through the same helper, `accessorBody`, now exported from `@pyreon/native-compiler/plugin-api`, so a block there is named instead of emitting an empty value in silence. A block arrow passed to a user component's prop that the component declares as a value is named on both targets.
