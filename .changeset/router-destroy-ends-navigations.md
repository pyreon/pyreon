---
'@pyreon/router': minor
---

`router.destroy()`, which `RouterProvider` calls when it unmounts, ends the navigations under way: `push()` and `replace()` resolve to `'superseded'`, and neither the route nor the address changes any more. A navigation that waited for another page's run of a shared layout loader and has ended meanwhile does not start a run of its own.
