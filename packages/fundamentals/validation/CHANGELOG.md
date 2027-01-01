# @pyreon/validation

## 0.64.0

### Patch Changes

- Updated dependencies [[`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/native-compiler@0.64.0

## 0.63.0

### Patch Changes

- [#5900](https://github.com/pyreon/pyreon/pull/5900) [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Each type of an app has one name in Swift and Kotlin, whatever the files call it:

  - Two files can each have their own `interface Props` or `type Row`.
  - A type can have the name of a component (`interface Card` beside `function Card`).
  - A type can be imported or passed on under another name: `import type { Item as Row } from './models'`, `export { type Item as Row } from './models'`, enums as well. It can be the default of its file: `export default interface Row { … }`, and `import Entry from './row'` elsewhere.
  - A type can be read through its file: `import type * as models from './models'`, then `models.Row`, also where another file passes `models` on, and `import('./models').Row`.
  - A constant of a `.tsx` file can have the name of a type in the files that import it too: `export const Mode = 'dark'` beside `export type Mode`. The constant is `ModeValue` in native code. A constant of a `.ts` file has no native code, as before: the build stops where one is read, and says to move it.
  - A type can have a name that Swift or Kotlin cannot: `type Mode$ = 'a' | 'b'`, `interface open`, `type val`.

  A type keeps your name where it can. `Mode$` is `Mode_`. A type gets the name of its file at the end where a component, a function or another type has its name (`Props_Card`), or where a file that uses it has its name for something else: `import { Row } from '@pyreon/coolgrid'` beside `import type { Row as Entry } from './models'` makes it `Row_models`. The other name can also come from a file in between (`export type { Row as Entry } from './models'`); where that file has an `export *` of a package too, whose names the build does not know, the type always gets the name of its file. Where the type is declared in a `.tsx` file, the code generated for that file says so in a comment at its top.

  On iOS, state of a module that has a name of the platform or a word of the language (`const open = signal(true)`) has one name in its class and in every read.

  Upgrade: manual — Swift or Kotlin that you write by hand and that uses such a type needs the new name. A plugin for the native compiler has no `items[type].bindings`, `exprs[type].rename` and `decls[type].rename` any more: it reads each constant under its native name.

- Updated dependencies [[`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8)]:
  - @pyreon/native-compiler@0.63.0

## 0.62.0

### Patch Changes

- [#5782](https://github.com/pyreon/pyreon/pull/5782) [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The type you give to these functions can be an `interface`, not only a `type`: `useForm<User>()` and the rest of `@pyreon/form`, `defineFeature<User>()`, the schema adapters of `@pyreon/validation`, `defineStore`, `syncedStore`, `useUrlState(defaults)`, `serverIsland<Props>()`, `getSession<Visitor>()`, `useSession` and `requireUser`.
- Updated dependencies [[`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`8434418`](https://github.com/pyreon/pyreon/commit/8434418b713ac4eaf717e70ac3bb96a03be0ca79), [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe)]:
  - @pyreon/native-compiler@0.62.0

## 0.61.1

No changes in this release.

## 0.61.0

### Patch Changes

- Updated dependencies [[`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`ebb8809`](https://github.com/pyreon/pyreon/commit/ebb88094f0c0808a625e1e7a5059936e919af5bc), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761)]:
  - @pyreon/native-compiler@0.61.0

## 0.60.1

No changes in this release.

## 0.60.0

### Minor Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One issue shape for the whole stack: `FieldIssue` (`path`, `message`, and optional `code`, i18n `key` and primitive `params`), owned by `@pyreon/validation`. Its fields are read-only: code that wrote to an issue gets a type error (build a new one).

  From the new `@pyreon/validation/issues` subpath (outside the main entry, so an app that only uses an adapter pays nothing for it):

  - `toFieldIssues(issues)` maps Standard Schema issues your own process produced, keeping `code` / `key` / primitive `params`.
  - `fieldIssuesOf(value)` reads the issues of a CARRIER: a value implementing the global `Symbol.for('pyreon.fieldIssues')` protocol (`FIELD_ISSUES`). Nothing else counts; a plain `{ issues }` object is data. The list is checked as a whole and bounded (`MAX_FIELD_ISSUES` 1000, `MAX_ISSUE_PATH_DEPTH` 32, `MAX_ISSUE_PATH_SEGMENT` 256, `MAX_ISSUE_MESSAGE` 2000); one entry out of shape or over a bound rejects the whole list.

  - **Breaking (renames, codemod `validation-field-issue-names`):** the per-field error type `ValidationError` (from `@pyreon/validation` and `@pyreon/form`) is now `FieldError`, so `ValidationError` names only `@pyreon/validate`'s thrown class. `ValidationIssue` and its alias `SchemaIssue` (from `@pyreon/validation`, `@pyreon/store`, `@pyreon/meta`) are now `FieldIssue`. The codemod keeps a library's public API: `export type { ValidationError }` becomes `export type { FieldError as ValidationError }` (and is listed by hand, to be renamed on purpose).
  - `@pyreon/http`: new `carryFieldIssues()` (`@pyreon/http/schema`), opt-in and called once: from then on a `ClientError` for a 400 or 422 whose body is `{ issues: [...] }` is a field-issue carrier; 401 / 403 / 404 / 409, any other body and a 5xx are not. A response validated through a `@pyreon/validation` adapter (`.json(zodSchema(…))`) now names the failing field in its error; it used to fail inside the formatter with `issue.path.map is not a function`.
  - `@pyreon/validate`: a thrown `ValidationError` is not a carrier (a `parseOrThrow` that failed on response data must not land on a form's fields; convert with `toFieldIssues(err.issues)`). `.refine()` / `.serverCheck()` take `publicParams: true`, which lets a server action send that issue's `params` to the client.

  Upgrade: codemod validation-field-issue-names

### Patch Changes

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/native-compiler@0.60.0

## 0.59.1

### Patch Changes

- [#5331](https://github.com/pyreon/pyreon/pull/5331) [`e31cbeb`](https://github.com/pyreon/pyreon/commit/e31cbebab3122f1a2458f9db6baa7842448f996d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Standard Schema v1 interfaces (`StandardSchemaV1`, and now also `StandardTypedV1`) are defined in `@pyreon/validation` instead of coming from the third-party `@standard-schema/spec` package. They are types only and structurally identical to the spec, so every schema library that implements Standard Schema (zod, valibot, arktype, Effect Schema, `@pyreon/validate`'s `s`) type-checks against them exactly as before; a type test locks them against the upstream package. `@pyreon/http`, `@pyreon/zero` and `@pyreon/zero-content` import the types from `@pyreon/validation` and no longer depend on `@standard-schema/spec`. `@pyreon/http` now lists `@pyreon/validation` as a regular dependency instead of an optional peer, because its published declarations name the type; its core still imports nothing from it at runtime.

## 0.59.0

### Patch Changes

- [#5254](https://github.com/pyreon/pyreon/pull/5254) [`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS, a `computed` is no longer silently typed `Any`. `computed<Item[]>(() => q.data()?.items ?? [])` emitted `private var items: Any`, `pyreon-native check` reported nothing, and Xcode then failed wherever the value was used as an array (`.count`, `ForEach`).

  - The declared type (`computed<T>(…)`, or the arrow's return annotation `computed((): T => …)`) now fills what the compiler cannot infer, where the value takes its type from context (`[]`, a literal, a nil). On Android it becomes `derivedStateOf<T>`, so a bare `listOf()` body compiles too. Every part the compiler does infer keeps its inferred type. A value the compiler cannot type for another reason (a plugin's read such as `flow.nodes()`, an untyped helper or signal) has a native type of its own, so a declaration is not used for it: `computed<N[]>(() => flow.nodes())` builds as it did before, instead of declaring a type the value is not.
  - A read of a `useQuery<T>` result is typed: `q.data()` is `T | undefined`, `q.isPending()` / `q.isFetching()` are booleans, so a computed over a query infers without a declaration.
  - `rx.map(xs, f)` is typed as `xs.map(f)` is, and `rx.unique` / `rx.compact` / `rx.flatten` keep, unwrap or flatten the element type, so those computeds are no longer `[Any]`.
  - `.length` is typed as a number whatever its receiver, so `computed(() => flow.nodes().length)` is an `Int`, not `Any`.
  - A computed whose Swift type still contains `Any` is now reported by `check` and `build`, naming the computed and a fix that works for it (it does not suggest declaring a type where the declaration would not be used).
  - A `@pyreon/validate` (or `@pyreon/validation` adapter) result is typed through its schema: `const r = Pet.parse(x); return r.ok ? r.value.owner.city : '-'` (and `safeParse`) types the computed `String` (an `s.number()` field `Double`, `.int()` an integer), so correct code draws no warning.
  - The value of `toast('…')` is the toast's id, a `String`, as on the web.
  - Plugin API (`@pyreon/native-compiler/plugin-api`, additive): `ModuleItemTyping.structs(item)` declares the native types an item emits, with their field types, so a value of one is typed through its fields.

- Updated dependencies [[`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb), [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d), [`664d884`](https://github.com/pyreon/pyreon/commit/664d8848fd716f1f544df4fffe9de4e2a64e03be), [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0)]:
  - @pyreon/native-compiler@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`4292712`](https://github.com/pyreon/pyreon/commit/42927127fe10845741932718d2985ba11ad267bf), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`4198104`](https://github.com/pyreon/pyreon/commit/4198104d9c4bed93c03394441c6cfde0a5da2d90)]:
  - @pyreon/native-compiler@0.58.0

## 0.57.0

### Minor Changes

- [#5036](https://github.com/pyreon/pyreon/pull/5036) [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native schema lowering (shared by `@pyreon/validation`'s adapters and `@pyreon/validate`'s `s` DSL) now treats an explicit JSON `null`, an absent key and a value the way the web libraries do, for every field kind, whichever way input reaches `parse` / `safeParse`: JSON text, an object literal in the source (spreads and conditionals included), and a typed value ([#4975](https://github.com/pyreon/pyreon/issues/4975)). Where what a nil is cannot be settled at build time (a value typed both `null` and `undefined`, an untyped value, a spread copy stored before the parse that writes a nil its type does not declare), the build warns by name. The emitted Swift and Kotlin build without warnings ([#4951](https://github.com/pyreon/pyreon/issues/4951)).

  - `.optional()` accepts an absent key and rejects `null` (as before). `.nullable()` accepts `null`, which parses to nil, and still requires the key. `.nullish()` and `.nullable().optional()` accept both. `.nullish()` was not lowered at all before: it was warned as a dropped modifier and the field was required and non-null natively.
  - `.default(d)` is lowered wherever it sits in the chain (`.default(d)`, `.nullable().default(d)`, `.default(d).nullable()`, `.optional().default(d)`): an absent key parses to `d` when `d` is a string, number or boolean literal of the field's type (an `.int()` field's a whole number within ±(2^53 − 1)), `[]` or `{}`, and a `.nullable()` in the same chain still accepts `null`. A `.default()` field without `.nullable()` stays a plain `T`, as its web output type is. Any other default (or `.catch()` fallback) value leaves the absent key nil, with a warning naming it. `.catch(d)` is lowered for an absent key; its web fallback for a `null`, a wrong-typed or an invalid value is not, and a warning says so.
  - An object literal's `null` (`Pet.safeParse({ name: 'a', tag: null })`) is written as `NSNull` in Swift; it was a boxed `Optional.none`, which no field accepted (and swiftc warned about).
  - Where input carries a nil, what the nil is gets settled at build time, as on the web. `undefined` is written as the runtime's new `PyreonUndefined` marker (Swift `PyreonUndefined()`, Kotlin `PyreonUndefined`), which an object field reads as an absent key (`pyreonSchemaPresent` / `pyreonSchemaHasValue`, and the new `pyreonSchemaAbsent` for a `.nullable()` field's required key and a default) and a `z.record` rejects, as zod does. A variable in an object literal typed `T | undefined` is `undefined` when nil; `T | null` writes `null`. An expression that makes its own nil is read by its branches: `{ tag: undefined }`, `c ? x : undefined` and `x ?? undefined` are `undefined`, `c ? x : null` writes `null` (all four were wrong natively, with no warning: the compiler lowered `undefined` to the same literal as `null`). A typed value's property declared `tag?: T` left out is an absent key, `tag: T | null` holding null is `null` (`pyreonSchemaInput(p, nils: PyreonSchemaNils(…))`), through nested objects, lists of objects and `Record`s of objects at any depth (`PyreonSchemaNils(each:)`; a `Record` of objects accepted what zod rejects before). The rule for every nil is ONE, on both targets: **an unproven nil is an absent key; it is `null` only where the source proves `null`.** A nil typed both ways (`tag?: T | null`, `T | null | undefined`, an expression with both), a nil of a value whose type the compiler does not know, and a nil property no rule names are all read as an absent key (the conversion marks a typed value's nil members while it applies the rules, then settles every unmarked one as absent, so no reader ever sees a "typed nil" that both `.optional()` and `.nullable()` would accept). The build warns at the call where that can change the result (the schema has the field and parses its absent key and `null` differently), and for every value whose type it does not know. A body-local initialized with an object literal and never changed (`const o = { id: 'i' }; S.parse(o)`), and a call to a file-scope helper whose whole body is `return { … }`, are converted with the nils the literal WROTE (each key by its own value, a helper's values typed by its parameters, a key the literal leaves out absent), not the declared nils of the struct the compiler emitted it as (picked by field names, by subset, or synthesized). A written value of unknown type takes the nil of the struct's property; where neither is typed, it is an absent key, warned (`nil-unknown`). A name declared more than once in the function is not read through its literal (warned as unknown), and an argument whose type is still unknown is warned (`nil-unknown`). Swift's and Kotlin's `pyreonSchemaWithUndefined` take the set of keys whose nil is `undefined` (Swift dropped every nil entry, so a literal mixing an absent variable with a `null` expression passed `.optional()` on iOS only). Swift converts typed values with an encoder of its own instead of `JSONEncoder` (which drops nil properties); Kotlin with `Json { encodeDefaults = true; explicitNulls = true }`. An interface property `x?: T | null` keeps its `?` in the compiler's type model for this.
  - A literal value whose type the compiler cannot infer (an `any` variable) goes through `pyreonSchemaUntyped` on both runtimes, so its nil is `undefined` (an absent key to an object field) on iOS and Android alike (Swift passed a boxed `Optional.none`, which no field accepted, where Kotlin passed `null`), and the build warns naming the property. `a ?? b` with an `a` of unknown type keeps `b` (it was dropped, as if `a` could not be nil). A `Record`'s nil value follows its value type (`PyreonSchemaNils(nilValues:)`, applied by the runtime's `pyreonSchemaNilValue`): `Record<string, T | null>` → `null`, `Record<string, T | undefined>` → `undefined`, `Record<string, T | null | undefined>` → `undefined` (warned where the reader parses the two differently), on both targets, for every reader of the map (a `z.object` field, a `z.record` with plain or `.nullable()` values, an object in a list) and on every path (a typed value, a variable in a literal, an expression over one, an inline literal map). Kotlin read a `null` value as an absent key and accepted what zod rejects, and applied no rule at all to a `Record` of scalars held in a variable or an expression (Swift did, so the two disagreed); a `z.record` accepted an `undefined` value on both (zod rejects it); Swift passed a list of `Record`s unconverted, so a `z.array(z.object(…))` field rejected it. A record's values are now schema paths of their own (`m.*`), so a value whose nil is untyped or typed both ways is warned where a `z.record` reads it.
  - An object literal with spreads (`Pet.parse({ ...pet, tag: undefined })`, `{ tag: 'x', ...pet }`, `{ ...a, ...b }`, a spread of a `Record`, at any depth) is lowered as its parts merged in source order (the runtime's new `pyreonSchemaSpread`, both targets), each part with its own nil rule: a written field by its own value, a spread value by its own type. It was lowered as one copy of the first spread's struct, its nils read from that struct's declared types, so `Opt.parse({ ...q, tag: undefined })` with `q.tag: string | null` failed `.optional()` natively, `Opt.parse({ ...p, tag: null })` with `p.tag?: string` passed it, and a spread of several values or of a `Record` did not compile. A conditional with an object literal in a branch (`Pet.parse(c ? { ...pet, id: undefined } : pet)`, also as a field's value) is lowered branch by branch when its condition is a boolean, and warned by name otherwise. A spread value of unknown type is warned (natively a struct in it contributes nothing). Every argument form that can hand an object literal to the parse (a conditional, a nil branch, `m ?? { … }`, `m || { … }` over an object, nested and spread) is lowered by one recursive rule, so the literal stays a dictionary with its own nils: `Opt.parse(m ?? { id, tag: undefined })`, `Opt.parse(c ? { id, tag: undefined } : undefined)`, `Box.parse({ box: m ?? { … } })` and `Opt.parse({ ...(m ?? { … }) })` constructed the struct the literal's field names matched (`Q.tag: string | null`) and failed `.optional()` natively, silently. A value typed exactly `undefined` or `null` is read as that nil (it was passed raw). A spread whose typed value has an optional property after a part that writes the same key (`{ tag: 'x', ...p }`) cannot be settled at build time (on the web an explicit `tag: undefined` in `p` replaces the earlier value, a missing one keeps it; natively the earlier value stays) and is warned by name with the unambiguous spelling (`{ ...p, tag: p.tag ?? 'x' }`).
  - A nil WHOLE input (`S.parse(c ? { … } : undefined)` with `c` false, or `S.parse(p)` with `p: T | undefined` holding nil) fails as on the web, where `undefined` / `null` is not an object (`pyreonSchemaObject`, with no field in the issue path; `safeParse` returns `{ success: false }`). It was an empty dictionary natively, which a schema with no required field accepted.
  - Every build warning about a nil the lowering cannot settle ends with a stable `[<code>: <subject>]` naming the value it concerns (see `@pyreon/native-compiler`).
  - A failed read says why: `PyreonSchemaError.missing(field:expected:nullable:)` (Kotlin `Missing`) for no value, with the hint that `.nullable()` requires the key and `.nullish()` allows it to be absent, and `wrongType(field:expected:)` (Kotlin `WrongType`) for a value of the wrong type. They replace `missingOrWrongType` / `MissingOrWrongType`.
  - Swift: `validateField` emits no `do` / `catch` when none of the schema's string fields has a check (one `'catch' block is unreachable` warning per schema before), and a schema with no fields declares its `parse` result with `let`.
  - Kotlin: list and object fields are read element by element instead of through an unchecked `as? List<String>` / `as? Map<String, Any?>` cast, and an optional field's checks read the smart-cast value with no `?.` / `!!`. All of these were kotlinc warnings in every app build.

  **What changes for existing native apps (why minor):**

  - A `.nullable()` field whose key is ABSENT in JSON text or a literal now fails `parse` / `safeParse` on iOS and Android, as on the web. It used to parse to nil. A server that omits such a key needs the field declared `.nullish()` (or `.nullable().optional()`). A typed value's property declared `tag?: T` left out fails such a field too, as on the web.
  - A JSON `null` for a `.nullable()` / `.nullish()` field now parses to nil instead of failing.
  - A `.default(d)` field parses an absent key to `d` (it failed, or with `.nullable()` parsed to nil), and is a plain `T` natively when it has no `.nullable()`.
  - `PyreonSchemaError.missingOrWrongType` / `MissingOrWrongType` is gone: catch `missing` / `wrongType` (`Missing` / `WrongType`), or the error type as a whole. The messages changed accordingly.
  - Kotlin: a list field holding an element of the wrong type (`["a", 1]` for `z.array(z.string())`) now fails `parse` with the field's `WrongType`. It used to pass `parse` and throw a `ClassCastException` later, outside `safeParse`.

  Not changed: natively a nil does not record whether it came from `null` or an absent key, so a `.nullish()` field encoded back to JSON omits the key where the web writes `"f": null`; a typed property declared `tag?: T | null` holding `null` reads as an absent key where the web passes the `null` (warned). `PyreonSchemaNils` is a `final class` in Swift now (it holds one of its own kind for a `Record`'s values).

### Patch Changes

- Updated dependencies [[`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07)]:
  - @pyreon/native-compiler@0.57.0

## 0.56.0

### Patch Changes

- [#4938](https://github.com/pyreon/pyreon/pull/4938) [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `target: 'multiplatform'`: component shapes the native modules dropped while still naming them now lower to Swift and Kotlin ([#4923](https://github.com/pyreon/pyreon/issues/4923), [#4924](https://github.com/pyreon/pyreon/issues/4924)).

  - **Nullable components** (`type: ['object', 'null']`, 3.0 `nullable: true`, `anyOf: [{…}, { type: 'null' }]`) are declared natively as their object and referenced as `Name | null` (`Name?`). PMTC declares a struct only for a named object with fields and drops every other alias silently, so every non-struct component a field names (an array, scalar, enum, map or nullable alias) is now expanded where it is used, and an inline object as an array item or map value gets a named declaration of its own.
  - **Maps** (`additionalProperties`) are `record(string(), V)` on the native path too, instead of `object({})`, which PMTC read as an empty nested object and dropped, taking a map-only model's whole struct with it. Only struct models get a native schema binding.
  - `@pyreon/validation`'s native recogniser lowers `z.record(z.string(), V)` and `@pyreon/validate`'s `s.record(V)` / `s.record(s.string(), V)` (V a scalar, with per-value constraints, or an object, either one optionally `.nullable()`) to `[String: V]` / `Map<String, V>` (`V?` for a nullable value, whose `null` `parse()` keeps as the web does) with a `parse()` that checks every value; any other record is reported by field, naming the value it could not read.
  - A property name can no longer inject code into the Swift or Kotlin output. The types the recogniser synthesizes for a nested object, an array item, a map value or a union case are built from identifier-safe segments, unique across the module (`'x-m'` is `Thing_XM_Value`, a second key reducing to the same name gets `_2`, and a name a module binding or another schema already holds is skipped), and at most 96 characters, also after the schema is renamed (a digest replaces the rest, so `kotlinc` can write the class file); lathe caps the native type it declares for an inline object the same way.
  - In the native schema struct, a property is renamed when its key would clash, and every property is still read and written under its key: two keys one target spells alike (`'x-m'` beside `xM` is `xM_2` in Swift; `A` beside `a` is `A_2` in Kotlin, whose getters would clash), and a key that names something the struct itself declares or calls (`Self`, `CodingKeys`, `URL`, `UUID`, `Double`, `Int`, `abs`, `PyreonSchemaError`, … in Swift; `Companion` in Kotlin) takes a trailing `_`. Kotlin's `safeParse` names `kotlin.Result`, so a model named `Result` cannot shadow it.
  - Wherever PMTC rewrites a name into an identifier, a leading digit (`2fa`) is prefixed with `_`, a name with no identifier character (the empty key, `é`) becomes `_empty` / `__empty` instead of `_`, and `Type` and `Protocol` are backticked in Swift (a type member may not take either name).
  - A string-literal union as a map value or a nullable field (`tags: Record<string, Mode>`, `m: Mode | null`): a String written into the map (an object literal, `new Map([[k, v]])`, `new Map(xs.map(…))`) goes through the same raw-value lookup as every other `Mode`-typed position, and a value read back (`tags[k]`) is the optional enum, so it reads as its original string where a String is expected and compares against a literal (`tags[k] === 'list-view'`). Both failed to compile before. Reading any map entry (`r[k]`) where a String is expected now prints `undefined` for a missing key, as the web does, instead of not compiling in Swift.
  - A Kotlin `@Serializable` property whose name PMTC had to rewrite (the empty key, or a key Kotlin cannot quote, such as `posts.edit`, which was `posts_edit`) now carries `@SerialName` with the original key (the generated file's header imports it), so JSON from the server decodes. **Upgrade note:** data a Kotlin app already SAVED with such a struct (local storage, a cache, a file written by kotlinx) holds the rewritten name (`posts_edit`) and no longer decodes, because the property now reads the original key (`posts.edit`). Clear or migrate that stored data. Swift is unaffected (its `CodingKeys` already used the original key).
  - A model whose OWN struct cannot be declared still does not build, because renaming a field would change the type the app reads: two keys one member spells (`x-m` and `xM` in Swift, `a` and `A` in Kotlin), a key `_`, a key `CodingKeys` (Swift), or a key `Companion` (Kotlin, where kotlinx-serialization generates the companion object). The compiler now names the keys in a "does NOT compile" warning instead of leaving an unexplained compile error (or, for `Companion`, one only the real Android build would show).
  - An entry of a schema shape the recogniser cannot read (a spread such as `...base.shape`, or a computed key) is reported by name as dropped, so `lathe --strict-native` fails on it; a spread-only shape used to become an empty struct with no warning. The empty key `''` lowers as a field.
  - A schema whose every field is dropped lowers to an empty struct (a plain `class` in Kotlin) and a warning naming the dropped fields, instead of reproducing `zodSchema(…)` verbatim under a warning that blamed a non-inline argument. An empty `z.object({})` / `s.object({})` lowers the same way, silently, as it accepts any object on the web.
  - `@pyreon/native-compiler`'s Swift typecheck now resolves `@pyreon/native-runtime-swift` by package name (from the compiler, where it is now an optional peer, then from the project), independent of where the bundler puts the code, so `PyreonMap` / `PyreonSet` resolve in an installed project; when the runtime cannot be found it says so by name instead of `cannot find type 'PyreonMap' in scope` (a remembered location is re-checked, so a moved package is found again or named).
  - A free-form JSON value (no schema, a bare `type: object`, `additionalProperties: true`) in a model a native module declares, or in the response, request body or stream event of an operation that reaches native, is reported as a new `native-free-form-json` note naming each field: PMTC has no native type that decodes arbitrary JSON.

- [#5048](https://github.com/pyreon/pyreon/pull/5048) [`4904017`](https://github.com/pyreon/pyreon/commit/4904017c99da3d2fc3eabbf4c2f7de40a8820b9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `arktypeSchema` and `arktypeField` report failures with ArkType 3. ArkType 3's error collection is a plain object with the errors in `issues`, no longer an array; the adapter required an array, so every ArkType 3 failure was read as a success and invalid input passed. Both shapes (ArkType 2 and 3) are recognised by ArkType's own brand.
- Updated dependencies [[`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449), [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27), [`f8f51f1`](https://github.com/pyreon/pyreon/commit/f8f51f1669bba39bc03d9c25805693e12cfa3a96), [`8825253`](https://github.com/pyreon/pyreon/commit/88252536024077e7395434100320b85a711f1d9a), [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d), [`58f6e62`](https://github.com/pyreon/pyreon/commit/58f6e62c86b05b1723e358347855ef4d12c0343c), [`49e84f9`](https://github.com/pyreon/pyreon/commit/49e84f98ccb6e91e1fb2b876b5ea137370b42b1e), [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59)]:
  - @pyreon/native-compiler@0.56.0

## 0.55.0

### Patch Changes

- [#4801](https://github.com/pyreon/pyreon/pull/4801) [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404) Thanks [@vitbokisch](https://github.com/vitbokisch)! - BREAKING: exports documented as internal or "exported for tests" (without a `_` prefix) left the public entries. Each now carries a JSDoc `@internal` tag and lives on the package's `./internal` subpath (`./internal-server` for zero's and zero-content's Node-only helpers), which carries no semver promise. `check-stability-tier` now fails any `@internal`-tagged declaration reachable from a public entry. These are clean breaks: there are no aliases, and no codemod rewrites them.

  - `@pyreon/zero` → `@pyreon/zero/internal`: from `./actions`: `ACTION_QUERY_PARAM`, `ENHANCED_ACTION_HEADER`, `ACTION_REDIRECT_HEADER`, `formActionSearch`, `resolveActionOptions`, `checkActionOrigin`, `readActionPayload`, `runActionHandler`; `toRfc822` (from `.`, `./seo`, `./server`); `matchLocale`, `validateLocale` (from `./i18n-routing`); `islandsOnlyNavigation` (from `./client`); `buildHydrationReport` (from `./dev-overlay`).
  - `@pyreon/zero` → `@pyreon/zero/internal-server`: `renderOgSvgFromLoaded` (`./server`), `ROUTE_MIDDLEWARE_RAN` (`./pipeline`), `generateAiPluginManifest`, `generateOpenApiSpec` (`./ai`), `compareApiRoutePatterns` (`./api-routes`), `matchGlob` (`./cache`), `isCompressible` (`./compression`), `createIcoFromPngs` (`./favicon`), `buildFontFace`, `emitFontDescriptorModule`, `fontFormat`, `fontMimeType`, `hashFontFilename`, `inferFontMeta`, `parseFontQueryOverrides` (`./font-import-plugin`), `generatePlaceholder`, `parseJpegDimensions`, `parseWebPDimensions`, `processImage`, `resolvePlaceholder`, `resolveQuality` (`./image-plugin`), `buildTextOverlaySvg`, `renderOgImage` (`./og-image`), `clusterPathsByLocale`, `formatLoc`, `isExcluded`, `resolveHreflangI18n`, `stripLocalePrefix` (`./seo`).
  - `@pyreon/zero/i18n-routing`: `LocaleCtx` removed (nothing provided or read it).
  - `@pyreon/zero-content` → `/internal`: `buildBreadcrumbs`, `humanize`, `buildSrcdoc`, `deriveApiId`, `filterHeadings`, `groupEntries`, `groupsFromConfig`, `renderInstallRows`; from `./blog`: `normalizeBlogFrontmatter`, `validateBlogFrontmatter`, `pageFromParam`, `resolveBlogConfig`.
  - `@pyreon/zero-content` → `/internal-server`: `isBrandedComponentsRegistry`, `joinUrl`; from `./plugin`: `buildPageSearchEntry`, `collectionSlugFor`, `collectUnpublishedFiles`, `emitSeoOutputs`, `findCollectionForFileImpl`, `hasMarkdownInContentDir`, `isMarkdownId`, `isRelativePath`, `makeInternalLinkResolver`, `resolvePublishNow`, `selectPublishedEntries`, `reportPath`.
  - `@pyreon/lint/cli` → `@pyreon/lint/internal`: `formatRuleList`, `parseRuleOptionsOverride`, `formatInitResult`, `parsePresetList`; `@pyreon/lint/lint-worker` → `@pyreon/lint/internal`: `lintSlice`.
  - `@pyreon/storybook/preset` → `@pyreon/storybook/internal`: `previewPathFor`.
  - `@pyreon/styler` → `@pyreon/styler/internal`: `setStyleExtraction`.
  - `@pyreon/ui-core` → `@pyreon/ui-core/internal`: `getThemeEngine`, `setThemeEngine` (unistyle and rocketstyle import them from there).
  - `@pyreon/validate` → `@pyreon/validate/internal`: `installServerCheck`, `getServerCheck`; `uninstallServerCheck` left the main entry and stays on `@pyreon/validate/server`.
  - `@pyreon/vite-plugin` → `@pyreon/vite-plugin/internal`: `buildLpihClientScript`, `registerLpihMiddleware`, `resolveLpihCachePath`, `writeLpihCacheFile`, `isPyreonPackageFile`, `plainMarkerLocalNames`.

  Kept public because they are documented user API (their stale `@internal` wording was removed): zero's `useNoOptimize`, `inferFontMimeType`, `generateLlmsTxt`, `generateLlmsFullTxt`, `buildCspHeader`; zero-content's `getOrCreateSharedSignal`, `resolvePrevNext`, `resolvePageLayout`; reactivity's `LPIH_DEFAULT_FILENAME`; runtime-dom's `nodesForElement`; server's `getRegisteredServerIslands`, `provideRequestLocals`; ui-core's `context` / `Provider`; validate's format-validator hooks; validation's `wrapStandardSchema`.

  Upgrade: manual — import each listed name from its package's ./internal (or ./internal-server) subpath; no codemod covers this set

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4843](https://github.com/pyreon/pyreon/pull/4843) [`bdd5321`](https://github.com/pyreon/pyreon/commit/bdd5321063c57638b76f3dbd9388ab08efdb049e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `email()` accepts internationalised domains at every precision ([#4821](https://github.com/pyreon/pyreon/issues/4821)), in both forms. Written in its own letters (`jan@müller.de`, `a@пример.рф`, also with the ideographic full stops `。` `．` `｡` as separators and ZWNJ / ZWJ inside a label) or in punycode (`a@xn--e1afmkfd.xn--p1ai`, the form a browser's `<input type=email>` returns — a punycode TLD used to be refused at `standard` / `rfc5322`). Invalid shapes are still refused (no leading hyphen or joiner, no empty label, a 2+ letter or `xn--` TLD outside `html5`). Two all-ASCII verdicts change: a punycode TLD now passes, and `rfc5322` now refuses a domain label longer than 63 characters (the DNS limit). The IDNA context and bidi rules are not checked, so the check is a superset of valid IDNs. The local part stays ASCII. The same grammar now applies on every target: the compiled validator emit (`@pyreon/compiler`) and the Swift / Kotlin lowering (`@pyreon/validation`'s native plugin), which used to lower every `.email()` to zod's ASCII approximation and ignored `precision`. A `precision` the native compiler cannot read is now reported by name and left unchecked on device, instead of guessed.

  `TFn` accepts `@pyreon/i18n`'s `t` directly ([#4822](https://github.com/pyreon/pyreon/issues/4822)). `formatError`, `formatErrors`, `formatErrorsByPath`, `toFormValidator` and `resolveMetaField` refused i18n's `t` under `strictFunctionTypes` (TS2345), because its `values` parameter is `InterpolationValues`. `TFn` is now a method-signature type, so any `(key, params?) => string` translate function, a key-typed i18n instance's `t` included, is accepted without a cast; a function of a different shape is still rejected.

- Updated dependencies [[`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`5d7fb3e`](https://github.com/pyreon/pyreon/commit/5d7fb3ed60542ac35d7eb0d7ecb5a8686cf7adc3), [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39)]:
  - @pyreon/native-compiler@0.55.0

## 0.54.0

### Minor Changes

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native JSON decodes now accept what the web accepts:
  - A quoted member name in a type (`'content-type': string`) is no longer dropped from the struct.
  - Android accepts `3.0` for a field typed as an integer.
  - iOS decodes and encodes `Record<number, T>` as a JSON object.

  `@pyreon/validation`'s `number()` is a Double natively, so a fraction such as `1.5` passes, as it does on the web. Only `number().int()` is an integer.

- [#4102](https://github.com/pyreon/pyreon/pull/4102) [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A schema's `.parse(x)` now lowers to iOS and Android when called on a top-level binding (`const Pet = s.object({ … })`, or `zodSchema(z.object({ … }))`). It calls the emitted struct's own `parse`, which returns the validated value or throws, and goes through the same `try`/`catch` handling as a throwing helper: `try` inside a `try` block or a helper that becomes `throws`, and `try!` plus a "terminates the app" warning where nothing catches it. Before, the call was only warned about.

  Plugins can now declare a synchronous throwing expression with `ExprEmitter.throwsSync`, which gives it that handling.

  On Swift, `PyreonSchemaError` now reads as text (`Field 'sku' violated constraint 'min length 1'`), matching the message Kotlin's error already carried. The message is not the web validator's text. An inline schema's `.parse(x)` and `.parse` on a `discriminatedUnion` binding still warn by name.

- [#4572](https://github.com/pyreon/pyreon/pull/4572) [`39242af`](https://github.com/pyreon/pyreon/commit/39242af07e2a192db33a5a1e92f4c89b08f88a6c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Standard Schema type is now defined once: `StandardSchemaV1` from the official, types-only `@standard-schema/spec` package (zero runtime code), which `@pyreon/validation` and `@pyreon/http` now depend on. `@pyreon/validation` and `@pyreon/validate` re-export it; the issue and result shapes are its namespace members, `StandardSchemaV1.Issue` and `StandardSchemaV1.Result<T>`.

  Removed: `StandardSchemaShape`, `StandardSchemaLike`, `StandardSchemaIssue` and `StandardSchemaResult` from `@pyreon/validation`; `StandardSchemaIssue` and `StandardSchemaResult` from `@pyreon/validate` (including its `/mini` and `/v1` entries); `StandardSchemaShape` from `@pyreon/http`. `isStandardSchema` now narrows to `StandardSchemaV1`, and `standardSchemaToValidator` / `wrapStandardSchema` take it. `useForm({ schema })` and `@pyreon/http`'s `Validator<T>` accept `StandardSchemaV1<unknown, T>`, so a hand-written schema object must declare `version: 1` and `vendor` (zod, valibot, arktype and `@pyreon/validate`'s `s` already do). `ParseResult<T>` from `@pyreon/validate` is built from the spec result types and still reads `result.value` as `T | undefined` without narrowing.

  Migration: import `StandardSchemaV1` (from `@pyreon/validation`, `@pyreon/validate` or `@standard-schema/spec`) instead of `StandardSchemaShape` / `StandardSchemaLike`, and write `StandardSchemaV1.Issue` / `StandardSchemaV1.Result<T>` instead of `StandardSchemaIssue` / `StandardSchemaResult`.

### Patch Changes

- [#4009](https://github.com/pyreon/pyreon/pull/4009) [`282ed1a`](https://github.com/pyreon/pyreon/commit/282ed1ae49ab3f6be24cdcc290de97654ab42c2b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation only, corrected from the docs accuracy audit. These texts feed `llms.txt`, the MCP reference and the generated docs:

  - `@pyreon/validation`: the native-tier note spelled the ArkType adapter `arkTypeSchema`; the export is `arktypeSchema`.
  - `@pyreon/http`: the native note said `useQuery` over an endpoint lowers with literal params only. A runtime path param now lowers too, encoded at request time and keying the cache; only `useFetch` needs literal params.
  - `@pyreon/feature`: the `schema` doc comment said a runtime schema must have `safeParseAsync`. Any Standard Schema validator (Zod, Valibot, ArkType) is detected through `~standard`.

- [#4296](https://github.com/pyreon/pyreon/pull/4296) [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Security: a string in shared source can no longer become Swift or Kotlin code in the iOS and Android output.

  Some native emitters wrote strings without the compiler's quoters (`swiftStr` / `kotlinStr`), so text from a `.tsx` file ran as native code:

  - `@pyreon/validation`: `.regex()` and `@pyreon/validate`'s `.url({ protocol })` were written into a Swift raw string (`#"…"#`), where `\#(…)` still runs Swift. A `pattern` in an untrusted OpenAPI spec could reach this through lathe's native output. Patterns are now ordinary escaped strings, so a pattern that contains `"#` now lowers instead of being refused.
  - Kotlin `$name` / `${…}` templates stayed live in strings written with `JSON.stringify`. This affected chart theme, label and toolbox strings, flow node data, toolbars, edge types and the FlowWebView HTML, `useUrlState` string defaults, and `styled()`, token and rocketstyle values.
  - `@pyreon/dnd`: `useDraggable({ data })` keys were written raw inside `"…"`.
  - Values that become an enum case or identifier are now checked against fixed lists. An HTTP `method` other than GET, POST, PUT, PATCH or DELETE warns and is sent as GET. A flow `<Handle position>` other than top, right, bottom or left warns and the handle is not attached. Theme token names and rocketstyle state, size and property names that are not plain identifiers are skipped with a warning.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native schema parse: an `s.number().int()` (or `z.number().int()`) field accepts a whole number stored as a Double (`3.0`) and, on Android, a platform `Int`, as the web does. A fractional, non-finite or out-of-range value is still rejected. A bare `number()` field stays a `Double`.

- [#4111](https://github.com/pyreon/pyreon/pull/4111) [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Native schema parsing now returns each library's own web result shape.** This CHANGES the fields native code reads — read it before upgrading an app that validates on iOS/Android.

  The native lowering gave both schema libraries zod's shapes, which neither of them has:

  - `@pyreon/validate` — on the web `s.object(…).parse(x)` and `.safeParse(x)` are the SAME method: both return `{ ok: true, value } | { ok: false, issues }` and neither throws. Natively `.safeParse` returned zod's `{ success, data }` (since 0.53.0) and `.parse` THREW. Both now return `{ ok, value, issues }` (an issue's `path` an array of keys), never throwing.
  - `@pyreon/validation` — an adapter (`zodSchema(…)`, `valibotSchema(…)`, `arktypeSchema(…)`) is `{ _infer, validator, parse }`; its `parse` returns `{ ok, value } | { ok: false, issues }` (an issue's `path` a dot-string) and never throws, and it has NO `safeParse`. Natively `adapter.safeParse` returned `{ success, data }` and `adapter.parse` threw. `adapter.parse` now returns the adapter's own result (inline `zodSchema(z.object({ … })).parse(x)` lowers too), and `adapter.safeParse` is declined with a warning that names the fix — on the web it is `undefined`.

  - `@pyreon/feature` — `Todo.schema` is the schema the author passed, but every `<ns>.object({ … })` feature schema was treated as zod. An `s.object` feature schema's `.safeParse` / `.parse` now return `{ ok, value, issues }`; a valibot `v.object` schema (which has no `.safeParse` method on the web) is reported by name instead of lowering to one; a zod schema keeps `{ success, data }`. The false "`s` has NO native lowering" warning on a `@pyreon/validate` feature schema is gone.

  So code that compiled for native against the old shapes did not work on the web, and code written for the web did not compile for native. Shared source should read `r.ok` / `r.value` / `r.issues`. If you wrote `.success` / `.data` (validate) or wrapped `.parse` in `try`/`catch` for native, switch to `const r = X.parse(input); if (r.ok) use(r.value)`.

  Two honest limits remain: a native parse stops at the first failing field, so `issues` has at most one entry; and the issue `message` is the platform's own text (`Field 'sku' violated constraint 'min length 1'`), not the web validator's, so branch on `ok` and read `path`. A RAW zod/valibot schema (`z.object(…)` with no adapter) does not lower and keeps its library's own `parse` (throws) / `safeParse` (`{ success, data, error }`) on the web.

  The manifests and docs that described the old `{ success, data }` / throwing behaviour are corrected.

- [#4066](https://github.com/pyreon/pyreon/pull/4066) [`d670dae`](https://github.com/pyreon/pyreon/commit/d670daed2965e1bc95b6ab50a4ed3873d96af70d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/validation`'s native lowering now covers the schema AFTER it is declared, and names what it cannot lower instead of dropping it. Several schemas in one statement (`const a = zodSchema(…), b = zodSchema(…)`) each become their own native struct (the statement was re-emitted verbatim, which neither swiftc nor kotlinc accepts, with no warning). `.safeParse(x)` on a declared schema binding or on an inline `zodSchema(z.object({ … })).safeParse(x)` lowers to the same `{ success, data }` result the web returns and `@pyreon/validate`'s `s` DSL already produced (it was a static method called through an instance with a struct where a dictionary belongs, compiling on neither target). `.parse()` throws and PMTC has no error model, so it is a named warning that points at `.safeParse()`, as is `.safeParse()` on a `discriminatedUnion` and a schema declared inside a component body. Modifiers the native struct does not enforce (`.refine`, `.transform`, `.default`, `.nonempty`, `.trim`, an object-level chain, a non-literal `.min(n)`, a constraint on a boolean/array field) were dropped silently, so a device accepted input the web rejects; each is now reported by name. `.min(-1)` reads its negative bound. The shared `safeParse` expression moved into `@pyreon/validation/native-plugin` so both plugins use one copy.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- Updated dependencies [[`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`52aa984`](https://github.com/pyreon/pyreon/commit/52aa984f840f760ea305457bed722fb3d2d3b01a), [`98eec21`](https://github.com/pyreon/pyreon/commit/98eec21e9dc2403f0f1ad186dab192c05fe84f10), [`5990b5b`](https://github.com/pyreon/pyreon/commit/5990b5b6742d467dcb28bc94bf2bc3fcea4ce6c3), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8f9db1f`](https://github.com/pyreon/pyreon/commit/8f9db1f0a5e74a37406457f5ddfb43d4acf0287e), [`7e39941`](https://github.com/pyreon/pyreon/commit/7e39941a6fe07657c5fc010ee4d0985dc26675d9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0ab9cf`](https://github.com/pyreon/pyreon/commit/a0ab9cf627a21fc83c746e0aaf1312aabe6cf0b1), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e), [`73e221c`](https://github.com/pyreon/pyreon/commit/73e221c33787842941a4e49f961aff24566ab88c), [`ad2a8de`](https://github.com/pyreon/pyreon/commit/ad2a8de7bfde34680e3f33e2b203ac62b2b04b88), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`a503e83`](https://github.com/pyreon/pyreon/commit/a503e837a25e93b61e3f2b9e1b55144c06157e22), [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0), [`8661303`](https://github.com/pyreon/pyreon/commit/8661303933f408f08229cb69232f4ae87de5200c), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7740e2f`](https://github.com/pyreon/pyreon/commit/7740e2fe6bd8b35d142075d5ebe1b8b236ae525c), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606), [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`6906adf`](https://github.com/pyreon/pyreon/commit/6906adf78bbac38802fdbd1829efcdc24ed25448), [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c), [`08bcee8`](https://github.com/pyreon/pyreon/commit/08bcee866ba0fbd0fbf876a1ecdf8e709a1244f3), [`b4d22e1`](https://github.com/pyreon/pyreon/commit/b4d22e1bf55775947b35e76b8f42a561a11483fd), [`6aef1c9`](https://github.com/pyreon/pyreon/commit/6aef1c91c0b8d30530cf36adaaf5ef7116ea9ad0), [`3524576`](https://github.com/pyreon/pyreon/commit/3524576b802b5365c1d1b58d02a225949d012309), [`a41c7f0`](https://github.com/pyreon/pyreon/commit/a41c7f08f9a950a4d2bbff0206e10491386d3d2a), [`310bf91`](https://github.com/pyreon/pyreon/commit/310bf91f6673d747a77e1996647673fce725d0db), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`817d232`](https://github.com/pyreon/pyreon/commit/817d23245ea8b00b1680a8d1fc6933d919cd0a0c), [`f4e5d4a`](https://github.com/pyreon/pyreon/commit/f4e5d4af5af609bbd98e6356a3491b9386109d59), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea), [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee), [`f31f903`](https://github.com/pyreon/pyreon/commit/f31f903baa6b09cbe66afa07a48202b7fcfe6c92), [`6eff04e`](https://github.com/pyreon/pyreon/commit/6eff04ee8bd5b35b2f981a6fa006dc00a15300f9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`1f751e7`](https://github.com/pyreon/pyreon/commit/1f751e77167667c463904f2cc4e12a7061743ed4), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`50fa51d`](https://github.com/pyreon/pyreon/commit/50fa51d062bd1bc260a72536ed1f49e585f78dfe), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656), [`8b3214b`](https://github.com/pyreon/pyreon/commit/8b3214bb6d8392493939513870b9ff7b52ecf8b5), [`db8c255`](https://github.com/pyreon/pyreon/commit/db8c255cea867d0bd092ab377629a47c5cdaaefe), [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f), [`22ca310`](https://github.com/pyreon/pyreon/commit/22ca310101833666295f7d941509b4c7467f89d0), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d73d237`](https://github.com/pyreon/pyreon/commit/d73d2370bc1ef349722eec6cdd73db686e733547), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15), [`d55ecbb`](https://github.com/pyreon/pyreon/commit/d55ecbb061f0599836fc4385b5d694854e47a935), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`760cbef`](https://github.com/pyreon/pyreon/commit/760cbefcbbd7378413f1020a1b33740c60b0ec5e), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`e883da2`](https://github.com/pyreon/pyreon/commit/e883da2c5a4e37e2c886b2399c28ae31e27c5d61), [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe), [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f), [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5), [`764069d`](https://github.com/pyreon/pyreon/commit/764069d69b1e75603d5123199ea845c5c48a51f0), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66), [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194), [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14), [`eab5598`](https://github.com/pyreon/pyreon/commit/eab5598203c2973217cf815a47c7a27567e268fa), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`f8601a1`](https://github.com/pyreon/pyreon/commit/f8601a1910062b979ad49cfc2204cd3bfc11b011), [`6ea59b1`](https://github.com/pyreon/pyreon/commit/6ea59b115639d71b3645b267c9572185a9d52a63), [`24bbbfd`](https://github.com/pyreon/pyreon/commit/24bbbfded6d857f8c638da7d059c6eadf13bb977), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984), [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2), [`9bdd9e4`](https://github.com/pyreon/pyreon/commit/9bdd9e4fcc36a841cf57e0e907a925fd402013c7), [`abc4561`](https://github.com/pyreon/pyreon/commit/abc45618892cbbcf375bc856656699f7d3515af6), [`d5bc305`](https://github.com/pyreon/pyreon/commit/d5bc3050a472edddae91df05c2b6b19c06efeff4), [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`b441a1d`](https://github.com/pyreon/pyreon/commit/b441a1d2ba7013a6690cfce4dbbd5015c247f60c), [`5d3e94b`](https://github.com/pyreon/pyreon/commit/5d3e94b2c733696fef6ac0498a8b0a810901016d), [`bd75ce2`](https://github.com/pyreon/pyreon/commit/bd75ce2c2c44c44759197de1fccdc78f013c3bce), [`38ab691`](https://github.com/pyreon/pyreon/commit/38ab691ed91a14391fbe0138327d1748c246c170), [`71fe560`](https://github.com/pyreon/pyreon/commit/71fe5608b1d95b7df6f550281a278290e33a0f90), [`15434f5`](https://github.com/pyreon/pyreon/commit/15434f55159337beada1cb7526aa956abcbd2de9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`6c04b2a`](https://github.com/pyreon/pyreon/commit/6c04b2a86fd20c1837c134a40cc7fc82c5975582), [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d), [`10adf79`](https://github.com/pyreon/pyreon/commit/10adf79a515a7852d357099e22ff75b6d9ba8cc8), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574)]:
  - @pyreon/native-compiler@0.54.0

## 0.53.0

### Minor Changes

- [#3845](https://github.com/pyreon/pyreon/pull/3845) [`3de1c68`](https://github.com/pyreon/pyreon/commit/3de1c68b460f1f83deb9988192dfa4000ffb25b0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `@pyreon/validate` / `@pyreon/validation` native lowering moves out of `@pyreon/native-compiler` into the packages themselves (`@pyreon/validate/native-plugin`, `@pyreon/validation/native-plugin`). The compiler no longer names either package in its source (boundary baseline: `@pyreon/validate` 5 -> 0, `@pyreon/validation` 8 -> 0). Ownership follows activation: `@pyreon/validation` owns the `zodSchema` / `valibotSchema` / `arktypeSchema` recognizers and the shared schema model (walker, Swift / Kotlin emitters, URL rules, form validators, response-type evidence); `@pyreon/validate` owns `s.object`, `withField` and `safeParse`, and registers the shared model under its own plugin name, so neither needs `requires` (discovery only sees an app's DECLARED dependencies). Emitted Swift and Kotlin are byte-identical for every golden entry (964; 22 more validate fixtures were recorded from the parent compiler first, covering the schema paths the corpus never reached; none updated).

  `@pyreon/native-compiler` gains four library-agnostic module-level seams, exported through `@pyreon/native-compiler/plugin-api`: `topLevel` + `items` (the open `ExtModuleItem`: a plugin's own file-scope declaration, emitted in a plugin-declared slot, with a `legacyList` hash lane, value/type `bindings` and `fieldValidators` a `useForm({ schema })` reads), `methodCalls` + `exprs` (the open `ext-expr` node, rendered, typed, renamed and hashed by its owner; the key `'*'` sees every method call), `refineStructs` (decode types settled from items) and `finishModule`. `ParseResult.fieldMetas` / `zodSchemas` and the `schema-validate` expression kind are gone (`moduleItems` / `ext-expr`); the plugin-api also exports the pure spelling helpers the emitters share with plugins (`KOTLIN_INT`, `swiftCodingKeysLines`, `localBase`, `kotlinMember`).

  Behaviour changes: a bare `transform()` / `createCompiler()` with no discovery no longer lowers schemas (load the plugins yourself; `pyreon-native` discovers them and `--no-plugins` turns them off); the Tier-2 declines (`withField`, `zodField`, …) now require the call to be imported from the package; the `useForm({ schema })` "no declaration" warning names its libraries from the loaded plugins; a rename for a value/type clash can no longer land on a name a nested schema already takes. `@pyreon/lathe`'s native verifier loads the project's own `@pyreon/validate` / `@pyreon/validation` plugins before compiling generated output.

### Patch Changes

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Complete package-owned native compilation with optional plugins for reactivity, attrs, styler, rocketstyle and kinetic-presets. Factory recognition and native rewrites live in their owning packages; generic state, JSX, theme and style operations remain shared compiler services. The CLI discovers each package independently, and the multiplatform contract gate requires a published plugin for every package that advertises native lowering.

  Programmatic native compilation must load the owning package plugins. Style factory definitions now use generic module items instead of the former styledComponents, rocketstyleComponents and attrsComponents parse-result arrays. Reactivity aliases bind to core state operations, while the kinetic factory consumes the preset package's own imported vocabulary. Mark native compiler peers optional in a11y and sync so web consumers do not install compiler tooling.

  Upgrade: update the compiler and package plugins together to the next minor release. Plugin descriptors must pin `apiVersion: 2`; API 1 (including old plugins importing the legacy runtime version constant) is rejected before compilation. Migrate style definition arrays to generic module items. The workspace fixed release group advances every optional compiler peer to the same minor.

  Discover installed runtime and peer plugin dependencies without traversing dependency development tools. Plain Mode imports activate the reactivity owner before generated signal/computed imports are compiled.

- Updated dependencies [[`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`87879d0`](https://github.com/pyreon/pyreon/commit/87879d0a04b5e221482693596cff0f7352c1e3ed), [`4b207a7`](https://github.com/pyreon/pyreon/commit/4b207a7c56938fc326b79dae1d381b7af53c8681), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`792e27e`](https://github.com/pyreon/pyreon/commit/792e27ef09c9b3dcc88c85a7ab6d969f60388848), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`6df4450`](https://github.com/pyreon/pyreon/commit/6df4450bb57c834997796f8f37c59bae3e743d74), [`9fed8dc`](https://github.com/pyreon/pyreon/commit/9fed8dc5982d850bf09a0d0afa95b6d0fc7e8bae), [`1ce711d`](https://github.com/pyreon/pyreon/commit/1ce711d63e715110f614fcc423530eb13ceee43a), [`f7b64d9`](https://github.com/pyreon/pyreon/commit/f7b64d9164eb34d202e3d84b0c729a8d6918a359), [`3ec86b7`](https://github.com/pyreon/pyreon/commit/3ec86b7d4fce4c2c2c19ae233e5387d112b97a9a), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`a110468`](https://github.com/pyreon/pyreon/commit/a1104680b3cf44b9d062ee4906b76a3ff09b2634), [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`cf21221`](https://github.com/pyreon/pyreon/commit/cf21221e4249823a8fd04be8601168817045f6eb), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`ed1e29d`](https://github.com/pyreon/pyreon/commit/ed1e29d20c98d7c6ae2c062c10aa73174afa35c3), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`2edea31`](https://github.com/pyreon/pyreon/commit/2edea31efd113364eebbd8fcc3150d730acd44a0), [`9b84418`](https://github.com/pyreon/pyreon/commit/9b844189403ed062150edff9999d2cae7838f430), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`4843a55`](https://github.com/pyreon/pyreon/commit/4843a55073c4a743522a98f86e5c35223f13c9a4), [`3de1c68`](https://github.com/pyreon/pyreon/commit/3de1c68b460f1f83deb9988192dfa4000ffb25b0), [`ace7751`](https://github.com/pyreon/pyreon/commit/ace7751243383689888779369e45420f62960e25)]:
  - @pyreon/native-compiler@0.53.0

## 0.52.0

### Minor Changes

- [#2798](https://github.com/pyreon/pyreon/pull/2798) [`e56b865`](https://github.com/pyreon/pyreon/commit/e56b865f08946b7f848906bf2562911fa7f95066) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Derive the native compiler's web-only warning set from the package manifests

  Importing a web-only `@pyreon/*` package into shared source is meant to warn at
  parse time, naming the `<Web>` escape hatch. Four packages — `@pyreon/url-state`,
  `@pyreon/head`, `@pyreon/hotkeys` and `@pyreon/feature` — declared
  `multiplatform: { tier: 'web-only' }` but were absent from the compiler's
  hand-written `WEB_ONLY_PACKAGES` literal, so importing one produced **no
  diagnostic at all**: the call emitted verbatim and the native build failed with
  `cannot find 'x' in scope`, pointing nowhere near the cause.

  The set is now derived from the manifests (`tier === 'web-only'` and no
  `nativeFrontend`) and regenerated by `check-multiplatform-tier`, which gates that
  it stays in sync. The hand-written list had already been repaired twice by hand —
  `@pyreon/sync` and `@pyreon/rich-text` were missing, `@pyreon/toast` went stale
  the other way once its core lowered — each time with a comment recording the
  incident rather than closing the class.

  A cross-check test existed but ran in one direction only (every compiler entry
  must declare web-only), and its comment waved the other direction through as
  acceptable. That was the direction that shipped the bug; it now asserts equality.

  Two supporting changes:

  - `multiplatform` gains an optional `nativeFrontend` field for packages that
    lower part of their surface. The three-value tier vocabulary could not express
    partial crossing, which is what made `@pyreon/toast` go stale. `toast`, `a11y`,
    `query` and `validation` now declare it.
  - The blanket warning defers to `UNLOWERED_PYREON_MODULES`, the finer per-symbol
    mechanism, so packages covered there (`validate`, `validation`, `http`, `rx`)
    warn exactly once with their specific advice instead of twice.

  `@pyreon/query` and `@pyreon/validation` also had factually stale rationales:
  query's said native fetching is `useFetch/PyreonFetch` although `PyreonQuery`
  shipped and `useQuery` is lowered, and validation's said per-validator lowering
  was "not shipped" although the Gap-4 schema forms emit native validators.

  ## Lower `@pyreon/validate`'s `s` DSL to native validators

  A top-level `const X = s.object({ … })` declaration now emits a Swift `Codable`
  struct and a Kotlin `data class`, each with `parse` / `safeParse` and real
  constraint enforcement — from the same source, on both targets. Before this,
  `@pyreon/validate` had no native story at all: a native app could not validate
  data, and the schema emitted verbatim.

  It reuses the existing Gap-4 schema pipeline (recognizer → IR → per-target
  emit) rather than adding a second one. The only structural difference from
  zod / valibot / arktype is that `s.object({ … })` arrives with no wrapper call —
  it already IS a Standard Schema — so the shared walker's `schemaFn` became
  nullable instead of being copied.

  Scope, stated plainly: the DECLARATION form lowers. Inline uses
  (`s.string().parse(x)`), the JIT, JSON-schema export and the v1/mini compat
  surfaces stay web, and still warn.

  The recognizer gates on the IMPORT, not the bare name: `zodSchema(...)` is a
  distinctive wrapper but a lone `s` is not, and claiming it would silently
  rewrite a user's own binding.

  ## Native router: implement the `query` it has always advertised

  `PyreonRouter`'s header has listed `query` (typed search params) since the C1
  scaffold on BOTH platforms, and neither implemented it. Worse than missing: a
  path carrying `?…` was handed to `matchPath` whole, so `/users/42?tab=a`
  captured `id == "42?tab=a"` and a static route stopped matching altogether.
  Every deep link with a query string — an OAuth callback, a shared link — hit
  that, on iOS and Android alike.

  Both routers now parse the query alongside `params`, in the same step, so the
  two always describe one navigation. New surface, identical on each side:
  `query`, `setQueryParam(key, value)` (replace semantics — changing a filter must
  not add a back-stack entry per keystroke), plus `splitPathAndQuery` /
  `parseQuery` / `serializeQuery`. `parseQuery` follows `URLSearchParams`: a bare
  key is present-with-empty-value, a repeated key keeps the last. `serializeQuery`
  sorts, so the rewritten URL is stable. The query survives an unmatched path — a
  404 page usually needs the parameters it was called with.

  ## `useUrlState` lowers to the native router's search parameters

  `const q = useUrlState('q', 'all')` now binds one search parameter on iOS and
  Android, from the same source: `q()` reads and `q.set(v)` writes, exactly as on
  the web. Built on the router `query` support above.

  The helper type is emitted INLINE rather than shipped as a co-located runtime,
  because it needs the ACTIVE router — a standalone runtime would have to import
  PyreonRouter and stop being self-contained. Same reasoning as `PyreonSchemaError`.

  Scope: string-valued keys with literal arguments. A non-string default declines
  WITH a reason rather than coercing silently, and a non-literal key declines
  because it cannot be baked into the emit — the conservative rule `useFetch`
  applies to its URL and `useStorage` to its key. History entries, `popstate`,
  `batchUrlUpdates` and the pluggable serializers stay web.

  ## `<Transition name>` resolves to a native transition instead of always fading

  The native `<Transition>` emit ignored `name` and animated every show/hide as a
  fade. An author who wrote a slide-up got a fade on device — and because an
  animation still played, nothing looked broken enough to investigate.

  `name` is the Vue-style prop `@pyreon/runtime-dom`'s Transition already honours
  on the web, and `@pyreon/kinetic` ships its presets under the same vocabulary,
  so it is the one shape an author writes once. `fade` · `scale-in` · `slide-up` ·
  `slide-down` · `slide-left` · `slide-right` now map to SwiftUI transitions and
  Compose enter/exit pairs respectively. An unknown name still falls back to a
  fade — a custom CSS animation has no native translation, and a fade beats
  refusing to compile — and a `<Transition>` with NO name emits byte-identically
  to before.

  `kinetic()` itself stays web: the chainable class/style factory has no native
  model. What crosses is the preset vocabulary.

  ## An unlowered package's diagnostic names ITS alternative

  `@pyreon/table` was told it "renders via the DOM / a browser-only library".
  TanStack Table is HEADLESS — that claim is simply false — and the message
  stopped short of naming the native answer this package's own manifest states.

  It now says the real thing: the row model (`getRowModel` / `getVisibleCells` /
  `flexRender`) is a WEB render surface with no native analogue, while sort and
  filter state is ordinary logic to hold in signals and render with
  `<For each={rows}>` + `@pyreon/primitives`.

  The hook arc now reads the same per-package advice, so this improves every
  package that has an entry (rx, validate, permissions, storage, http, table) —
  not just the one that surfaced it.

- [#3648](https://github.com/pyreon/pyreon/pull/3648) [`cf64ac7`](https://github.com/pyreon/pyreon/commit/cf64ac738115998ade80f3c8ed984a2d109cbc17) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **`@pyreon/validate` — schemas are now immutable (copy-on-write). BEHAVIOUR CHANGE.** Every chainable method (`.min()`, `.email()`, `.refine()`, `.catch()`, `.field()`, `.describe()`, …), every `@pyreon/validate/mini` action, `schema.check(...)` and `pipe()` now return a NEW schema and never mutate the receiver. Previously they pushed onto the receiver and returned it, so `const name = s.string().min(1); s.object({ name: name.max(3) })` silently tightened every other schema sharing `name` — and, once one had been parsed, the result depended on parse order. Code that called a chain method for its side effect (`schema.min(2)` without using the return value) must now use the returned schema.

  `withField()` likewise returns a new schema instead of mutating its input: two labels on one shared base no longer overwrite each other, and frozen schemas no longer throw. A Pyreon schema is cloned; a Zod / Valibot / ArkType schema is wrapped in a transparent Proxy (ArkType stays callable).

  Also in `@pyreon/validate`:
  - `.uuid()` accepts RFC 9562 versions 1–8 plus the nil and max UUIDs (v6/v7/v8 were rejected).
  - `.ip()` / `.cidr()` / `validateIp` use a split-based IPv6 parser: compressed forms like `2001:db8::1:2` / `fe80::1:2:3` and embedded IPv4 (`::ffff:192.0.2.1`) are now accepted. New export `isIPv6`.
  - `.url()` accepts single-character hosts (`https://a`); it stays http(s)-only on purpose.
  - `formatErrorsByPath` and `toJsonSchema` no longer drop fields named `constructor` / `toString` / `__proto__`.
  - `toFormValidator` supports async schemas: it returns a Promise of the error record when the schema is async (return type widened to `Record | Promise<Record>`).
  - `parseReactive` / `parseReactiveAsync` are typed with the schema's output (`ParseResult<Output<S>>`) instead of `unknown`.
  - `watchValid` now reports validity for async schemas once they settle (it never called back before).
  - New `configure({ jit: false })` for CSP without `'unsafe-eval'`; a refused `new Function` is also remembered after the first failure (one dev warning, no CSP violation per schema).
  - An async `.refine()` inside an object/array now files its issue at the field path (it landed at the root), and is invoked once per parse instead of twice.
  - `@pyreon/validate/server`'s `isDisposableEmail` matches subdomains of a listed domain.
  - `safeParse` docs corrected: it returns `{ ok, value | issues }`, not Zod's `{ success, data | error }`.

  **`@pyreon/validation`:**
  - Error records (`issuesToRecord`, `standardSchemaToValidator`, all adapters) have a null prototype, so a field named `constructor` / `toString` / `__proto__` keeps its error (the form used to report it valid).
  - `valibotSchema(schema, fn)` and `arktypeSchema(schema)` infer the form's value type from the schema; an explicit type argument still works.
  - `zodSchema` / `zodField` validate synchronously when the schema is sync (falling back to `safeParseAsync` only when Zod reports an async schema), so a sync schema no longer allocates a Promise per validation.
  - `arktypeSchema` recognises ArkType's error collection by its brand instead of "any array with a `summary` key".

  **`@pyreon/compiler`:** the build-emitted `.url()` / `.uuid()` verdict regexes mirror the runtime's updated ones.

### Patch Changes

- [#2765](https://github.com/pyreon/pyreon/pull/2765) [`443a646`](https://github.com/pyreon/pyreon/commit/443a646875093e1987fbf4be56ffac934ba60c17) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Diagnosability round from an upstream report. `atlas scan`'s dual-instance refusal now prints the TWO resolved framework copies (path + version, extracted from the caught sentinel error's own `A:`/`B:` lines) — the summary alone said "align the versions" while withholding where the second copy lives, sending the reader into node_modules archaeology for a fact the error already carried. A message shape with no `A:`/`B:` lines degrades to the summary standing alone. Plus: `@pyreon/validate` and `@pyreon/validation` READMEs each open with an explicit not-to-be-confused cross-reference (near-identical names, different jobs — validator-you-use vs stack-wide contract/adapters — a documented conflation trap).

- [#2704](https://github.com/pyreon/pyreon/pull/2704) [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update external dependencies to latest across the workspace: tanstack query/virtual patches, tiptap 3.29.2, codemirror view 6.43.8, shiki 4.4.2, elkjs 0.12, yjs 13.6.32, MCP SDK 1.30, oxc 0.143, magic-string 1.1.0, pragmatic-drag-and-drop 2.0.2, and tooling (vite 8.2.0, playwright 1.62.1 — both previously held back by upstream bugs now fixed). `@pyreon/testing` widens its `@testing-library/jest-dom` peer to `^6.0.0 || ^7.0.0` (v7 verified). TypeScript stays capped `<7.0.0` (TS7 removed the classic Compiler API); `@tanstack/table-core` stays on v8 (v9 is a structural API rewrite that would break `@pyreon/table`'s public options surface — tracked as its own migration).

- [#3674](https://github.com/pyreon/pyreon/pull/3674) [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: filled in manifest `api[]` gaps against each package's real `src/index.ts` exports. No runtime behavior changes.

  Notable additions: `@pyreon/hooks`'s 10 web-half hooks that had no manifest entry (`useGeolocation`, `useMap`, `useWebSocket`, `useAuth`, `usePush`, `usePayments`, `useDatabase`, `useCrashReporter`, `useAppState`, `setCrashTransport`); `@pyreon/http`'s typed error hierarchy, URL/transport utilities, and `defineEndpoint`; `@pyreon/router`'s active-router, link-classification, redirect-safety, and loader-serialization utilities; `@pyreon/reactivity`'s `registerSingleton`/context-owner APIs and `defineCrossModuleState`; `@pyreon/core`'s `Defer`, `registerErrorHandler`/`reportError`, `isClient`/`isServer`; `@pyreon/zero`'s theme system, locale runtime, `Meta`, typed-routes codegen, and `generateRssFeed`; `@pyreon/zero-content`'s remaining docs components (`Details`, `Tabs`, `PropTable`, `APICard`, `CompatMatrix`, `PackageBadge`, `Mermaid`, `Math`, `Sidebar`, `Breadcrumbs`, `PrevNext`, `Toc`, `Playground`, `Search`/`useSearch`, `getEntry`/`getEntries`); `@pyreon/form`'s `<Form>`/`<Submit>` components; smaller additions to `@pyreon/store`, `@pyreon/validate`, `@pyreon/validation`, `@pyreon/a11y`, `@pyreon/i18n`, `@pyreon/code`, `@pyreon/feature`, `@pyreon/charts`, `@pyreon/hotkeys`, `@pyreon/virtual`, `@pyreon/sync`, and `@pyreon/server`.

  Also corrected an inaccurate claim in `@pyreon/zero`'s `i18nRouting` manifest entry: it said components read the detected locale via `createLocaleContext`, but nothing in the framework reads `req.__localeContext` back out today — the working app-facing API is `useLocale()`/`setLocale()`. Verified `@pyreon/reactivity`'s `onCleanup` documentation is accurate (not outdated as initially suspected) via `effect.test.ts`'s explicit "onCleanup outside an effect is a silent no-op" test.

  `packages/tools/mcp/src/api-reference.ts` is the generated output of `bun run gen-docs` reflecting the above.

- [#2822](https://github.com/pyreon/pyreon/pull/2822) [`b1f9914`](https://github.com/pyreon/pyreon/commit/b1f991412dbd53cb2e943678aadbe89a6dfdb513) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native schema validation accepted data the web rejects

  Two constraints resolved differently on device, both in the ACCEPTING
  direction — the wrong way for a validator to be wrong.

  **`.regex()` was silently dropped.** The constraint walker recognised
  min/max/email/url/uuid and had no `regex` arm, so the modifier fell through
  its `else if` chain: the field emitted with only a type guard, no check and
  no diagnostic. A schema that rejects `"Not A Slug!"` on the web accepted it
  on device.

  **`.url()` parsed instead of validating.** `URL(string:)` and
  `java.net.URI(...)` are permissive parsers; measured against zod, four of six
  cases diverged and every one of them accepted something the web denies —
  `"not a url"`, `"x.com"` and `"/relative"` all passed. Requiring a scheme
  reproduces zod's rule (an absolute URL) while still accepting `mailto:` and
  `ftp://` as zod does. All six now agree.

  The regex arm is deliberately conservative. JS, NSRegularExpression and
  java.util.regex agree on the common syntax — anchors, classes, quantifiers,
  groups, alternation — and diverge on the rest, so a pattern carrying a
  non-portable flag (anything but `i`), lookbehind, a named group or a Unicode
  property escape declines BY NAME. A declined field is no worse off than it
  was; it is just no longer silent. Both targets test for a partial match,
  which is what `RegExp.test()` does on the web.

  **The diagnostic contradicted the emit.** `zodSchema` warned "has NO native
  lowering … the native build fails with `cannot find 'zodSchema' in scope`",
  printed directly above the native struct it was denying, with advice sending
  the author to a `<Web>` escape hatch for code that works. A top-level
  `zodSchema(...)` / `valibotSchema(...)` / `arktypeSchema(...)` declaration
  now suppresses it, decided in the same syntactic pre-scan `@pyreon/validate`
  already uses because the warn pass runs before schemas are recognised. An
  import with no such declaration still warns.

  Measured against zod rather than mirrored between the two targets: the web
  arm is `@pyreon/validation`'s `native-parity.test.ts`, and the emitted
  Swift and Kotlin both compile on the real toolchains.

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

## 0.51.0

### Patch Changes

- Every package manifest now declares its MULTIPLATFORM story as data: (4e53471)
  `multiplatform: { tier: 'shared' | 'service-backend' | 'web-only', rationale }`
  (a discriminated union — `web-only` REQUIRES the rationale sentence). The
  assignments transcribe the classification the multiplatform docs and the PMTC
  compiler's own `WEB_ONLY_PACKAGES` registry already maintain, and the new
  `check-multiplatform-tier` gate (validate-fast family) holds the contract:
  a manifest without a tier, a published package with neither manifest nor
  explicit exemption, a `web-only` without a rationale, or a stale generated
  tier table all fail CI — so a new package can never again silently default
  to web-only while the ecosystem advertises "one codebase, three targets".

  No runtime change in any package: manifests are docs-pipeline inputs and are
  stripped from published tarballs; every generated surface (llms, MCP
  api-reference, reference pages) is byte-identical.

## 0.50.0

### Patch Changes

- [#2452](https://github.com/pyreon/pyreon/pull/2452) [`b428e47`](https://github.com/pyreon/pyreon/commit/b428e47766cc3c8be381b85458782884a4e3d241) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `standardSchemaToValidator` sync fast-path: a synchronously-validating schema (zod/valibot/arktype sync trees, `@pyreon/validate`'s `s`) now returns the per-key error record **directly** instead of always wrapping in a Promise — no Promise allocation and no microtask hop per validation call (the keystroke path in `@pyreon/form`'s `validateOn`), and sync consumers stay sync. Genuinely async schemas still return a Promise. `SchemaValidateFn` always permitted both return shapes, so this is behavior-compatible for every awaiting caller.

  Also ships `bench/validation-bench.ts` (`bun run bench:validation`) — a process-isolated, correctness-gated wrapper-tax bench proving the adapter/bridge overhead over the raw zod/valibot/arktype call is ≈0 ns on valid paths (the only real cost is arktype failure-path issue normalization, paid on rejection only).

## 0.49.0

## 0.48.0

## 0.47.0

## 0.46.0

### Patch Changes

- [#2305](https://github.com/pyreon/pyreon/pull/2305) [`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs: fix 4 audit-found manifest inaccuracies that shipped wrong claims to AI assistants via MCP

  - **runtime-dom (safety-inverted):** `dangerouslySetInnerHTML` is intentionally RAW (React parity — developer owns sanitization); the manifest claimed it was sanitized. Also corrected: the Sanitizer API (`el.setHTML`) lives only in the `innerHTML` PROP sink (where it bypasses a custom `setSanitizer` policy), `sanitizeHtml()` itself is always the custom-or-DOMParser allowlist; `_bindText` is emitted for non-computed member chains too (with a `caller` 3rd arg preserving `this`), not "only a bare signal identifier"; KeepAlive's non-thunk `active={cond}` THROWS `TypeError` at mount (no `<Show when>`-style value normalization), it is not "captured once".
  - **validate:** `parseReactiveAsync` DOES supersede stale results (internal version counter — an awaited stale frame resolves to the latest run's verdict); the mistakes entry claimed the opposite. The true residual caveat is no AbortSignal (in-flight validators run to completion). Also updated the stale union prod-crash string (`member._runInto is not a function`, not `member["~standard"] is undefined`).
  - **router:** `onBeforeRouteLeave` called outside setup DOES register (unconditional `router.beforeEach`) — the real failure mode is a LEAKED guard (the `onUnmount` auto-removal never attaches), not "never registers". RouterView also accepts an optional `router` prop.
  - **hooks:** `useScrollLock`'s per-instance `isLocked` guard makes an extra `unlock()` a no-op — it can NOT release another component's lock; corrected to teach the real limitation (one instance holds at most one refcount unit and does not nest).
  - **validation:** schema libraries are detected by duck-typing `~standard` with zero dependency records — they are no longer declared as optional peer dependencies.
  - **compiler:** `_bind` is imported from `@pyreon/reactivity` (not runtime-dom/core).

- [#2259](https://github.com/pyreon/pyreon/pull/2259) [`c67cbb9`](https://github.com/pyreon/pyreon/commit/c67cbb9795c8f6cfed4669f34d7f726e26f0e10d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - chore: remove orphaned `peerDependenciesMeta` entries

  Both packages declared `peerDependenciesMeta` entries with no matching `peerDependencies`, which package managers materialize as inert optional `*` peers:

  - **@pyreon/validation** — `zod` / `valibot` / `arktype` marked optional-peer, but validation is library-agnostic and DUCK-TYPES the schema interface (`src/zod.ts`: type-only imports, "so we don't require zod as a hard dep"). It never imports them, so they are neither dependencies nor peers — they're devDependencies used only by validation's own adapter tests. The declaration was dead and misleadingly narrow (validation accepts ANY Standard Schema, not just these three).
  - **@pyreon/head** — `@pyreon/runtime-server` marked optional-peer, but it is already a real `dependencies` entry (`head/ssr` imports `renderToString` from it). The peer meta was redundant.

  No consumer-facing change: these entries were inert. Removing them makes the manifests accurate. The lockfile update is surgical (only the derived optional-peer records for these two packages).

- [#2243](https://github.com/pyreon/pyreon/pull/2243) [`87ba16e`](https://github.com/pyreon/pyreon/commit/87ba16e3dc9cfa44ef03f8e2cb229a3b6fd11d47) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(validation): `isStandardSchema` accepts callable schemas (raw ArkType works framework-wide)

  `isStandardSchema` bailed with `typeof value !== 'object'` before reading `~standard` — but **ArkType schemas are FUNCTIONS** (`type("string")(input)` validates) that also carry `~standard`. So a raw ArkType schema failed Standard-Schema detection, and every consumer that routes "is this a Standard Schema? then validate through it" (`@pyreon/store` / `@pyreon/state-tree` via `extractParseFn`, the `standardSchemaToValidator` bridge, `@pyreon/validate`, `@pyreon/feature`) silently SKIPPED validation for it — a store/state-tree declared with a raw ArkType schema either reported VALID while the schema would REJECT or threw at definition time (raw ArkType was unusable).

  The guard now accepts a value whose `typeof` is `object` **or** `function`, as long as it carries a well-formed `~standard.validate`. Purely additive: object schemas (Zod/Valibot) behave exactly as before; only a function-carrying-`~standard` (ArkType) is newly accepted, and a plain function without `~standard` is still rejected. The return type narrows from the deprecated `StandardSchemaShape` to the canonical `StandardSchemaLike` (identical type — no consumer cascade). The sibling bridges (`standardSchemaToValidator` / `wrapStandardSchema`) already invoked `schema['~standard'].validate` (the Standard-Schema entrypoint, not a Zod-specific `.safeParse`), so only DETECTION was broken.

  Regenerates the MCP api-reference validation region. Known residual (separate consumer bug, follow-up): `@pyreon/form`'s `resolveSchemaValidator` short-circuits `typeof === 'function'` before `isStandardSchema`, so a raw ArkType schema passed to `useForm({ schema })` is still mistreated as a `SchemaValidateFn`.

- [#2308](https://github.com/pyreon/pyreon/pull/2308) [`661a748`](https://github.com/pyreon/pyreon/commit/661a7485a93abb9fc64592e25c5214b0a27d8597) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(validation): discriminate Standard Schema results on `issues`, never on `'value' in r`

  `wrapStandardSchema` (the internal bridge behind `extractParseFn`) discriminated SUCCESS on the presence of a `value` key — but the Standard Schema spec's discriminant is `issues` ("if `issues` is undefined, validation succeeded"), and **valibot's FAILURE result carries BOTH** (`{ typed: false, value: <raw input>, issues: [...] }`).

  Consequence: a RAW valibot schema (Tier A.2 — passed directly, no `valibotSchema()` adapter) driving a schema-mode `defineStore({ schema })` (`@pyreon/store`) or `model({ schema })` (`@pyreon/state-tree`) was a **silent validation no-op** — `extractParseFn(v.object({ age: v.number() }))({ age: 'nope' })` returned `{ ok: true, value: { age: 'nope' } }`, so an invalid `set`/`patch` did NOT throw and wrote the raw invalid value into state (data corruption). Raw zod / arktype were unaffected (their failure results carry no `value` key); `@pyreon/form`/`@pyreon/feature` were unaffected (they route through `standardSchemaToValidator`, which already checked `issues` first).

  The discriminant now mirrors the proven-correct `standardSchemaToValidator`: failure iff `issues` is a non-empty array, success otherwise. The bug dates to the package's inception ([#910](https://github.com/pyreon/pyreon/issues/910)); it slipped because store/state-tree schema suites exercised raw ARKTYPE + the valibot ADAPTER, never raw VALIBOT (the "real library, one lib short" trap). Regression coverage now runs the full raw-library matrix (valibot + zod + arktype) at both the bridge and store/state-tree end-to-end levels.

## 0.45.0

## 0.44.0

### Patch Changes

- [#2150](https://github.com/pyreon/pyreon/pull/2150) [`38deec0`](https://github.com/pyreon/pyreon/commit/38deec0695ae616960966766e530e1b42d138ed1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Release-audit low-tier hardening:

  - **`@pyreon/validation`**: the Standard-Schema issue-path → dot-string flattening existed as five inline copies (`standardSchemaToValidator`, `wrapStandardSchema`, and the zod/valibot/arktype adapters) — identical by luck, not construction; every consumer (form's schema-error routing, store/state-tree parse errors) keys on that exact format, so a drifted copy would silently mis-route errors. Consolidated into ONE exported `flattenIssuePath()` (plain segments, `{key}` objects, mixed; absent/empty → `""` the whole-form key), used by all five sites and unit-locked.
  - **`@pyreon/lint`** (`pyreon/no-private-env-in-client`): computed `process.env[expr]` access is now reported — it is ALWAYS dead in the browser (bundler define-replacement rewrites static reads only; `process.env` itself is undefined client-side); it was silently skipped. The specs also exposed a pre-existing misclassification: `process.env[k]` with an identifier key was treated as a STATIC `.k` read and given the wrong guidance (`ZERO_PUBLIC_k`) — `node.computed` is the real discriminator. Computed `import.meta.env[expr]` stays exempt by design (Vite injects a real env object).

## 0.43.1

## 0.43.0

## 0.42.0

### Minor Changes

- [#2132](https://github.com/pyreon/pyreon/pull/2132) [`f2a5a26`](https://github.com/pyreon/pyreon/commit/f2a5a262b5b497e735c825678c2b7a86d55ec87a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/validation` is now the single canonical home for the Standard Schema contract. It owns `StandardSchemaV1<In,Out>` (the strict, spec-accurate type — promoted from `@pyreon/validate`'s superior definition), the lax `StandardSchemaLike` accept-type, `StandardSchemaResult<Out>`, and `StandardSchemaIssue` — and `@pyreon/validate` + `@pyreon/state-tree` now IMPORT them instead of re-declaring their own copies (which could drift). `@pyreon/validation`'s `InferSchema` is also now universal across strategies: it resolves the `~standard.types` phantom (zod/valibot/arktype/`s`) AND, for a schema that omits that optional phantom, the `validate` return — so `@pyreon/state-tree`'s `InferSchemaState` delegates to it with no regression. The legacy `StandardSchemaShape` is kept as a deprecated alias. (`@pyreon/zero` + `@pyreon/zero-content` keep their inline duck-typing — they sit above the fundamentals layer and can't depend on a fundamentals package.)

- [#2123](https://github.com/pyreon/pyreon/pull/2123) [`707e1be`](https://github.com/pyreon/pyreon/commit/707e1bee8455d0347dc13dd0f6845dd60971588e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/validation` is now the universal, library-agnostic validation gate. It **owns** the validation contract types (`ValidationError` / `ValidateFn` / `SchemaValidateFn`) and the Standard Schema bridge (`isStandardSchema`, `wrapStandardSchema`, and the new **`standardSchemaToValidator`**), and **no longer depends on `@pyreon/form`** — it has zero pyreon deps. The consumers (`@pyreon/form`, `@pyreon/store`, `@pyreon/state-tree`, `@pyreon/feature`) depend on validation, not the reverse. New exports: `standardSchemaToValidator` (raw Standard Schema → whole-object validator) plus `StandardSchemaLike` / `StandardSchemaResult` / `StandardSchemaIssue` types.

### Patch Changes

- [#2131](https://github.com/pyreon/pyreon/pull/2131) [`1a29fc3`](https://github.com/pyreon/pyreon/commit/1a29fc3d761b4facfe5e77d1503ffc3fd4f036e3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `InferSchema<S>` now resolves the field types of a **raw Standard Schema** (a `zod` / `valibot` / `arktype` object passed directly, without a `zodSchema()`-style wrapper). Standard Schema's `types` phantom is optional per the spec (`types?: { input; output }`), and the conditional matched a _required_ `types` — so it never hit for any real schema and every raw-schema consumer silently collapsed to the `Record<string, unknown>` fallback.

  This makes the universal-schema path in `@pyreon/store` and `@pyreon/state-tree` actually **strictly typed**: `defineStore(id, { schema: z.object({ … }), initial })` (raw schema, any Standard-Schema library) now infers its field types end-to-end, with no cast. The Pyreon-adapter path (`zodSchema(…)` via `_infer`) was already correct and is unchanged. Locked by `schema-infer.types.test.ts` (raw zod/valibot/arktype all infer their exact shape).

## 0.41.2

### Patch Changes

- Updated dependencies [[`3ebf924`](https://github.com/pyreon/pyreon/commit/3ebf924cff00ed5bfeb0a099f66f578409fe4c18)]:
  - @pyreon/form@0.41.2

## 0.41.1

### Patch Changes

- Updated dependencies [[`12ce8e7`](https://github.com/pyreon/pyreon/commit/12ce8e72ffeff8b692db698301431674f7f87c40)]:
  - @pyreon/form@0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [[`5a39b0a`](https://github.com/pyreon/pyreon/commit/5a39b0ac0042dfa2ff8d120aa3679dbe98742014)]:
  - @pyreon/form@0.38.0

## 0.37.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.36.0

## 0.35.0

### Patch Changes

- Updated dependencies [[`1f29c4b`](https://github.com/pyreon/pyreon/commit/1f29c4b9791e6ad96901ca0e2b90e5335b803895), [`ce49268`](https://github.com/pyreon/pyreon/commit/ce49268f21615478fe5544ce5ab385b74704c75d), [`bf6865c`](https://github.com/pyreon/pyreon/commit/bf6865c815e2ee4499995f9aba91591fa26a86f3), [`ac75935`](https://github.com/pyreon/pyreon/commit/ac7593520f4467cd7ba362178ee00ca7029794da)]:
  - @pyreon/form@0.35.0

## 0.34.0

### Patch Changes

- [#1611](https://github.com/pyreon/pyreon/pull/1611) [`038a58c`](https://github.com/pyreon/pyreon/commit/038a58c0f39a35ad4338f6d2596c33c47e4e30cc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal coverage hardening — documented `v8 ignore`s for genuinely-unreachable
  defensive guards (deepMerge's non-plain-input safety net, the plain-mode
  `config.state ?? {}` fallback that `model()` rejects upstream, the
  `snapshotValue` meta-guard already gated by `isModelInstance`, the nested-walk
  `applyPatch` non-instance guard) + a test for the `onValidationError`-suppressed
  patch path. No behavior change. Branches → 98.85%, S/F/L → 100%.
- Updated dependencies [[`038a58c`](https://github.com/pyreon/pyreon/commit/038a58c0f39a35ad4338f6d2596c33c47e4e30cc)]:
  - @pyreon/form@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.33.0

## 0.32.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.33.0

## 0.31.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.33.0

## 0.30.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.33.0

## 0.29.0

### Patch Changes

- Updated dependencies [[`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0)]:
  - @pyreon/form@0.33.0

## 0.28.1

### Patch Changes

- [#1210](https://github.com/pyreon/pyreon/pull/1210) [`9be0265`](https://github.com/pyreon/pyreon/commit/9be0265553ff756383b21f9c0ab556949d7cadb0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - test(coverage): bulk-bump 31 packages' `statements` threshold 94 → 95 (already passing)

  PR 1 of the "whole-repo coverage ≥ 95%" initiative (user-approved sequence:
  by-gap-size, start with quick wins).

  Every package in this bump is **already reporting ≥ 95% actual** per
  `bun scripts/check-coverage.ts`. Locking the configured threshold in
  match prevents regressions and lets the `Coverage (Full)` CI gate enforce
  the new floor.

  **No runtime changes, no test additions** — pure config update.
  Drift-detection in `BELOW_FLOOR_EXEMPTIONS` was triggered for two
  exemption entries (`@pyreon/code`, `@pyreon/kinetic`) which had been
  listed with `currentStatements: 94`; updated to 95 with the new reason
  documenting the lift.

  Packages bumped (current actual in parens):

  - @pyreon/attrs (100), @pyreon/coolgrid (100), @pyreon/table (100), @pyreon/toast (100)
  - @pyreon/rocketstyle (99.41), @pyreon/primitives (99.26), @pyreon/i18n (99.21), @pyreon/validation (99.12)
  - @pyreon/rx (98.45), @pyreon/kinetic (98.24), @pyreon/feature (98.11), @pyreon/head (97.97), @pyreon/flow (97.94), @pyreon/form (97.94), @pyreon/document-primitives (97.82), @pyreon/preact-compat (97.68), @pyreon/server (97.54), @pyreon/svelte-compat (97.42), @pyreon/validate (98.69), @pyreon/dnd (97.33)
  - @pyreon/query (96.79), @pyreon/mcp (96.52), @pyreon/unistyle (96.36) [already 95], @pyreon/reactivity (96.13), @pyreon/connector-document (96.05), @pyreon/react-compat (96.03) [already 95]
  - @pyreon/storage (95.6), @pyreon/permissions (95.38), @pyreon/url-state (95.13), @pyreon/runtime-dom (95.02), @pyreon/code (95.02), @pyreon/core (95.68), @pyreon/vite-plugin (95.32)

  Pre-existing CI failures NOT addressed in this PR (separate follow-ups):

  - @pyreon/sized-map: 0% reported by check-coverage.ts (test detection bug — Tier 5)
  - @pyreon/styler: 93.16% < 94% threshold (Tier 3)
  - @pyreon/ui-core: 90.94% < 94% threshold (Tier 4)
  - @pyreon/zero: 91.65% < 94% threshold (Tier 4)
  - @pyreon/runtime-dom: branches 85.78% < 88% threshold (Tier 6)

  Next PR (Tier 2): close the < 1pt gaps on charts, elements, hooks,
  hotkeys, lint, router, state-tree with focused test additions.

- Updated dependencies [[`9be0265`](https://github.com/pyreon/pyreon/commit/9be0265553ff756383b21f9c0ab556949d7cadb0)]:
  - @pyreon/form@0.28.1

## 0.28.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.33.0

## 0.27.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.27.1

## 0.27.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.33.0

## 0.26.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.26.3

## 0.26.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.26.2

## 0.26.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.26.1

## 0.26.0

### Minor Changes

- [#908](https://github.com/pyreon/pyreon/pull/908) [`0fd9852`](https://github.com/pyreon/pyreon/commit/0fd98527ff7ea8a06ef0b470a2a6e84fcd9eba81) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/store` adds a **schema-driven `defineStore` overload** that derives signals + types from a validation library — works with **every** validation library through two complementary tiers.

  ## API

  ```ts
  import { zodSchema } from '@pyreon/validation'
  import { defineStore, computed } from '@pyreon/store'
  import { z } from 'zod'

  const UserSchema = zodSchema(
    z.object({
      name: z.string().min(1),
      age: z.number(),
    }),
  )

  const useUser = defineStore('user', {
    schema: UserSchema,
    initial: { name: '', age: 0 },
    setup: ({ state, set, patch, reset }) => ({
      // state.name: Signal<string>   ← inferred from schema
      // state.age:  Signal<number>
      greet: computed(() => `Hello, ${state.name()}`),
    }),
  })

  const u = useUser()
  u.store.name() // Signal<string> read
  u.store.greet() // computed
  u.set({ name: 'Alice', age: 30 }) // full replace + validate
  u.patch({ age: 31 }) // partial merge + validate
  u.store.age.set(-1) // direct write — bypasses validation (escape hatch)
  ```

  ## Library support

  **Tier A.1 — First-party adapters** (existing in `@pyreon/validation`, extended in this release with `parse()`):

  - `zodSchema(zSchema)` — Zod (any version)
  - `valibotSchema(vSchema, v.safeParse)` — Valibot
  - `arktypeSchema(aType)` — ArkType

  **Tier A.2 — Standard Schema** (auto-detected via `'~standard'`, no adapter needed):

  - Zod 3.24+
  - Valibot 1.0+
  - ArkType 2.0+
  - Effect Schema 0.66+
  - Any future Standard Schema-compliant library

  **Tier B — User-authored adapter** (any other library, 5-10 lines):

  - yup, joi, ajv, io-ts, runtypes, Superstruct, custom validators

  ## What's new in `@pyreon/validation`

  `TypedSchemaAdapter` gains an optional `parse` method that returns the **coerced parsed value** (not just errors). This is what schema-stores need so that `z.string().default('Alice')` / `z.transform(...)` actually write the transformed value to signals. The existing `validator` field is unchanged — `@pyreon/form` consumers see no behavior change. The three first-party adapters (`zodSchema`, `valibotSchema`, `arktypeSchema`) all gained sync `parse` implementations.

  ## Validation contract
  - **`set(full)` and `patch(partial)` validate.** Invalid input throws (or invokes `onValidationError` if provided). State stays at its previous value on failure.
  - **Initial is validated once at defineStore-time.** Bad initial throws immediately (fail-fast). Schema defaults + transforms apply.
  - **Direct signal writes bypass validation.** `store.fieldName.set(v)` is an escape hatch for hot paths (~50-200µs per zod parse). For guaranteed validation, route through `set`/`patch`.
  - **Async validators are unsupported.** Schemas whose validator returns a Promise are rejected at defineStore-time. Use `@pyreon/form` for async refinements.
  - **Reserved key check.** Schema fields cannot collide with reserved `StoreApi` method names (`set`, etc.) — throws at construction with named key.

  ## What this PR does NOT do
  - Existing `defineStore(id, setupFn)` API is **unchanged**. Schema mode is a purely additive overload.
  - No new package dependency (`@pyreon/store` keeps its existing `@pyreon/reactivity`-only dep tree). Schema detection is duck-typed at runtime — `'_infer' in schema` for Tier A.1, `'~standard' in schema` for Tier A.2. The type-level `InferSchema<S>` helper has no runtime cost.
  - Top-level fields only get signals. Nested objects stay as values inside the parent signal (use `patch({ nested: {...} })` to mutate) — recursive signal-ization would require library-specific introspection.

  ## Test coverage

  27 new specs (cross-library matrix: zod adapter, valibot adapter, arktype adapter, raw zod via Standard Schema, user-authored adapter) covering: type-level inference, per-field signal reads, validated `set`/`patch`, `reset` to parsed initial, schema defaults/transforms, direct-write escape hatch, async-rejection, reserved-key collision, setup/field collision, `onValidationError` suppression, plugin compat, `subscribe` + `onAction` integration, singleton semantics. All 92 existing store tests + all 40 existing validation tests still pass. Bisect-verified-with-restore: disabling the schema-mode dispatch branch fails all 27 new specs; restored → 119/119 green.

### Patch Changes

- [#910](https://github.com/pyreon/pyreon/pull/910) [`814dd46`](https://github.com/pyreon/pyreon/commit/814dd4649c83f044ef5754b73fdc20e4e037524d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/state-tree` re-architected to mirror MobX-State-Tree's chainable `.views().actions()` shape, with first-class **schema validation** and **async actions out of the box**.

  ## BREAKING CHANGE

  The single-config form `model({ state, views, actions })` is **REMOVED**. Use the chainable form:

  ```ts
  // Before
  model({
    state: { count: 0 },
    views: (self) => ({ doubled: () => self.count() * 2 }),
    actions: (self) => ({ inc: () => self.count.update((n) => n + 1) }),
  })

  // After
  model({ state: { count: 0 } })
    .views((self) => ({ doubled: () => self.count() * 2 }))
    .actions((self) => ({ inc: () => self.count.update((n) => n + 1) }))
  ```

  Migration is mechanical: `state` stays inside `model(...)`; `views` and `actions` keys move to chained `.views(...)` / `.actions(...)` calls verbatim. Behavior of each factory is unchanged. Empty `views: () => ({})` can be dropped.

  ## What's new

  ### Schema mode — `model({ schema, initial? })`

  Accepts a `TypedSchemaAdapter` (`zodSchema(...)` / `valibotSchema(...)` / `arktypeSchema(...)`) OR a Standard Schema-compliant instance (zod 3.24+, valibot 1.0+, arktype 2.0+, Effect Schema, ...). Field types inferred end-to-end; every write validated through the schema.

  Schema-mode instances expose **five validated mutation helpers** with bare names matching `@pyreon/store`'s `SchemaStoreApi`:

  ```ts
  u.set({ ...full }) // full replace, validated
  u.patch({ name: 'Bob' }) // shallow merge, validated
  u.deepPatch({ prefs: { theme: 'dark' } }) // recursive merge — keeps siblings
  u.update('items', (items) => items.filter((x) => x.id !== id)) // transform one field
  u.reset() // restore parsed initial
  ```

  Direct signal writes (`self.field.set(v)`) bypass validation by design — the documented escape hatch.

  **Reserved-name check** — in schema mode, schema field names AND chained `.views()` / `.actions()` keys cannot collide with `set` / `patch` / `deepPatch` / `update` / `reset`. The runtime throws at `.create()` time with a clear error naming the colliding key. Plain mode (no schema) has no installed helpers, so user actions named `reset` / `set` etc. still work in plain models.

  ### Chainable `.views()` / `.actions()`

  Each call returns a NEW `ModelDefinition` (immutable builder). Subsequent factories see prior views + actions via `self`. Order semantics: views run before actions in the lifecycle.

  ### Async actions — out of the box

  Actions can be `async`; the runtime detects Promise returns and propagates them through the middleware chain. No `flow()` / `yield` wrapper. Middleware that wants completion does `await next(call)`.

  ## Step 0 — helper extraction (`@pyreon/validation` patch)

  Moved schema-detection helpers from `@pyreon/store` to `@pyreon/validation` so both `@pyreon/store` (schema mode) and `@pyreon/state-tree` (schema mode) share them. New module: `packages/fundamentals/validation/src/schema.ts` exporting `extractParseFn`, `wrapStandardSchema`, `isPyreonAdapter`, `isStandardSchema`, `formatIssues`, `InferSchema<S>`, `SchemaIssue`, `SchemaParseResult<T>`, `StandardSchemaShape<T>`, `PyreonAdapterShape<T>`. `@pyreon/store` now imports from validation.

  ## Why patch on store (not minor)

  The store change is purely an internal refactor — helpers moved out, public API unchanged. All 130 existing store tests pass without modification. Bundle shrinks slightly (helpers move out, validation grows by the same amount). Tagged as `patch` rather than `minor` because no consumer-visible surface changed.

- Updated dependencies [[`fd3422c`](https://github.com/pyreon/pyreon/commit/fd3422cfec1d48c8b382f8512ed44f8256887931), [`745fd63`](https://github.com/pyreon/pyreon/commit/745fd63c3ce97d0eb7bab37fa85ae40ed8c1c9bd)]:
  - @pyreon/form@0.33.0

## 0.25.1

### Patch Changes

- [#902](https://github.com/pyreon/pyreon/pull/902) [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship source maps in published tarballs.

  Every `@pyreon/*` package now ships its `.js.map` and `.d.ts.map` files. The previous `!lib/**/*.map` exclusion in each package's `files` array left every emitted JS file pointing at a `//# sourceMappingURL=*.map` that wasn't actually published — causing Vite (and other bundlers) to log a "Failed to load source map" warning per file on every cold dev start. Real bug in shipped tarballs, not just dev-noise theory.

  The fix is shipping the maps. They make framework stack traces readable: `at mountChild (node_modules/@pyreon/runtime-dom/src/nodes.ts:147)` instead of `at e (node_modules/@pyreon/runtime-dom/lib/index.js:1:42857)`. This matters most when a user hits a framework bug, opens devtools, or sees an unreadable production error from a server-side render. Sentry / Bugsnag / Rollbar can also translate framework frames using the shipped maps; without them, the framework's part of every captured stack stays opaque.

  Cost: ~350KB-1MB per package in `node_modules`. Bundlers (Vite, Webpack, Rollup, esbuild) strip source maps from production builds automatically; they never reach end users. Every comparable library (React, Vue, Solid, Preact, Svelte, TanStack) does this.

  No API changes. The `check-distribution` CI gate inverts to enforce the new contract (maps must be present, not absent).

- Updated dependencies [[`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e)]:
  - @pyreon/form@0.25.1

## 0.25.0

### Patch Changes

- Updated dependencies [[`6075127`](https://github.com/pyreon/pyreon/commit/60751278894a6ff843c0f6f6c4894c76bcb6a720)]:
  - @pyreon/form@0.25.0

## 0.24.6

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.24.6

## 0.24.5

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.24.5

## 0.24.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.24.4

## 0.24.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.24.3

## 0.24.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.24.2

## 0.24.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.24.1

## 0.24.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.23.0

## 0.22.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.21.0

## 0.20.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies [[`7f26cd7`](https://github.com/pyreon/pyreon/commit/7f26cd78d74db8237aa6261a11965325d944f1ca)]:
  - @pyreon/form@0.16.0

## 0.14.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.14.0

## 0.13.0

### Patch Changes

- [#261](https://github.com/pyreon/pyreon/pull/261) [`72b2023`](https://github.com/pyreon/pyreon/commit/72b2023609bf539e804f64dbefcf2586edf7162f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Triaged safe changes from architecture review PR [#260](https://github.com/pyreon/pyreon/issues/260):

  - **hotkeys**: detach global `keydown` listener when last hotkey unregisters (prevents listener accumulation across component remounts)
  - **code**: new `useEditorSignal()` hook — wraps `bindEditorToSignal` with `onUnmount` auto-cleanup (eliminates manual `dispose()` calls)
  - **form**: `ValidateFn` accepts optional `AbortSignal`; `useForm` creates per-cycle `AbortController` cancelled on unmount (prevents orphaned async validators)
  - **validation**: `zodSchema()` / `valibotSchema()` / `arktypeSchema()` return `TypedSchemaAdapter<TValues>` with `.validator` and phantom `_infer` type for compile-time field name validation. `useForm({ schema })` accepts both the new adapter and plain `SchemaValidateFn` (backward compatible).

  Dropped from the original PR: onCleanup LIFO ordering change (breaking behavioral change), circular effect detection (redundant with batch), SSR streaming backpressure (architecturally wrong implementation).

- Updated dependencies [[`72b2023`](https://github.com/pyreon/pyreon/commit/72b2023609bf539e804f64dbefcf2586edf7162f)]:
  - @pyreon/form@0.13.0

## 0.12.15

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.12.15

## 0.12.14

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.12.14

## 0.12.13

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.12.13

## 0.12.12

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.12.12

## 0.12.11

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.12.11

## 0.9.0

### Minor Changes

- ### Improvements
  - Upgrade to pyreon 0.7.5 (jsx preset, all JSX types accept undefined)
  - Use @pyreon/typescript preset (no local jsx override needed)
  - Complete documentation: 18 package READMEs, 18 docs/ files, llms.txt
  - Update AI building rules with document generation patterns

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.13.0

## 0.8.0

### Minor Changes

- [`075dd4f`](https://github.com/pyreon/fundamentals/commit/075dd4fe4a325fe5a5637a68e209dffe665bb84e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ### Improvements
  - Upgrade to TypeScript 6.0 and pyreon 0.7.3
  - Switch to @pyreon/typescript for tsconfig presets
  - Full exactOptionalPropertyTypes compliance
  - Security: add sanitization across all document renderers (XSS, XML injection, protocol validation)
  - Fix WebSocket.send() type for TS 6.0
  - Clean up conditional spreading now that core 0.7.3 accepts undefined on JSX attrs

### Patch Changes

- Updated dependencies [[`075dd4f`](https://github.com/pyreon/fundamentals/commit/075dd4fe4a325fe5a5637a68e209dffe665bb84e)]:
  - @pyreon/form@0.13.0

## 0.7.0

### Minor Changes

- [`deb9834`](https://github.com/pyreon/fundamentals/commit/deb983456472cc685d80e97b21196588af53b502) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ### New package

  - `@pyreon/document` — universal document rendering with 18 node primitives and 14 output formats (HTML, PDF, DOCX, XLSX, PPTX, email, Markdown, text, CSV, SVG, Slack, Teams, Discord, Telegram, Notion, Confluence/Jira, WhatsApp, Google Chat)

  ### Fixes
  - Fix DTS export paths — bump @vitus-labs/tools-rolldown to 1.15.4 (emitDtsOnly fix)
  - All packages now produce correct type declarations

### Patch Changes

- Updated dependencies [[`deb9834`](https://github.com/pyreon/fundamentals/commit/deb983456472cc685d80e97b21196588af53b502)]:
  - @pyreon/form@0.13.0

## 0.6.0

### Minor Changes

- [`5610cdf`](https://github.com/pyreon/fundamentals/commit/5610cdffb69022aacd44419d7c71b97bdcf8403f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ### New packages

  - `@pyreon/flow` — reactive flow diagrams with signal-native nodes, edges, pan/zoom, auto-layout via elkjs
  - `@pyreon/code` — reactive code editor with CodeMirror 6, minimap, diff editor, lazy-loaded languages

  ### Improvements
  - Upgrade to pyreon 0.6.0
  - Use `provide()` for context providers (query, form, i18n, permissions)
  - Fix error message prefixes across packages

### Patch Changes

- Updated dependencies [[`5610cdf`](https://github.com/pyreon/fundamentals/commit/5610cdffb69022aacd44419d7c71b97bdcf8403f)]:
  - @pyreon/form@0.13.0

## 0.13.0

### Minor Changes

- Add @pyreon/permissions (reactive type-safe permissions) and @pyreon/machine (reactive state machines). Update AI building rules.

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.13.0

## 0.13.0

### Minor Changes

- Add @pyreon/storage (reactive localStorage, sessionStorage, cookies, IndexedDB) and @pyreon/hotkeys (keyboard shortcut management). Add useSubscription to @pyreon/query for WebSocket integration. Upgrade to pyreon core 0.5.4. Convert all tests and source to JSX.

### Patch Changes

- Updated dependencies []:
  - @pyreon/form@0.13.0

## 0.1.0

### Minor Changes

- [#9](https://github.com/pyreon/fundamentals/pull/9) [`9fe5b51`](https://github.com/pyreon/fundamentals/commit/9fe5b51868c50c3bcab1961f94df27846921b739) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Initial public release of Pyreon fundamentals ecosystem.
  - **@pyreon/store** — Global state management with `StoreApi<T>`
  - **@pyreon/state-tree** — Structured reactive models with snapshots, patches, middleware
  - **@pyreon/form** — Signal-based form management with validation, field arrays, context
  - **@pyreon/validation** — Schema adapters for Zod, Valibot, ArkType
  - **@pyreon/query** — TanStack Query adapter with fine-grained signals
  - **@pyreon/table** — TanStack Table adapter with reactive state
  - **@pyreon/virtual** — TanStack Virtual adapter for efficient list rendering
  - **@pyreon/i18n** — Reactive i18n with async namespace loading, plurals, interpolation
  - **@pyreon/storybook** — Storybook renderer for Pyreon components
  - **@pyreon/feature** — Schema-driven CRUD primitives with `defineFeature()`

### Patch Changes

- Updated dependencies [[`9fe5b51`](https://github.com/pyreon/fundamentals/commit/9fe5b51868c50c3bcab1961f94df27846921b739)]:
  - @pyreon/form@0.1.0
