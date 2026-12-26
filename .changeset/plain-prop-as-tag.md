---
"@pyreon/compiler": patch
"@pyreon/core": patch
"@pyreon/native-compiler": patch
---

Plain Mode: a prop or state can be a JSX tag. `function Box({ as: Tag = 'div', ...rest }) { return <Tag {...rest} /> }` stopped with `ReferenceError: Tag is not defined`; it now renders the element or component that `as` names, and another one when `as` changes. The same holds for a member (`<ui.Row>` of a prop `ui`), a state (`let View = state.raw(Home)`, `<View />`) and a `derived`. Only the code chooses the tag, never a spread. For Swift and Kotlin, where a tag cannot be chosen at runtime, the compiler says so.

`<Dynamic component={views[tab().kind]}>` keeps what is on the page when `tab` changes and `component` is still the same: an input in it keeps its focus and its text. It was built anew each time.

Upgrade: none
