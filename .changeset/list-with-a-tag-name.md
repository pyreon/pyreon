---
'@pyreon/elements': patch
---

`List` and `Iterator` with a tag name as `component` make one element per item: `<List data={['Tea', 'Coffee']} component="li" />` renders `<li>Tea</li><li>Coffee</li>`. The name was printed as text. The fields of an object are its attributes, and `children` is its content (#5463).

A tag name is written in the code, a text in the data stays data. An item can still bring a component of its own in its field `component`; a text there is a field like the others, and the component of the list gets it as a prop. With a tag name, `innerHTML`, `dangerouslySetInnerHTML` and `srcdoc` come from `itemProps`, not from an item.

An app that imports only `Portal`, `Element`, `Text` or `Overlay` from this package no longer bundles the code of `List` and `Iterator`.

Upgrade: none
