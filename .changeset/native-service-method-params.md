---
'@pyreon/native-compiler': minor
'@pyreon/hooks': patch
'@pyreon/store': patch
---

A native plugin service can declare its methods' parameters (`ServiceDescriptor.methodParams`) and the runtime structs they take (`ServiceDescriptor.structs`). The new types `ServiceParam` and `RuntimeStruct` are exported from `@pyreon/native-compiler/plugin-api`.

- **Object literals.** An object literal argument is built as the declared struct. This covers the literal on its own, what a closure argument returns, and a `const` passed in its place. Typed bindings work too: an annotated `const x: Struct = { … }`, an un-annotated `const` holding an object literal, and a component function whose result is that literal.
- **Evaluation order.** The literal's values run in the order written, as on the web:
  - Kotlin passes named arguments in that order;
  - Swift binds effectful values first when the initialiser order would move them.
- **Numbers.** A whole number passed for a `Double` parameter is a `Double` on both targets, so Kotlin no longer gets a `Long`. A fractional number for an integer parameter is a compile error.
- **Handlers.** A handler may be a module function or a store action (`purchase: cart.store.buy`), and may take fewer parameters than it is given (`() => …`). Each is passed as a closure with every declared parameter.
- **Other errors.** An argument shape that cannot be built is a compile error that names the call (#5306): a wrong argument count, a spread, an unknown or missing field, the method read as a value, or a method called on a fresh hook result.

Method shorthand (`{ purchase(p) { … } }`) and function expressions (`function (p) { … }`) that use neither `this` nor `arguments` now lower to closures everywhere, where they used to be dropped with a warning. A getter or setter in an object literal is named in a warning and left out.

`@pyreon/hooks` declares `usePayments().connect`. `pay.connect(() => ({ purchase, restore }))` now builds on iOS and Android as `connect(register: { PyreonPaymentActions(…) })`. Before, the literal lowered to a tuple and built on neither target (#5105). A handler that waits on a Promise does not build natively yet (#5487); the `usePayments` example now says so.

The Swift stubs of a plugin (`StubAugmentation.swift`) may use `@Observable`: their file gets its own `import Observation`, which Linux needs. When the toolchain has no Observation module, such a check is skipped, or fails if validation is required.
