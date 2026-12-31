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
- A type can be read through its file: `import type * as models from './models'`, then `models.Row`, also where another file passes `models` on, and `import('./models').Row`.
- A constant of a `.tsx` file can have the name of a type in the files that import it too: `export const Mode = 'dark'` beside `export type Mode`. The constant is `ModeValue` in native code. A constant of a `.ts` file has no native code, as before: the build stops where one is read, and says to move it.
- A type can have a name that Swift or Kotlin cannot: `type Mode$ = 'a' | 'b'`, `interface open`, `type val`.

A type keeps your name where it can. `Mode$` is `Mode_`. A type gets the name of its file at the end where a component, a function or another type has its name (`Props_Card`), or where a file that uses it has its name for something else: `import { Row } from '@pyreon/coolgrid'` beside `import type { Row as Entry } from './models'` makes it `Row_models`. The other name can also come from a file in between (`export type { Row as Entry } from './models'`); where that file has an `export *` of a package too, whose names the build does not know, the type always gets the name of its file. Where the type is declared in a `.tsx` file, the code generated for that file says so in a comment at its top.

On iOS, state of a module that has a name of the platform or a word of the language (`const open = signal(true)`) has one name in its class and in every read.

Upgrade: manual — Swift or Kotlin that you write by hand and that uses such a type needs the new name. A plugin for the native compiler has no `items[type].bindings`, `exprs[type].rename` and `decls[type].rename` any more: it reads each constant under its native name.
