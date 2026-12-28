---
'@pyreon/native-compiler': patch
---

A component that `attrs()` or `rocketstyle()` builds can have the name of the element that it stands for: `const Stack = attrs({ name: 'Stack', component: Element })` compiles for iOS and Android. The build stopped with "Maximum call stack size exceeded" and no name, or did not end under Bun. An `<Element>`, `<Container>` or `<Row>` beside such a component is still the package's own element.

A component that is built on itself, and a plugin whose `retag` returns an element that a plugin claims again, stop the build with the element, the file, the line and the reason. `retag` returns a built-in element, which nothing claims again.

An error about an element names its line and column.
