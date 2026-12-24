---
'@pyreon/native-compiler': patch
---

A loop over a list of functions calls them in an iOS and Android app, as on the web: `const all = [save, close]; for (const run of all) run()`. The same goes for `all.forEach((run) => run())`, `map`, `filter`, `some` and `find`, for a list at the top of the file, and for a list that a `computed` or a function returns. It holds for functions declared with `function`, for arrow functions that the component names, and for arrow functions written in the list.

Some forms do not work yet, for example a function that a condition chooses inside the list (`[on ? save : close, close]`), and a list in a `signal` without a type (`signal([save, close])`).
