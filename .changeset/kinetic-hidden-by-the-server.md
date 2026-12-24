---
"@pyreon/kinetic": patch
"@pyreon/runtime-dom": patch
---

An animated element that the server sent hidden and that is open from its first render in the browser is visible. With a `show` the server cannot know (a stored value, a media query), a preset such as `fade` stayed at `opacity: 0`, and a `leaveTo` class stayed on the element, until it was closed and opened again. It applies to `kinetic(tag)`, `<Transition>` and `<Stagger>`. A class or style you give the element yourself stays.
