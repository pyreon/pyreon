---
'@pyreon/native-compiler': patch
'@pyreon/native-runtime-swift': patch
'@pyreon/native-runtime-kotlin': patch
---

These array and string methods now lower to iOS and Android and give the web's value. Each was refused before, with a warning that told the author to rewrite ordinary code:

- `toReversed()` and `toSorted()` (with or without a comparator)
- `findLastIndex()`, and `find` / `findLast` with a callback that takes the index
- `sort()` with no comparator, which compares the elements as text by UTF-16 code unit, as JavaScript does (`[10, 9, 1, 100]` sorts to `1, 10, 100, 9`). On a local array it sorts the array itself, as a statement and as a value.
- `padStart` / `padEnd` with a pad of several characters or a pad held in a variable
- `concat` with more than one argument: on an array, each array argument is appended element by element and any other value as one element; on a string, every argument must be a string (another value is still refused by name)

`padStart` / `padEnd` now go through a runtime helper on both targets. On Android a negative target length used to throw (`padStart(-1)`); it returns the string, as on the web. A fractional length truncates, and `NaN` is 0.

On iOS, an in-place array call used as a statement condition (`if (xs.reverse().length > 0)`) did not build; it does now.

Kotlin `findLast` no longer raises a false "no Kotlin lowering" warning.
