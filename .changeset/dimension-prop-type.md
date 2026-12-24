---
'@pyreon/rocketstyle': minor
'@pyreon/document-primitives': patch
---

A dimension prop has the type of its dimension, also when the wrapped component has a prop of the same name. `<DocSection direction="row">` is accepted.

In `.attrs((props) => …)`, a prop that has the name of a dimension now has the type of the dimension there too: `props.size` can also be a function that returns the value. Code that used it as a plain string needs a check.

A dimension has a prop only after its values are declared. In `.attrs((props) => …)`, `props.state` needs `.states()` earlier in the chain, and `state={undefined}` does not compile on a component without states.

Only a dimension that declares `multi`, such as `multiple` and `modifier`, takes a list. `state={['on', 'off']}` does not compile any more; at runtime such a list was ignored.
