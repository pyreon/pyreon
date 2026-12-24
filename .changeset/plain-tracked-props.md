---
"@pyreon/compiler": patch
"@pyreon/native-compiler": patch
---

Plain Mode: `effect` and `derived` can read a destructured prop under a condition. `function Panel({ open, title }) { effect(() => { if (open) log(title) }) }` stopped with `ReferenceError: title is not defined`; it now runs, and runs again when `title` changes, like it does for state. The same holds for `derived(open ? title : 'closed')`, a read after an early return or an `await`, and renamed, nested and defaulted props. A read that fails while its condition does not hold (`{ user, name = user.name }`, `if (user) log(name)`) no longer stops the effect. An object in a prop is followed as a whole there: after an `await`, or behind a condition that did not hold in the last run, read `cart.count` before it if the effect should follow that key.

For iOS and Android, an effect with a read under a condition no longer gets a stray `""` line and a warning about `void`.
