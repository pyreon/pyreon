---
"@pyreon/kinetic": patch
"@pyreon/runtime-dom": patch
---

An animated element that the server sent hidden and that is open from its first render in the browser is visible. With a `show` the server cannot know (a stored value, a media query), a preset such as `fade` stayed at `opacity: 0`, and a `leaveTo` class stayed on the element, until it was closed and opened again. An open `.collapse()` kept `overflow: hidden` and cut off what reaches out of it. It applies to `kinetic(tag)`, `<Transition>` and `<Stagger>`. The class and style of your own stay as they are.

A `.collapse()` that was closed and opened again has your own `overflow` and `transition` back. Both were gone after the first time.
