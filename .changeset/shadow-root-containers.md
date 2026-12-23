---
"@pyreon/core": patch
"@pyreon/runtime-dom": patch
---

`mount()`, `hydrateRoot()` and `<Portal target>` work with a shadow root.

- What goes away directly inside it is removed: a `<Show>` that closes, a removed row, the whole page at `unmount()`. It stayed there.
- A click in a `<Portal>` whose target is a shadow root reaches its handler.
- The types accept a `ShadowRoot`.
