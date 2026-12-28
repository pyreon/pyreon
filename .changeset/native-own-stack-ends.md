---
"@pyreon/native-compiler": patch
---

A component that `attrs()` or `rocketstyle()` builds can have the name of the element that it stands for: `const Stack = attrs({ name: 'Stack', component: Element })` compiles for iOS and Android. An `<Element>`, `<Container>` or `<Row>` beside such a component is the package's own element.

A component that is built on itself stops the build with its name, the file and the line. An error about an element names its line and column.

Upgrade: manual — for authors of plugins of the native compiler. What a plugin builds, with `retag` or through `ctx.emit`, is the built-in element, and `retag` has to return one (`<Stack>`). A `retag` to an element that a plugin claims stops the build: use `emit` and hand that element to `ctx.emit`.
