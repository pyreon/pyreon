---
'@pyreon/native-compiler': patch
---

Plugin API: `ctx.component().reads(body, params)` gives the component values an expression reads besides its own parameters (props, body-level declarations), each with its owner, by scope. A lowering that moves a callback out of the component's body uses it to refuse one that would no longer see the component's current values.
