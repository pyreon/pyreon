---
'@pyreon/hooks': patch
'@pyreon/native-compiler': patch
'@pyreon/store': patch
---

An event handler runs on iOS and Android whatever expression names it: a method (`onPress={auth.signOut}`), a member of an object (`onPress={actions.save}`), a name bound to one (`const { signOut } = auth`, `const add = cart.store.add`), a prop with a fallback (`onPress={props.onGo ?? close}`) and a choice (`onPress={isNew ? create : update}`). The generated closure held the function without calling it. A handler chosen by an expression that reads a signal has a warning, because the web makes that choice once, when the component is created.

The parts of a store or a service can be named: `const { store } = useCart()`, `const { items, add } = cart.store`, `const copied = clipboard.copied`, and the same inside a handler. Each name reads the native object where it is used, and a second name for it (`const first = copied`) reads the same. A null check holds: `const user = auth.user` with `if (user !== null) show(user.name)` builds on both, on iOS also when `auth.user` is checked directly. A second check asks again: after `if (auth.user === null) return; await save()` another `if (auth.user === null) return` sees a sign-out, and what follows it reads the user of that moment. After an `await`, ask again before you read: without a second check the read gives the user of the first one. The same holds for a signal. A parameter, a loop variable, a `catch` or a declaration of the same name further in is that one.

A store or a model can call a function of the file that takes no arguments (`const save = () => { note() }`), and a store can give its own action as a value on Android (`run(clear)`); neither built before. What else the setup of a store declares, such as a constant or `const other = useOther()`, has a warning that names it: the native store leaves it out, so what reads it does not build, or reads what the file has under that name. A signal of a store hides a signal of the file with the same name; an action of the store wrote the one of the file.

A function written as a value builds on Android: in an object field, a list, a `Record`, a branch of `? :`, a spread override or a returned value (`{ id: 'name', format: label }`). A function with a default parameter, or with fewer parameters than the type it is given to, still needs an arrow function there (`format: (row) => label(row)`). A local with the name of a function is that local.

A function that returns a function without a stated result type (`function pick() { return add }`) has a warning where it does not build: on iOS always, on Android when it has more than the `return`. State the type: `function pick(): () => void`.

A type that holds a function further down, through another type or a `Record`, no longer claims `Codable` / `@Serializable`, which stopped the build. Such a type that is stored, fetched or parsed as JSON has a warning that names the field.
