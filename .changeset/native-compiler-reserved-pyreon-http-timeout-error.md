---
'@pyreon/native-compiler': patch
---

The generated Swift reserved-name list (`src/swift-reserved-names.ts`) now includes the runtime's new `PyreonHttpTimeoutError`, so a user identifier with that name is renamed in the emitted Swift instead of shadowing the runtime type. The compiler's Swift and Kotlin runtime stubs mirror the schema runtime's new read helpers (`PyreonTypedNil`, `pyreonSchemaPresent` / `pyreonSchemaHasValue`, `pyreonSchemaIsNull`) and its `missing` / `wrongType` errors.
