---
"@pyreon/core": patch
"@pyreon/elements": patch
"@pyreon/runtime-dom": patch
"@pyreon/solid-compat": patch
"@pyreon/svelte-compat": patch
"@pyreon/ui-core": patch
"@pyreon/vue-compat": patch
---

A condition as the child of `Overlay` or `Util` follows its signal. `<Overlay trigger={…}>{loading() ? <Spinner /> : <Menu />}</Overlay>` showed the spinner until it was closed and opened again.

A child of `List` or `Iterator` means the same wherever it stands: alone, in an array or in a fragment, with `itemProps` and `wrapComponent` or without.

- A condition follows its signal there too. In a list with `wrapComponent` or `itemProps`, beside another child, it kept its first value.
- A component that is not made yet is made. `<List>{Row}</List>` and `<List>{[Row, Row]}</List>` called `Row` without props, so it failed when it read one.
- The hooks of a component without parameters run, also when it is the only child.
- The number `0` is shown.

In an app that is written for React, Preact, Vue or Solid, a component without parameters as the child of `List`, `Util` or `Overlay` has its hooks and keeps its state: `<List>{Panel}</List>` failed with "Hook called outside of a component render" in React. `A` and `B` of `{flag ? A : B}` each have a state of their own. An element of React or Preact in `Util` or `Overlay` keeps its own names for props and events: `onChange` runs with each key again.

Write `<Panel />` for a component. `{Panel}` without parameters is a function that is read, so the panel is made again when a signal changes that it reads in its setup. Its effects and `onCleanup` callbacks of the time before end then.

Development builds warn about `<List data={items}>{(item) => …}</List>`, which does not call the function for each item. Pass the function as `component`.

Upgrade: manual — only for a component in a list with `itemProps` whose one parameter has a default value or takes the rest, as in `<List itemProps={…}>{[Item]}</List>` with `const Item = (props = {}) => …`. JavaScript counts no parameter there, so it is read as a value and gets no props. Remove the default, give it a `displayName`, or pass it as `component` with `data`.
