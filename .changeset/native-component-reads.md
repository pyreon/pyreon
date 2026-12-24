---
'@pyreon/native-compiler': patch
'@pyreon/core': patch
'@pyreon/router': patch
'@pyreon/hooks': patch
---

Plugin API: `ctx.component().reads(body, params)` gives the component values an expression reads besides its own parameters (props, body-level declarations), by the name the author wrote and each with its owner, by scope. A declaration emitter sets `snapshot: true` when Compose reads its binding as a plain value (`useParams()`, `useColorScheme()`), so that a lowering knows it cannot follow it. A lowering that moves a callback out of the component's body uses it to refuse one that would no longer see the component's current values.
