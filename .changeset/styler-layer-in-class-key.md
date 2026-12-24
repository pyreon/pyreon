---
'@pyreon/styler': patch
---

The same CSS text in different layers has its own class and its own rule for each layer (#5413). Components with equal CSS and a different `layer` shared one class, and the one that rendered first decided the layer for all of them: a component without a layer could end up in one, and the other way round. This holds for `styled(tag, { layer })`, `sheet.insert(css, layer)` and `createSheet({ layer })`, on the server and on the client.

A component also keeps its class when the component around it has the same CSS for a while, for example in one state: the shared class was removed from the element when that state ended.

The generated class names of components in a layer change with this release, those of `@pyreon/elements`, `@pyreon/coolgrid` and `@pyreon/rocketstyle` included. Do not put a generated `pyr-…` name into your own CSS or a test.

`sheet.getClassName(css, layer?)` and `sheet.prepare(css, layer?)` take the layer too and return what `sheet.insert(css, layer)` uses.
