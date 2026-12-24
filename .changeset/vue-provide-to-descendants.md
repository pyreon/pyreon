---
'@pyreon/vue-compat': patch
---

- `provide()` reaches only what is below the component. A sibling, a second app on the page or a component that rendered again could get the value that was provided last anywhere on the page.
- `inject()` in the component that provides the same key asks its parents, as in Vue, so a component that counts its level keeps it when it renders again. It also finds what `setup()` finds in `onUnmounted`.
- `provide(key, undefined)` is a value: `inject(key, fallback)` returns `undefined` for it, not the fallback.
