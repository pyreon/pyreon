---
"@pyreon/elements": patch
"@pyreon/ui-core": patch
---

A condition as the child of `Overlay` or `Util` follows its signal. `<Overlay trigger={…}>{loading() ? <Spinner /> : <Menu />}</Overlay>` showed the spinner until it was closed and opened again.

A child of `List` or `Iterator` means the same wherever it stands: alone, in an array or in a fragment, with `itemProps` and `wrapComponent` or without.

- A condition follows its signal there too. In a list with `wrapComponent` or `itemProps`, beside another child, it kept its first value.
- A component that is not made yet is made. `<List>{Row}</List>` and `<List>{[Row, Row]}</List>` called `Row` without props, so it failed when it read one.
- The hooks of a component without parameters run, also when it is the only child.
- The number `0` is shown.

Write `<Panel />` for a component. `{Panel}` without parameters is a function that is read, so the panel is made again when a signal changes that it reads in its setup.

Development builds warn about `<List data={items}>{(item) => …}</List>`, which does not call the function for each item. Pass the function as `component`.

Upgrade: none
