---
'@pyreon/native-compiler': minor
---

Every loop and assignment gives the web's value on iOS and Android: `for` with any start, test and step, labels on every loop, `for…of` with a pattern and over the pairs of a `Map`, `list.entries()` and `Object.entries(record)`, `for…in` over a record, functions declared inside a function, nested patterns in a function body, `x = v` used as a value, `[a, b] = [b, a]`, `**=`, `??=`, `||=`, `&&=`, the bit operators, and `Object.is`. `Object.keys`, `Object.values` and `Object.entries` also take an object that is written out in the function. A count loop whose body changes the length of the list asks for the length before each turn, as on the web.

Upgrade: a statement that has no form on iOS or Android now stops the build and names its line. It gave a warning before and was left out. Write what the message says: most often a function, or a `const` before the statement. `delete record[key]` is one of them: keep the entries in a `Map`, and write `map.delete(key)`.
