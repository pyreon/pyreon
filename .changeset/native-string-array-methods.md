---
'@pyreon/native-compiler': patch
'@pyreon/native-runtime-swift': patch
'@pyreon/native-runtime-kotlin': patch
---

On iOS and Android, more array and string methods now compile and give the web's result (#5291). Each used to be emitted under its web name, so the native build failed:

- `splice`, `fill(value, start, end)` and `copyWithin` change a local array (or an array field of a local) in place; `splice` gives the removed elements
- `toSpliced`, `with` and `reduceRight`
- on a string: `at`, `codePointAt`, `substr`, `normalize`, `toLocaleLowerCase` / `toLocaleUpperCase`, and `lastIndexOf` on iOS

A method that is written another way in Swift and Kotlin (`toSorted`, `with`, `normalize`, `toPrecision` and the like) is so only on a value whose type is known. On any other value the call stays as it is and the build names it. A function of your own type with such a name (`tools.normalize('a')`) is called as yours.

`'abc'.lastIndexOf('')` on Android now answers 3, as the web does (it answered 2). `xs.with(i, v)` with an index out of range returns an unchanged copy natively, where the web throws a `RangeError`.
