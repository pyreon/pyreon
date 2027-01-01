---
'@pyreon/native-compiler': patch
'@pyreon/native-runtime-swift': patch
'@pyreon/native-runtime-kotlin': patch
---

On iOS and Android, more array and string methods compile and give the web's result (#5291):

- `splice`, `fill(value, start, end)` and `copyWithin` change a local array (or an array field of a local) in place; `splice` gives the removed elements
- `toSpliced`, `with` and `reduceRight`
- on a string: `at`, `codePointAt`, `substr`, `normalize`, `toLocaleLowerCase` / `toLocaleUpperCase`, and `lastIndexOf` on iOS

A method that is written another way in Swift and Kotlin (`toSorted`, `with`, `normalize`, `toPrecision` and the like) is so only on a value whose type is known. On any other value the call stays as it is and the build names it. A method that a type of your own declares (`tools.normalize('a')`) is called as it is written.

`reduce` and `reduceRight` with a callback that takes the index are refused by name.

`'abc'.lastIndexOf('')` on Android answers 3, as the web does. `xs.with(i, v)` with an index out of range returns an unchanged copy natively, where the web throws a `RangeError`.
