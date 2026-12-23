---
'@pyreon/core': patch
---

The README examples pass props on in the form that keeps them live: the spread is last, and the children stand between the tags. All examples compile: `cx()` gets its classes as one array, `Portal` has a `target`, and `Defer` names what it waits for. The reference of `onMount` says when to focus and measure: one microtask later, because the parent may not have put the element into the page yet.
