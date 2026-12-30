---
"@pyreon/native-compiler": minor
"@pyreon/native-runtime-swift": minor
"@pyreon/native-runtime-kotlin": minor
---

Native: the place that a value or a function is written for gives it its type, as in TypeScript.

- A function without types of its own has those of its place: an argument, a field, a list, a `Record`, a variable, a result. `run((n) => 'x' + n)`, `const format: Format = (n) => 'x' + n`, `{ run: (n) => save(n) }`. A function with fewer parameters fits too: `run(() => 'x')`.
- `&&` and `||` give one of their operands: `props.name || 'Untitled'`, `v || undefined`, `` `${on() && 'open'}` ``, `rows.filter((row) => row.name && row.count)`. They lowered for booleans only.
- `open() && close()` as a statement of a handler or a function runs. So do `||`, `??` and a ternary there.
- A value of several kinds is a type: `type Cell = string | number`, `unknown`, `[1, 'a', true]`, `count() && 'some'`, `n > 2 ? n : 'few'`. It is `Any?` in Swift and in Kotlin, and its text, its truth and `===` are those of the web. It can be the key of a `<For>`.
- The parameter of a primitive's handler has a type: `<Field onChangeText={(v) => name.set(v || 'none')} />`, `<Toggle onChange={(v) => text.set('on: ' + v)} />`. `<Select>`, `<Field>` and `<Tabs>` take a union of texts as their value, and a handler given by its name gets what it takes (`<Tabs value={mode} onChange={save}>`).
- A union of texts is written as a text wherever a text is wanted, and a text as the union: a variable, a field, `{ ...view, label: mode }`, a list and its methods, a `Record`, a `Map`, a `Set`, a whole list (`const names: string[] = modes`), and beside another text (`on ? mode : 'none'`, `mode ?? 'none'`, `[mode, 'none']`). Before, most of these did not build, and a missing one in `on ? mode : 'none'` became the text `undefined`.
- Of two types with the same fields, an object literal is the one that its place names. Before, it was the first.
- A method after `?.` has the type of what it is called on: `names()?.map((name) => name.length)`. So `price?.toString()` and `price?.toFixed(2)` build.
- `const label = function (n: number) { … }` is the function that the arrow is.

Upgrade: none for most apps. Swift or Kotlin that you wrote by hand and that reads a generated type sees `Any?` where the source has a union such as `string | number`, or `unknown`. A generated Swift `struct` with such a field is not `Codable`, and a service that stores it as JSON is named by a warning; give the field one kind.
