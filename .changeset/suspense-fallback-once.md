---
'@pyreon/core': patch
---

A `<Suspense>` fallback that loads something itself, such as a `lazy` spinner, is built once. When the direct child of `<Suspense>` was lazy, the fallback was built twice and one of the two was unmounted. What it loads now waits for the `<Suspense>` around, as it does when the lazy component stands deeper in the content.
