---
'@pyreon/native-compiler': patch
---

A component of your app that has the name of a built-in element stops the native build where a screen uses it, with a message that names it. Before, the build could show the built-in element in place of yours.

Upgrade: give a component of your own another name when it has the name of a built-in element, such as `Heading`, `Stack`, `Tabs` or `Show` (iOS and Android), or `Text`, `Button`, `Spacer`, `Gesture`, `Canvas` or `RouterView` (Android). For example `AppButton`. The compile error names the element.
