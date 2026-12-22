---
'@pyreon/native-compiler': minor
'@pyreon/hooks': patch
---

A native plugin service can declare its methods' parameters (`ServiceDescriptor.methodParams`) and the runtime structs they take (`ServiceDescriptor.structs`). The new types `ServiceParam` and `RuntimeStruct` are exported from `@pyreon/native-compiler/plugin-api`.

- **Object literals.** An object literal argument is built as the declared struct. This covers the literal on its own, what a closure argument returns, and a `const` passed in its place. Typed bindings work too: an annotated `const x: Struct = { … }`, an un-annotated `const` holding an object literal, and a component function whose result is that literal.
- **Evaluation order.** The literal's values run in the order written, as on the web:
  - Kotlin passes named arguments in that order;
  - Swift binds effectful values first when the initialiser order would move them.
- **Numbers.** A whole number passed for a `Double` parameter is a `Double` on both targets, so Kotlin no longer gets a `Long`. A fractional number for an integer parameter is a compile error.
- **Other errors.** An argument shape that cannot be built is a compile error that names the call (#5306): a wrong argument count, a spread, an unknown or missing field, the method read as a value, or a method called on a fresh hook result.

Method shorthand (`{ purchase(p) { … } }`) and function expressions (`function (p) { … }`) that use neither `this` nor `arguments` now lower to closures everywhere, where they used to be dropped with a warning.

`@pyreon/hooks` declares `usePayments().connect`. `pay.connect(() => ({ purchase, restore }))` now builds on iOS and Android as `connect(register: { PyreonPaymentActions(…) })`. Before, the literal lowered to a tuple and built on neither target (#5105). A handler that waits on a Promise does not build natively yet (#5336); the `usePayments` example now says so.
