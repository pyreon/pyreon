---
'@pyreon/runtime-dom': patch
---

In a React or Preact app, a component can give a field its `value` as a function, as `<Field value={name}>` of `@pyreon/primitives` does. The field shows the value of the last render on the same element, and a render leaves the cursor and the text alone when the field shows the value already.
