---
'@pyreon/kinetic': patch
---

A reactive `class` or `style` stays live where kinetic merges its own class or style into it: the initially-hidden render of `kinetic(tag)`, `<Transition>` and stagger/group items, the hidden fallback, the stagger variables and the `kinetic(tag).collapse()` wrapper. An accessor (`class={() => …}`) was dropped there, and a compiled getter kept its first value. The first render now uses the current value, and later changes are applied per class token and per style declaration, so kinetic's own phase classes and styles on the element are not wiped.

A DOM element that mounts shown is followed the same way, so changing its reactive class mid-leave no longer wipes the leave classes. A class token that both the user and kinetic hold stays on the element while either still holds it, and a style property kinetic has written keeps kinetic's value. The diff code loads on first use, only when a `class` or `style` is a function, so a kinetic surface with static values does not ship it.
