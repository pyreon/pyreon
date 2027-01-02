---
"@pyreon/native-compiler": minor
"@pyreon/store": patch
"@pyreon/state-tree": patch
"@pyreon/native-runtime-swift": minor
"@pyreon/native-runtime-kotlin": minor
---

Native: the place that a value or a function is written for gives it its type, as in TypeScript.

- A function without types of its own has those of its place: an argument, a field, a list, a `Record`, a variable, a result. `run((n) => 'x' + n)`, `const format: Format = (n) => 'x' + n`, `{ run: (n) => save(n) }`. A function with fewer parameters fits too: `run(() => 'x')`. A parameter that is a function is called: `wrap={(make) => make()}` lost the call. Where nothing says what `make` is, the call stays and a warning asks for a type.
- `&&` and `||` give one of their operands: `props.name || 'Untitled'`, `v || undefined`, `` `${on() && 'open'}` ``, `rows.filter((row) => row.name && row.count)`. They lowered for booleans only. A union of texts with an empty one (`'' | 'asc' | 'desc'`) is falsy when it is empty, also in `if (order && count)`.
- A condition of several tests gives the code behind it all that they found: `if (a && b) return a + b`, `if (!user() || !team()) return <Empty />`, `{user() && team() && <Text>{user().name + team().name}</Text>}`.
- `open() && close()` as a statement of a handler or a function runs. So do `||`, `??` and a ternary there.
- A value of several kinds is a type: `type Cell = string | number`, `unknown`, `[1, 'a', true]`, `count() && 'some'`, `n > 2 ? n : 'few'`. It is `Any?` in Swift and in Kotlin, and its text, its truth and `===` are those of the web. It can be the key of a `<For>`. A union of texts beside another type is a text there: with `const v: Mode | number = 'grid'`, `v === 'grid'` was false on Android and `${v}` was `Optional("grid")` on iOS. A `null` that goes to an `unknown` is named by a warning, because natively it reads as `undefined`.
- The parameter of a primitive's handler has a type: `<Field onChangeText={(v) => name.set(v || 'none')} />`, `<Toggle onChange={(v) => text.set('on: ' + v)} />`. `<Select>`, `<Field>` and `<Tabs>` take a union of texts as their value, and a handler given by its name gets what it takes (`<Tabs value={mode} onChange={save}>`). On Android `<Tabs>` builds when a text of the union has no tab.
- A union of texts is written as a text wherever a text is wanted, and a text as the union: a variable, a field, `{ ...view, label: mode }`, a list and its methods, a `Record`, a `Map`, a `Set`, a whole list (`const names: string[] = modes`), and beside another text (`on ? mode : 'none'`, `mode ?? 'none'`, `[mode, 'none']`). Before, most of these did not build, and a missing one in `on ? mode : 'none'` became the text `undefined`.
- Of two types with the same fields, an object literal is the one that its place names. Before, it was the first. The place can be further away: `const t = { id: 1, name: 'a' }; return t`, a signal, a list, a constant of the file, the result of a function, or a field of one of these (`made(1).lead`). `{ … } as Team` and `{ … } satisfies Team` name it too. Where two places name different types for one object, the build stops and says what to write. Where no place names one, it is a type whose fields have the types of the values, as before.
- All of this holds in a `defineStore` and in a `model` too, for what a component writes into a store (`store.mode.set(isOpen() ? 'grid' : 'list')`), and for a type that another file declares: `show('grid')` for a function of another file whose union comes from a third one did not build.
- A function in a `defineStore` or a `model` that reads one of its members can be given to a function, to `setTimeout`, or held in a constant: `setTimeout(() => n.set(3), 10)` in a store did not build for iOS.
- `computed<Team>(…)` and `computed<Mode>(…)` give their type to the value, and `signal<Team | null>({ … })` can become `null` on Android.
- `update` writes a value of the signal's type, as `set` does: `mode.update((m) => (m === 'grid' ? 'list' : 'grid'))` for a union of texts did not build. `mode.update(() => 'grid')`, without a parameter, works too.
- A method after `?.` has the type of what it is called on: `names()?.map((name) => name.length)`. So `price?.toString()` and `price?.toFixed(2)` build.
- `const label = function (n: number) { … }` is the function that the arrow is, in a component too.
- A function with a parameter, `void` and no braces is part of the build: `const put = (v: number): void => count.set(v)`.
- The list that a call starts from keeps its own type: in `show(['a', 'b'].map((text) => modeOf(text)))` the texts were written as words of the union that `show` takes.
- A list of words in a component has its type: `const modes: Mode[] = ['grid', 'list']` there did not build for iOS.

Upgrade: manual — nothing changes for an app whose types all have different fields. Where two types have the same fields and one object goes to places of both, a build for iOS or Android stops at the object and asks for its type: write it (`const home: Place = { id: 1, name: 'Home' }`), and give the places of the other type an object of their own. Swift or Kotlin that you wrote by hand and that reads a generated type sees `Any?` where the source has a union such as `string | number`, or `unknown`. A generated Swift `struct` with such a field is not `Codable`, and a service that stores it as JSON is named by a warning; give the field one kind.
