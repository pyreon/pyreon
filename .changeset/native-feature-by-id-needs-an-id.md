---
'@pyreon/feature': patch
---

Native: `useById(() => props.id)` with an id that may be `undefined` or `null` is a compile error on iOS and Android, where it was a warning and the build failed later. Render the component that calls it only once the id exists, and pass it an id that is always set.
