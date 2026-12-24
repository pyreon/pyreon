---
'@pyreon/styler': patch
---

`sheet.clearAll()` keeps what is written into the stylesheet only once:

- the order of the layers: a component that rendered after the call could get its base style instead of its theme
- `keyframes`: an animation stopped, and no new one started
- the variables of `mode()` pairs: with `cssVariables` on, a value from `mode(light, dark)` had no colour
- the rules of collapsed components

A static `createGlobalStyle` is still removed, and comes back when its module runs again. Its old version would go on styling the page.

On the server, `sheet.injectRules()` with a key from before a `reset()`, `clearCache()` or `clearAll()` adds the rules again.
