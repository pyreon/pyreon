---
'@pyreon/native-compiler': patch
---

A function that gives a value on some paths only works natively as on the web: `if (n > 0) return null; return 'text'`, a bare `return;` beside `return 'text'`, and a function that ends without a `return` have an optional result, and `return save()` where `save` gives nothing runs the call and returns. This holds for a file's functions, `const` arrows, functions inside a component, store actions and callbacks. In `filter`, `find`, `some` and the like, a path without a value says no. On Android a callback of several statements with an early `return` keeps its body when its types are not written; the build left it out with a warning before.

Where the compiler cannot read the result type (`import type { Maybe } from …` of a file it does not see), it leaves the end of the function as it is, and the build names a function that has no `return` on some path. A callback of `map` that gives a value on some paths stops the build when the type of the list or of the value is not known, or when the value is a view, and the message says what to write; on Android the list would hold something else than `undefined`.
