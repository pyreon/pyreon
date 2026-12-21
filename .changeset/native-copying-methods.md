---
'@pyreon/native-compiler': patch
---

These array and string methods now lower to iOS and Android and give the web's value. Each was refused before, with a warning that told the author to rewrite ordinary code:

- `toReversed()` and `toSorted()` (with or without a comparator)
- `findLastIndex()`
- `sort()` with no comparator, which compares the elements as text by UTF-16 code unit, as JavaScript does (`[10, 9, 1, 100]` sorts to `1, 10, 100, 9`)
- `padStart` / `padEnd` with a pad of several characters or a pad held in a variable
- `concat` with more than one argument, on strings and arrays

Kotlin `findLast` no longer raises a false "no Kotlin lowering" warning.
