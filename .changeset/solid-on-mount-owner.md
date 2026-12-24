---
'@pyreon/solid-compat': patch
---

What `onMount` starts ends with the component, as in Solid: an `onCleanup` inside it runs when the component is removed, a function it returns too, and the effects and memos made in it stop.
