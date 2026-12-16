---
'@pyreon/native-compiler': patch
---

A call of a function value keeps its `()` on both targets: a function-typed parameter (`cb()`), an optional callback (`cb?.()`), a loop variable or callback parameter holding a function (`fs.map((f) => f())`), including over an array literal of arrows. It was dropped as if it were a signal read, so a callback never ran on Android and iOS did not build (#5161). A function-typed parameter that the body captures in a closure, stores or passes on is `@escaping` on Swift; one that is only called stays non-escaping.
