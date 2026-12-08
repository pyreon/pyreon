---
'@pyreon/native-compiler': patch
'@pyreon/form': patch
---

The generated Swift reserved-name list (`src/swift-reserved-names.ts`) now includes the runtime's new types, so a user type with one of these names is renamed in the emitted Swift instead of shadowing the runtime's: `PyreonHttpTimeoutError`, `PyreonTypedNil`, `PyreonUndefined`, `PyreonSchemaNils`, and the schema encoder's `PyreonSchemaArray`, `PyreonSchemaEncoder`, `PyreonSchemaIndexKey`, `PyreonSchemaKeyed`, `PyreonSchemaObject`, `PyreonSchemaSingle`, `PyreonSchemaSlot`, `PyreonSchemaUnkeyed`. The compiler's Swift and Kotlin runtime stubs mirror the schema runtime's new read helpers (`PyreonTypedNil`, `PyreonUndefined`, `PyreonSchemaNils`, `pyreonSchemaPresent` / `pyreonSchemaHasValue`, `pyreonSchemaAbsent`, `pyreonSchemaIsNull`, `pyreonSchemaNilValue`, `pyreonSchemaWithUndefined`, `pyreonSchemaSpread`) and its `missing` / `wrongType` errors.

An interface property declared `x?: T | null` keeps its optionality in the compiler's type model (it was read as `T | null`); the emitted type is unchanged (`T?`), and so is the text it prints when nil (`null`, marked by an `optionalMember` flag on the added `undefined`). A literal `undefined` in source keeps that spelling in the IR (an `undefined: true` flag on its `null` literal) for the readers that must tell the web's two nils apart, such as a schema `parse({ f: undefined })`; `moduleTag` hashes the node as before, so no synthesized name changes.

The type inference now types `c ? v : undefined` / `c ? v : null` (and nested, parenthesised and `as`-cast forms of them) as `T | undefined` / `T | null`, as TypeScript does, where it typed them `unknown`, and `x ?? undefined` as `T | undefined` instead of `T | null`. That changes emitted code beyond schemas; every change measured compiles where the old emit did not, or prints what the web prints:

- A helper returning one (`function pick(b) { return b ? 'x' : undefined }`) gets a return type (`-> String?` / `: String?`); it was skipped with "return type couldn't be inferred", and its callers failed to compile.
- A const holding one keeps its optionality, so `if (t)` on it lowers to a nil-and-empty test (Kotlin `t != null && t.isNotEmpty()`, Swift a narrowing), `t!` lowers to `t!` / `(t)!!`, `t !== null` narrows it (Swift `if let t`, Kotlin `pyreonAdd` for `t + 1`), `t?.length ?? 0` reads the JavaScript length (Swift `utf16.count`, Kotlin `.toLong()`), and `const v = b ? true : null; if (v)` is `v == true`. Each failed to compile on one or both targets.
- In text, `` `${t}` `` / `` `${c ? v : null}` `` / `` `${x ?? undefined}` `` print the web's `undefined` / `null` when nil (`pyreonOptionalText`); Swift printed a debug description with a warning.
- `b ? (c ? 1 : 2.5) : undefined` returned as `number` is `Double` (both targets failed).
- `signal(b() ? 'x' : undefined)` and `computed(() => b() ? 'on' : undefined)` are `String?` in Swift (they were `Any`).
- An object literal or `style={{ … }}` holding such a const synthesises its struct (`__Obj0`) where it emitted a tuple with a warning (Kotlin failed).
- A local declared optional and initialised to nil (`let x: string | null = null`, `let c: number | undefined = undefined`, then reassigned) keeps its annotation in Swift (`var x: String? = nil`; it emitted `var x = nil`, which does not compile).

No golden fixture's output moved from these.

`a && b` / `a || b` with an OPTIONAL operand (`string | undefined`, `boolean | null`) is now warned by name like a plain non-boolean one. It was silent on the theory that the optional-condition lowering handled it, but nothing lowers an optional inside `&&` / `||`: `if (b && v)`, `const t = b && v`, `v || undefined` and the same in a schema literal all emitted verbatim and failed both compilers with no warning. The schema plugin's own `a && b` warning, which covered only an inline one in a literal, is removed.

`@pyreon/form`: `form.values()` is typed natively as an object of the initial values' keys, each a `string` (its reads lower to `values["k"] ?? ""`, never nil). A schema literal reading `form.values().name` used to be recognised as never nil by matching its emitted text; the type now says so, and a read of a key the form does not have is warned like any untyped value. Interpolating such a read no longer wraps it in `pyreonOptionalText`.

An object spread lowered as a copy of its source (`const o = { ...q, tag: undefined }`, natively `q` with `tag` set to nil) now warns by name when an override writes a nil the source's declared type does not hold (`undefined` into a `tag: T | null`, `null` into a `tag?: T`): the copy is a struct, whose property's nil is read as its declared type says (a schema parse of it, its JSON), where the web value holds the written nil. It was silent.
