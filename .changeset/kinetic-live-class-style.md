---
'@pyreon/kinetic': patch
---

A reactive `class` or `style` stays live where kinetic merges its own class or style into it: the initially-hidden render of `kinetic(tag)`, `<Transition>` and stagger/group items, the hidden fallback, the stagger variables and the `kinetic(tag).collapse()` wrapper. An accessor (`class={() => …}`) was dropped there, and a compiled getter kept its first value. The first render now uses the current value, and later changes are applied per class token and per style declaration, so kinetic's own phase classes and styles on the element are not wiped.
