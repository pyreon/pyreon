---
'@pyreon/lathe': minor
'@pyreon/config': minor
'@pyreon/mcp': patch
---

Lathe's multiplatform output: four fixes and one new option.

**Breaking for the `swift` / `kotlin` model plugins (#4943).** A model is named by the native rule from its SPEC name, not from TypeScript's. A model that TypeScript suffixes with `_` used to keep that `_` in `Models.swift` / `Models.kt`; now `Any`, `Array`, `Boolean`, `Date`, `Error`, `Map`, `Number`, `Object`, `Set` and `String` are `<Name>Model` (`Error_` → `ErrorModel`), and the names only TypeScript reserves keep the spec's spelling: `BigInt`, `Blob`, `File`, `FormData`, `Function`, `Headers`, `Infer`, `Math`, `NonNullable`, `Partial`, `Promise`, `Readonly`, `ReadonlyArray`, `Record`, `Request`, `Required`, `Response`, `Schema`, `Symbol` (`Record_` → `Record`). The inline types named after such a model follow it (`Error_Status` → `ErrorModelStatus`). Upgrade: regenerate, then rename those types where your Swift / Kotlin code uses them. The JSON and the TypeScript client (`Error_` there) are unchanged.

**Breaking only for names over 96 characters (#4974).** A component, operation or inline type whose native name would be longer than 96 characters is shortened to 96 with a digest of the whole name, in the `swift` / `kotlin` plugins and in the `.native.tsx` modules (models, `<Op>Data` / `<Op>Mutation` / `<Op>Stream`, `<Op>Body` / `<Op>Result` / `<Op>Event`). `kotlinc` could not write those class files, so no such project built on Android before.

**Native modules (`target: 'multiplatform'`):**

- `<Op>Data`, `<Op>Mutation` and `<Op>Stream` are typed `(props) => VNodeChild` with `children` returning `VNodeChild`, so `<ListItemsData>{(data) => …}</ListItemsData>` typechecks; drop any `@ts-expect-error` you added. A `children` that returned something other than a renderable value is now a type error. The lowered Swift and Kotlin are byte-identical (#4952).
- A read whose response is an inline object names it once, `export type <Op>Response = { … }` (a new export). Written twice, the native compiler matched the two positions to different same-shape structs when a mutation in the module had a body and result of that shape, and the module compiled on neither platform.
- New `nativeAuth: { bearer: { from, store, token } }`: every native module's client is written `createHttp({ …, use: [bearer(() => useAuth().store.token())] })`, importing the app's `@pyreon/store` store from `from` (a path relative to the project root), which `@pyreon/http`'s native plugin lowers; `lathe generate` verifies the modules compiled WITH that store. Under `nativeAuth` a streaming operation stays web-only, named in the reach report (the native stream runtime does not apply client middleware). Without the option nothing changes. `@pyreon/config`'s `LatheSection` gains the same key (#4952).
- A `oneOf` / `anyOf` of different shapes in a model or operation a native module declares (an inline discriminated union included) is now a `native-union` note, and both it and free-form JSON (`native-free-form-json`) are counted by the verifier as "does NOT compile": the module's verdict is `broken` and `--strict-native` fails, with or without `swiftc` / `kotlinc` installed. Before, PMTC lowered them to `Any` with no warning, so on a machine without a toolchain such a module was reported `lowers`. A project that used `--strict-native` with such a field (which never built natively) now fails there (#4974).
- `verifyNative` takes a fourth argument, `{ gaps, project }` (`GenerateResult.nativeGaps`, and the app files the modules import); `GenerateResult` has the new `nativeGaps` field.

**Every target:**

- `filters` keeps the models an included operation's ERROR responses and stream event reference: a filtered client imported an `Error_` that `schemas.ts` did not export, and did not typecheck (#4952). `naming.model` now renames those references too (it left an error body naming the old model), and `operationTypes` (exported from `@pyreon/lathe/core`) now lists error bodies and the stream event.

`@pyreon/mcp`'s API reference for lathe is regenerated from the manifest (`verifyNative`'s new argument, `nativeAuth`).
