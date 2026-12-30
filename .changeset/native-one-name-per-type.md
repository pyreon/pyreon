---
"@pyreon/native-compiler": minor
"@pyreon/native-cli": patch
"@pyreon/feature": patch
"@pyreon/form": patch
"@pyreon/validate": patch
"@pyreon/validation": patch
---

Each type of an app has one name in Swift and Kotlin, whatever the files call it:

- Two files can each have their own `interface Props` or `type Row`.
- A type can have the name of a component (`interface Card` beside `function Card`).
- A type can be imported or passed on under another name: `import type { Item as Row } from './models'`, `export { type Item as Row } from './models'`, enums as well. It can be the default of its file: `export default interface Row { … }`, and `import Entry from './row'` elsewhere.
- A type can be read through its file: `import type * as models from './models'`, then `models.Row`.
- A constant can have the name of a type in every file that imports it: after `export const Book = s.object({ … })` beside `export type Book`, another file can call `Book.parse(input)`. The constant is `BookValue` in native code, as before.
- A type can have a name that Swift or Kotlin cannot: `type Mode$ = 'a' | 'b'`, `interface open`, `type val`.

A type keeps your name where it can. `Mode$` is `Mode_`, and a type whose name something else in the app has gets the name of its file at the end: `Props_Card`. The generated file says so in a comment at its top.

On iOS, state of a module that has a name of the platform or a word of the language (`const open = signal(true)`) has one name in its class and in every read.

Upgrade: manual — Swift or Kotlin that you write by hand and that uses such a type needs the new name. A plugin for the native compiler has no `items[type].bindings`, `exprs[type].rename` and `decls[type].rename` any more: it reads each constant under its native name.
