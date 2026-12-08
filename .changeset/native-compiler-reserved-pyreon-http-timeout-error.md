---
'@pyreon/native-compiler': patch
---

The generated Swift reserved-name list (`src/swift-reserved-names.ts`) now includes the runtime's new types, so a user type with one of these names is renamed in the emitted Swift instead of shadowing the runtime's: `PyreonHttpTimeoutError`, `PyreonTypedNil`, `PyreonSchemaNils`, and the schema encoder's `PyreonSchemaArray`, `PyreonSchemaEncoder`, `PyreonSchemaIndexKey`, `PyreonSchemaKeyed`, `PyreonSchemaObject`, `PyreonSchemaSingle`, `PyreonSchemaSlot`, `PyreonSchemaUnkeyed`. The compiler's Swift and Kotlin runtime stubs mirror the schema runtime's new read helpers (`PyreonTypedNil`, `PyreonSchemaNils`, `pyreonSchemaPresent` / `pyreonSchemaHasValue`, `pyreonSchemaIsNull`, `pyreonSchemaWithoutAbsent`) and its `missing` / `wrongType` errors. An interface property declared `x?: T | null` keeps its optionality in the compiler's type model (it was read as `T | null`); the emitted type is unchanged (`T?`).
