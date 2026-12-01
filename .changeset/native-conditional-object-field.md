---
'@pyreon/native-compiler': patch
---

An object literal with a conditional field (`{ tags: on() ? ['x'] : ['y'] }`, `on() ? ['x'] : []`, `on() ? { a: 1 } : { a: 2 }`) and a typed empty array field (`[] as string[]`) now lower to a struct on iOS and Android instead of a tuple. A conditional whose branches share no type is named by a warning on both targets. A nested object literal in a synthesized struct's field is built as that field's struct on Kotlin too.
