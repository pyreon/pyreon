---
"@pyreon/lathe": minor
"@pyreon/validate": patch
"@pyreon/native-compiler": patch
---

Lathe: an operation with a type that iOS and Android have no counterpart for stays on the web, and the other operations of its tag reach native. Before, one such field stopped the whole file, and with it the app.

- What has no counterpart: free-form JSON, an object without fields, a value of several types (`oneOf` / `anyOf` of different shapes, an `enum` of texts and numbers), a field that is always `null`, and a model inside itself by value. Through a list or a map a model may lead back to itself.
- In an answer and a body, an `enum` of numbers with a fraction (`0.5 | 1`) and a value that is an integer or a number are a `Double`. Before, a fraction in the answer could not be read.
- A boolean in the path is a prop.
- The top of the `.native.tsx` file lists what is not in it. `lathe generate` names the place (`Order.meta`) under "native reach", and `--json` has it as `noNativeType`. `--strict-native` fails for it, unless `operations.<id>.hook` is `false`.
- A field that only the native schema leaves out or checks differently (a map of lists, a list with `null` in it) no longer makes the file `partial`. The report names such fields once, in the line `schema`. An answer has them in full.
- A `.native.tsx` file that has only endpoints is no longer reported as broken.
- The note `native-free-form-json` is gone. The reason of the operation says the same.
- `@pyreon/validate`: `s` in the `response` of an endpoint no longer warns that it has no native code. Nothing of it is left on the device.
- `@pyreon/native-compiler`: a type imported from a file that exports nothing by its name stops the build, with the name of the type and the file.

Upgrade: manual — if your app imports such an operation or model from a `.native.tsx` file, import it from the web files that Lathe writes next to it (`endpoints/`, `queries/`, `schemas/`), in code for the web. For iOS and Android give the value another type with `patches` and run `lathe generate` again.
