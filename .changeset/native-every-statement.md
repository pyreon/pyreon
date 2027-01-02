---
'@pyreon/native-compiler': minor
'@pyreon/native-runtime-swift': patch
'@pyreon/native-runtime-kotlin': patch
---

Every loop and assignment gives the web's value on iOS and Android: `for` with any start, test and step, labels on every loop, `for…of` with a pattern and over the pairs of a `Map`, `list.entries()` and `Object.entries(record)`, `for…in` over a record, functions declared inside a function, nested patterns and defaults in a pattern (`const { a = 1, b: { c } } = o`, also in a parameter), `x = v` used as a value, `[a, b] = [b, a]`, `**=`, `??=`, `||=`, `&&=`, the bit operators, and `Object.is`. `Object.keys`, `Object.values` and `Object.entries` also take an object that is written out in the function. A loop asks for its limit before each turn, as on the web, unless nothing in the turn can change it. A name belongs to the block that declares it, so two blocks of a function can use one name (`i`) for values of different types. A number that starts at `0` and gets fractions in the loop (`sum += size / 2`) is a fraction in every function of a file, and a `Record` with a written type keeps its keys in order, also when a type of the app has the same names. A `var` of a loop can be read after it, and a `case` without a `break` runs on into the next one.

Upgrade: a statement that has no form on iOS or Android now stops the build and names its line. It gave a warning before and was left out. Write what the message says: most often a function, or a `const` before the statement; an `enum` or a class goes to the top level of the file. `delete record[key]` is one of them: keep the entries in a `Map`, and write `map.delete(key)`.
