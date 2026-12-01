---
'@pyreon/native-compiler': patch
---

A block-bodied accessor (`<For each={() => { const kept = …; return kept }}>`, `<Show when={() => { … }}>`, a block text child or primitive value prop) no longer lowers to an empty string on iOS and Android: at the component's JSX level it becomes a computed value, and anywhere it cannot be lowered it is named by a warning.

Every native reader of an accessor (`<WebView src>`, `<Field>` bounds, `<Select options>` included) now names a block it cannot lower, as well as an `async` accessor and a block with a path that returns nothing, and `<WebView>` value props lift like a primitive's. On Android a computed that reads a prop or a plain value binding is remembered keyed on them, so it recomputes when they change.
