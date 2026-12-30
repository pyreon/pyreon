---
"@pyreon/native-compiler": minor
"@pyreon/attrs": patch
"@pyreon/charts": patch
"@pyreon/table": patch
---

What an app declares can have a name that Swift, Kotlin or a built-in element has too:

- A component of your own can be a `Heading`, a `Tabs` or a `Text`, on iOS and Android, also beside the built-in element under another name (`import { Text as Label } from '@pyreon/primitives'`). It is `Heading_` in Swift and Kotlin.
- For Android, a type or a constant can have a name of Kotlin or Compose (`interface Text`, `type Color`, `const Icon`), as it can for iOS. It is `Text_` in Kotlin.
- A type can have the name of one of the charts on Android too: `interface Slice` beside a `<PieChart>`.
- An object inside a type gets no name of the platform: `interface Border { stroke: { dashed: boolean } }` has a `BorderStrokeShape`.

A component that reads `props.unit` can also read a constant `unit` of its file, pass on a function `format` beside `props.format`, and use shared state `count` beside `props.count`. Each is what it is on the web, on both platforms, in a callback of `createTableState` too.

A component made by `attrs` can be built on another one that the same file makes with `attrs`, `rocketstyle` or `styled`, on iOS and Android.

A component that another file makes with `attrs`, `rocketstyle` or `styled` stops the build for iOS and Android, with the line of the import and what to write.

On iOS, a copy of an object can take a value from a variable called `c`: `{ ...task, done: c }`.

Upgrade: manual — Swift or Kotlin that you write by hand and that uses one of these components, types or constants needs the new name. The generated file has it in a comment at its top.
