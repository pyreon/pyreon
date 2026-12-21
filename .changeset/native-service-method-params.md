---
'@pyreon/native-compiler': minor
'@pyreon/hooks': patch
---

A native plugin service can declare its methods' parameters (`ServiceDescriptor.methodParams`) and the runtime structs they take (`ServiceDescriptor.structs`). The new types `ServiceParam` and `RuntimeStruct` are exported from `@pyreon/native-compiler/plugin-api`. An object literal argument is built as the declared struct, on its own or as what a closure argument returns, with the Swift argument label where the runtime declares one. An argument shape the parameter cannot be built from is named in a warning.

`@pyreon/hooks` declares `usePayments().connect`. `pay.connect(() => ({ purchase, restore }))` now builds on iOS and Android as `connect(register: { PyreonPaymentActions(…) })`. Before, the literal lowered to a tuple and built on neither target (#5105).
