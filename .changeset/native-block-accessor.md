---
'@pyreon/native-compiler': patch
---

A block-bodied accessor (`<For each={() => { const kept = …; return kept }}>`, `<Show when={() => { … }}>`, a block text child or primitive value prop) no longer lowers to an empty string on iOS and Android: at the component's JSX level it becomes a computed value, and anywhere it cannot be lowered it is named by a warning.
