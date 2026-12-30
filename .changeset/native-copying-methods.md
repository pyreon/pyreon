---
'@pyreon/native-compiler': patch
'@pyreon/native-runtime-swift': patch
'@pyreon/native-runtime-kotlin': patch
---

These array and string methods now lower to iOS and Android and give the web's value. Each was refused before, with a warning that told the author to rewrite ordinary code:

- `toReversed()` and `toSorted()` (with or without a comparator)
- `findLastIndex()`, and `find` / `findLast` with a callback that takes the index
- `sort()` with no comparator, which compares the elements as text by UTF-16 code unit, as JavaScript does (`[10, 9, 1, 100]` sorts to `1, 10, 100, 9`). On a local array it sorts the array itself, as a statement and as a value.
- `sort()` and `toSorted()` without a comparator also over booleans, unions of strings, lists, objects and elements that may be `undefined` (last, as on the web) or `null` (the word)
- `toPrecision`
- `m.forEach((value, key) => …)` on a `Map` and `s.forEach(…)` on a `Set`
- a pattern as a callback's parameter: `rows.map(({ id, at: { x } }) => …)`, and over lists whose elements have one type `lists.map(([first, second]) => …)`, `([first, ...others]) => …`; a list pattern over anything else, such as the entries of a `Map`, is refused by name
- `list?.[i]` on a list that may be absent, on iOS
- `padStart` / `padEnd` with a pad of several characters or a pad held in a variable
- `concat` with more than one argument: on an array, each array argument is appended element by element and any other value as one element (an argument whose type does not say which, such as `number | number[]`, is refused by name); on a string, a number, a boolean and a list join as their text, and only an object, a function or a date is refused by name

`padStart` / `padEnd` now go through a runtime helper on both targets. On Android a negative target length used to throw (`padStart(-1)`); it returns the string, as on the web. A fractional length truncates, `NaN` is 0, and `-Infinity` (a `Math.max` over an empty list) pads nothing.

`concat`, `padStart` / `padEnd`, `charAt`, `substring`, `slice` and `localeCompare` keep an optional chain on both targets: `user?.name.padStart(8)` is `undefined` for a missing `user`, and a link after the call still reads through it. Several of these did not build, and Kotlin's `user?.name.charAt(0)` gave `""`.

`[...new Set(xs)]` and an array literal that mixes whole and fractional numbers (`[2.5, 10]`) now have a known element type, so `sort()` and the other array methods work on them.

On iOS, an in-place array call used as a statement condition (`if (xs.reverse().length > 0)`) did not build; it does now.

Kotlin `findLast` no longer raises a false "no Kotlin lowering" warning.

The result of an optional call on a list (`list?.map(…)`, `list?.filter(…)`) has its type, so `(list?.map(f) ?? []).join(',')` builds on iOS.
