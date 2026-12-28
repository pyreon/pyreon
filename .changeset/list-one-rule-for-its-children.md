---
"@pyreon/elements": patch
"@pyreon/ui-core": patch
---

A child of `List` or `Iterator` means the same wherever it stands: alone, in an array or in a fragment, with `itemProps` and `wrapComponent` or without.

- A component that is not made yet is made. `<List>{Row}</List>` and `<List>{[Row, Row]}</List>` called `Row` without props, so it failed when it read one.
- A condition such as `{open() ? <A /> : <B />}` follows its signal. In a list with `wrapComponent` or `itemProps`, beside another child, it kept its first value.
- The hooks of a component without parameters run, also when it is the only child.
- The number `0` is shown.

`Util` and `Overlay` follow such a condition too: `<Overlay trigger={…}>{loading() ? <Spinner /> : <Menu />}</Overlay>` showed the spinner until it was closed and opened again.

Development builds warn about `<List data={items}>{(item) => …}</List>`, which does not call the function for each item. Pass the function as `component`.

Upgrade: none
