---
'@pyreon/solid-compat': patch
---

A memo, an effect, a resource, a selector, `children()` and `<Index>` follow the props of their component when its parent renders again, also through `splitProps()` and `mergeProps()`. They kept the values of the first render. Only what read a changed prop runs again.
