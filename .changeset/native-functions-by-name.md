---
"@pyreon/native-compiler": patch
"@pyreon/flow": patch
"@pyreon/rx": patch
---

Native: a function that is given by its name is called, as on the web.

- In a list, also when a condition chooses it (`[on() ? save : close, close]`), when an entry may be `null`, and when the functions are arrows at the top of the file.
- In a signal: `signal(save)` and `action()()`, also with a result (`signal(label)`), behind a condition and as an arrow; `signal([save, close])`. iOS needs the type of a function that takes an object without a named type, and the build says so.
- In a field: `const rows = [{ run: save }]` without a declared type.
- Given back by a function: `const pick = () => save` needs no written type on iOS when `save` is a function of the file.
- Given to a method of a list: `names.forEach(cart.store.buy)` on Android, and `names.map(label)` where `label` also takes the position.
- Given to a flow: `<MiniMap nodeColor={color} />`, `flow.onNodeClick(open)`, `flow.nodes().filter(isOpen)`, with a parameter that is a `FlowNode`, that has only the fields it reads, or that has no type. An arrow at the top of the file is one too.

A function may also take less than it is given, wherever it stands: `names.map(() => 0)`, `names.reduce((all) => all + '!', '')`, `Array.from({ length: 3 }, () => 'x')`, `<Row onPick={() => close()} />` where `onPick` gives an id, `const label: (name: string) => string = () => 'x'`. iOS did not build any of them, Android not those that are given two values. On Android `<Label render={() => { const r = n(); return r + '!' }} />` keeps its body.

A list that holds functions and other values (`[save, 3]`) is a compile error in a native build that names the line; keep the functions in a list of their own. So is a `Set` of functions on iOS. Neither could be called before.
