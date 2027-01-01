# @pyreon/validate

## 0.64.0

### Patch Changes

- Updated dependencies [[`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/native-compiler@0.64.0
  - @pyreon/reactivity@0.64.0
  - @pyreon/validation@0.64.0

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

- Updated dependencies [[`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8)]:
  - @pyreon/native-compiler@0.63.0
  - @pyreon/validation@0.63.0
  - @pyreon/reactivity@0.63.0

## 0.62.0

### Patch Changes

- Updated dependencies [[`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`8434418`](https://github.com/pyreon/pyreon/commit/8434418b713ac4eaf717e70ac3bb96a03be0ca79), [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/validation@0.62.0
  - @pyreon/reactivity@0.62.0
  - @pyreon/native-compiler@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/validation@0.61.1

## 0.61.0

### Patch Changes

- Updated dependencies [[`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`ebb8809`](https://github.com/pyreon/pyreon/commit/ebb88094f0c0808a625e1e7a5059936e919af5bc), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02)]:
  - @pyreon/reactivity@0.61.0
  - @pyreon/native-compiler@0.61.0
  - @pyreon/validation@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/validation@0.60.1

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

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept: a type has one name and one package

  `ThemeMode` and `ChartThemeMode` are `ColorMode`, `ThemeModeInput` is `ColorModeInput` (both from `@pyreon/core`). `SignalLike` is `Signal`, `ValueOrSignal` is `MaybeAccessor`, and `ReactiveSource`, `ReadableSignal` and form's `Accessor` are `ReadonlySignal` (all from `@pyreon/reactivity`). `TableColumn` of `@pyreon/document` is `DocTableColumn`.

  The `signal` option of the code and rich text editors still accepts an object with only `()` and `set`.

  The codemod `one-name-per-concept` moves the imports.

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

### Patch Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two entries have their right types in an app installed from npm. `editor.chain()?.toggleBold()` and the other commands of TipTap's StarterKit were an error ("Property 'toggleBold' does not exist"), because the types of `@pyreon/rich-text` did not import the package that adds them. Every call of `toJsonSchema` from `@pyreon/validate/json-schema` was an error ("Types have separate declarations of a private property"), because that entry had a second copy of the schema class. The code that runs is the same as before.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `s.enum(['open', 'paid'])` infers `'open' | 'paid'` for a list written inline. It inferred `string`; `as const` is no longer needed.
- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308)]:
  - @pyreon/reactivity@0.60.0
  - @pyreon/native-compiler@0.60.0
  - @pyreon/validation@0.60.0

## 0.59.1

### Patch Changes

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Format checks take linear time. `s.string().emoji()` reads each code point once: its pattern is one character class instead of two alternatives, and accepts exactly the same strings. In `@pyreon/document`, the check of an `rgb()` / `hsl()` colour is linear in the length of the value and accepts the same colours. So are the worksheet name of the Excel renderer and the escape at the start of a line in a Discord message, with the same output, and `isDisposableEmail` looks up only the parts of a domain that are short enough to be listed. Every built-in string format of `@pyreon/validate`, and every sanitizer and text renderer of `@pyreon/document`, is now covered by a test that counts matcher steps and requires them to grow in proportion to the input.
- Updated dependencies [[`e31cbeb`](https://github.com/pyreon/pyreon/commit/e31cbebab3122f1a2458f9db6baa7842448f996d)]:
  - @pyreon/validation@0.59.1

## 0.59.0

### Patch Changes

- Updated dependencies [[`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb), [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d), [`664d884`](https://github.com/pyreon/pyreon/commit/664d8848fd716f1f544df4fffe9de4e2a64e03be), [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/native-compiler@0.59.0
  - @pyreon/validation@0.59.0
  - @pyreon/reactivity@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`4292712`](https://github.com/pyreon/pyreon/commit/42927127fe10845741932718d2985ba11ad267bf), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`4198104`](https://github.com/pyreon/pyreon/commit/4198104d9c4bed93c03394441c6cfde0a5da2d90), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f)]:
  - @pyreon/native-compiler@0.58.0
  - @pyreon/reactivity@0.58.0
  - @pyreon/validation@0.58.0

## 0.57.0

### Patch Changes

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

- Updated dependencies [[`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca)]:
  - @pyreon/reactivity@0.57.0
  - @pyreon/native-compiler@0.57.0
  - @pyreon/validation@0.57.0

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

- Updated dependencies [[`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449), [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27), [`f8f51f1`](https://github.com/pyreon/pyreon/commit/f8f51f1669bba39bc03d9c25805693e12cfa3a96), [`8825253`](https://github.com/pyreon/pyreon/commit/88252536024077e7395434100320b85a711f1d9a), [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d), [`58f6e62`](https://github.com/pyreon/pyreon/commit/58f6e62c86b05b1723e358347855ef4d12c0343c), [`49e84f9`](https://github.com/pyreon/pyreon/commit/49e84f98ccb6e91e1fb2b876b5ea137370b42b1e), [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`4904017`](https://github.com/pyreon/pyreon/commit/4904017c99da3d2fc3eabbf4c2f7de40a8820b9d), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/native-compiler@0.56.0
  - @pyreon/validation@0.56.0
  - @pyreon/reactivity@0.56.0

## 0.55.0

### Minor Changes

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

### Patch Changes

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4843](https://github.com/pyreon/pyreon/pull/4843) [`bdd5321`](https://github.com/pyreon/pyreon/commit/bdd5321063c57638b76f3dbd9388ab08efdb049e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `email()` accepts internationalised domains at every precision ([#4821](https://github.com/pyreon/pyreon/issues/4821)), in both forms. Written in its own letters (`jan@müller.de`, `a@пример.рф`, also with the ideographic full stops `。` `．` `｡` as separators and ZWNJ / ZWJ inside a label) or in punycode (`a@xn--e1afmkfd.xn--p1ai`, the form a browser's `<input type=email>` returns — a punycode TLD used to be refused at `standard` / `rfc5322`). Invalid shapes are still refused (no leading hyphen or joiner, no empty label, a 2+ letter or `xn--` TLD outside `html5`). Two all-ASCII verdicts change: a punycode TLD now passes, and `rfc5322` now refuses a domain label longer than 63 characters (the DNS limit). The IDNA context and bidi rules are not checked, so the check is a superset of valid IDNs. The local part stays ASCII. The same grammar now applies on every target: the compiled validator emit (`@pyreon/compiler`) and the Swift / Kotlin lowering (`@pyreon/validation`'s native plugin), which used to lower every `.email()` to zod's ASCII approximation and ignored `precision`. A `precision` the native compiler cannot read is now reported by name and left unchecked on device, instead of guessed.

  `TFn` accepts `@pyreon/i18n`'s `t` directly ([#4822](https://github.com/pyreon/pyreon/issues/4822)). `formatError`, `formatErrors`, `formatErrorsByPath`, `toFormValidator` and `resolveMetaField` refused i18n's `t` under `strictFunctionTypes` (TS2345), because its `values` parameter is `InterpolationValues`. `TFn` is now a method-signature type, so any `(key, params?) => string` translate function, a key-typed i18n instance's `t` included, is accepted without a cast; a function of a different shape is still rejected.

- Updated dependencies [[`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`5d7fb3e`](https://github.com/pyreon/pyreon/commit/5d7fb3ed60542ac35d7eb0d7ecb5a8686cf7adc3), [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`bdd5321`](https://github.com/pyreon/pyreon/commit/bdd5321063c57638b76f3dbd9388ab08efdb049e), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39)]:
  - @pyreon/reactivity@0.55.0
  - @pyreon/native-compiler@0.55.0
  - @pyreon/validation@0.55.0

## 0.54.0

### Minor Changes

- [#4102](https://github.com/pyreon/pyreon/pull/4102) [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A schema's `.parse(x)` now lowers to iOS and Android when called on a top-level binding (`const Pet = s.object({ … })`, or `zodSchema(z.object({ … }))`). It calls the emitted struct's own `parse`, which returns the validated value or throws, and goes through the same `try`/`catch` handling as a throwing helper: `try` inside a `try` block or a helper that becomes `throws`, and `try!` plus a "terminates the app" warning where nothing catches it. Before, the call was only warned about.

  Plugins can now declare a synchronous throwing expression with `ExprEmitter.throwsSync`, which gives it that handling.

  On Swift, `PyreonSchemaError` now reads as text (`Field 'sku' violated constraint 'min length 1'`), matching the message Kotlin's error already carried. The message is not the web validator's text. An inline schema's `.parse(x)` and `.parse` on a `discriminatedUnion` binding still warn by name.

- [#4572](https://github.com/pyreon/pyreon/pull/4572) [`39242af`](https://github.com/pyreon/pyreon/commit/39242af07e2a192db33a5a1e92f4c89b08f88a6c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Standard Schema type is now defined once: `StandardSchemaV1` from the official, types-only `@standard-schema/spec` package (zero runtime code), which `@pyreon/validation` and `@pyreon/http` now depend on. `@pyreon/validation` and `@pyreon/validate` re-export it; the issue and result shapes are its namespace members, `StandardSchemaV1.Issue` and `StandardSchemaV1.Result<T>`.

  Removed: `StandardSchemaShape`, `StandardSchemaLike`, `StandardSchemaIssue` and `StandardSchemaResult` from `@pyreon/validation`; `StandardSchemaIssue` and `StandardSchemaResult` from `@pyreon/validate` (including its `/mini` and `/v1` entries); `StandardSchemaShape` from `@pyreon/http`. `isStandardSchema` now narrows to `StandardSchemaV1`, and `standardSchemaToValidator` / `wrapStandardSchema` take it. `useForm({ schema })` and `@pyreon/http`'s `Validator<T>` accept `StandardSchemaV1<unknown, T>`, so a hand-written schema object must declare `version: 1` and `vendor` (zod, valibot, arktype and `@pyreon/validate`'s `s` already do). `ParseResult<T>` from `@pyreon/validate` is built from the spec result types and still reads `result.value` as `T | undefined` without narrowing.

  Migration: import `StandardSchemaV1` (from `@pyreon/validation`, `@pyreon/validate` or `@standard-schema/spec`) instead of `StandardSchemaShape` / `StandardSchemaLike`, and write `StandardSchemaV1.Issue` / `StandardSchemaV1.Result<T>` instead of `StandardSchemaIssue` / `StandardSchemaResult`.

- [#4204](https://github.com/pyreon/pyreon/pull/4204) [`96d8c72`](https://github.com/pyreon/pyreon/commit/96d8c72ad3744a8d074f6d1023a010d45b8e6526) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Faster valid-input `parse()` and `.is()` on JIT-compiled schemas, and `compileValidators` can no longer slow `.is()` down.

  - `parse()` on a fully inline OBJECT or ARRAY root now runs a third emission first: a ctx-free validator that builds the output value and returns a failure sentinel at the first failing check (compiled Zod's seam shape). The full validator re-runs only on failure, to build the issues. Results are unchanged; a new interpreter differential (`jit-fast-differential.test.ts`) locks it.
  - `.is()` on a schema the verdict JIT serves is now the verdict function itself, installed as an own property in the same pass as the parse artifacts and removed with them on invalidation.
  - The `standard` email check calls the scanner directly, and the scanner decides the TLD in its domain pass instead of a third loop.
  - Behaviour change: a verdict attached by `pyreon({ compileValidators: true })` is now used only when the runtime verdict JIT does not serve the schema (`configure({ jit: false })`, a CSP without `'unsafe-eval'`, or a refused shape). With the JIT on, the runtime verdict was about 2× faster than the attached one, so it now wins.

- [#4193](https://github.com/pyreon/pyreon/pull/4193) [`c77b104`](https://github.com/pyreon/pyreon/commit/c77b104b9809a2c9a175b34ce8d38080d262d142) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/validate/mini` no longer ships the runtime JIT: a 4-field object schema app drops from 8.72 to 5.20 KB gz, below `zod/mini`. Mini schemas compile through the interpreter, which returns identical results. The main entry (`@pyreon/validate`) still installs the JIT, so its speed is unchanged.

  Migration: if you import from `@pyreon/validate/mini` directly and want the JIT's speed, call `enableJit()` from the new `@pyreon/validate/jit` subpath once, before the first parse. `pyreon({ optimizeValidators: true })` now adds that call to every module it rewrites, so plugin users see no change.

### Patch Changes

- [#4072](https://github.com/pyreon/pyreon/pull/4072) [`a35a6f0`](https://github.com/pyreon/pyreon/commit/a35a6f062d63832bc6e83ad0138587d17dc00236) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Raise the `joi` devDependency floor to `^18.3.1`, which fixes GHSA-4528-x5fx-h6hg (quadratic-time `string().email({ multiple: true })`). `joi` is used only by this package's benchmarks and differential tests, so nothing in the published package changes.

- [#4111](https://github.com/pyreon/pyreon/pull/4111) [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Native schema parsing now returns each library's own web result shape.** This CHANGES the fields native code reads — read it before upgrading an app that validates on iOS/Android.

  The native lowering gave both schema libraries zod's shapes, which neither of them has:

  - `@pyreon/validate` — on the web `s.object(…).parse(x)` and `.safeParse(x)` are the SAME method: both return `{ ok: true, value } | { ok: false, issues }` and neither throws. Natively `.safeParse` returned zod's `{ success, data }` (since 0.53.0) and `.parse` THREW. Both now return `{ ok, value, issues }` (an issue's `path` an array of keys), never throwing.
  - `@pyreon/validation` — an adapter (`zodSchema(…)`, `valibotSchema(…)`, `arktypeSchema(…)`) is `{ _infer, validator, parse }`; its `parse` returns `{ ok, value } | { ok: false, issues }` (an issue's `path` a dot-string) and never throws, and it has NO `safeParse`. Natively `adapter.safeParse` returned `{ success, data }` and `adapter.parse` threw. `adapter.parse` now returns the adapter's own result (inline `zodSchema(z.object({ … })).parse(x)` lowers too), and `adapter.safeParse` is declined with a warning that names the fix — on the web it is `undefined`.

  - `@pyreon/feature` — `Todo.schema` is the schema the author passed, but every `<ns>.object({ … })` feature schema was treated as zod. An `s.object` feature schema's `.safeParse` / `.parse` now return `{ ok, value, issues }`; a valibot `v.object` schema (which has no `.safeParse` method on the web) is reported by name instead of lowering to one; a zod schema keeps `{ success, data }`. The false "`s` has NO native lowering" warning on a `@pyreon/validate` feature schema is gone.

  So code that compiled for native against the old shapes did not work on the web, and code written for the web did not compile for native. Shared source should read `r.ok` / `r.value` / `r.issues`. If you wrote `.success` / `.data` (validate) or wrapped `.parse` in `try`/`catch` for native, switch to `const r = X.parse(input); if (r.ok) use(r.value)`.

  Two honest limits remain: a native parse stops at the first failing field, so `issues` has at most one entry; and the issue `message` is the platform's own text (`Field 'sku' violated constraint 'min length 1'`), not the web validator's, so branch on `ok` and read `path`. A RAW zod/valibot schema (`z.object(…)` with no adapter) does not lower and keeps its library's own `parse` (throws) / `safeParse` (`{ success, data, error }`) on the web.

  The manifests and docs that described the old `{ success, data }` / throwing behaviour are corrected.

- [#4020](https://github.com/pyreon/pyreon/pull/4020) [`cde80d7`](https://github.com/pyreon/pyreon/commit/cde80d750c368a81a8caf9b81f01ba1348480a0d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS and Android, `withField` metadata now keeps its boolean and number values. `FieldMeta` has `autoFocus: boolean` and `defaultValue: unknown`, but the native lowering kept only string values and dropped the rest without a warning, so `field.autoFocus` did not exist in native code. Booleans and numbers, including negatives, now lower as typed fields: `Bool`/`Boolean`, `Int` for a whole number in 32-bit range, otherwise `Double`. A value with no compile-time literal, such as a variable, an object or an array, is now named in a warning instead of vanishing.

- [#4066](https://github.com/pyreon/pyreon/pull/4066) [`d670dae`](https://github.com/pyreon/pyreon/commit/d670daed2965e1bc95b6ab50a4ed3873d96af70d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/validation`'s native lowering now covers the schema AFTER it is declared, and names what it cannot lower instead of dropping it. Several schemas in one statement (`const a = zodSchema(…), b = zodSchema(…)`) each become their own native struct (the statement was re-emitted verbatim, which neither swiftc nor kotlinc accepts, with no warning). `.safeParse(x)` on a declared schema binding or on an inline `zodSchema(z.object({ … })).safeParse(x)` lowers to the same `{ success, data }` result the web returns and `@pyreon/validate`'s `s` DSL already produced (it was a static method called through an instance with a struct where a dictionary belongs, compiling on neither target). `.parse()` throws and PMTC has no error model, so it is a named warning that points at `.safeParse()`, as is `.safeParse()` on a `discriminatedUnion` and a schema declared inside a component body. Modifiers the native struct does not enforce (`.refine`, `.transform`, `.default`, `.nonempty`, `.trim`, an object-level chain, a non-literal `.min(n)`, a constraint on a boolean/array field) were dropped silently, so a device accepted input the web rejects; each is now reported by name. `.min(-1)` reads its negative bound. The shared `safeParse` expression moved into `@pyreon/validation/native-plugin` so both plugins use one copy.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4402](https://github.com/pyreon/pyreon/pull/4402) [`bfc8c59`](https://github.com/pyreon/pyreon/commit/bfc8c59cdd26ff3366f876be211918551b68105a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `.refine(fn)` without its options no longer makes a synchronous `.parse()` throw: a failing refine returns an issue with the message `'Invalid value'` (the `s.custom()` default), on the JIT and the interpreter, as `parseAsync` already did. The `opts` argument and its `message` are now optional in the type.

- [#4121](https://github.com/pyreon/pyreon/pull/4121) [`779a82f`](https://github.com/pyreon/pyreon/commit/779a82f0186ec86312b71aa3902eefef5d615f3e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Failing parses at the root (a scalar type mismatch or a failed check) are ~25–30% faster: the issue's empty path is a fresh `[]` instead of a `slice()` of the frozen empty-path sentinel. Issues still own a fresh, mutable path array.
- Updated dependencies [[`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`52aa984`](https://github.com/pyreon/pyreon/commit/52aa984f840f760ea305457bed722fb3d2d3b01a), [`98eec21`](https://github.com/pyreon/pyreon/commit/98eec21e9dc2403f0f1ad186dab192c05fe84f10), [`5990b5b`](https://github.com/pyreon/pyreon/commit/5990b5b6742d467dcb28bc94bf2bc3fcea4ce6c3), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`282ed1a`](https://github.com/pyreon/pyreon/commit/282ed1ae49ab3f6be24cdcc290de97654ab42c2b), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8f9db1f`](https://github.com/pyreon/pyreon/commit/8f9db1f0a5e74a37406457f5ddfb43d4acf0287e), [`7e39941`](https://github.com/pyreon/pyreon/commit/7e39941a6fe07657c5fc010ee4d0985dc26675d9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0ab9cf`](https://github.com/pyreon/pyreon/commit/a0ab9cf627a21fc83c746e0aaf1312aabe6cf0b1), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e), [`73e221c`](https://github.com/pyreon/pyreon/commit/73e221c33787842941a4e49f961aff24566ab88c), [`ad2a8de`](https://github.com/pyreon/pyreon/commit/ad2a8de7bfde34680e3f33e2b203ac62b2b04b88), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`a503e83`](https://github.com/pyreon/pyreon/commit/a503e837a25e93b61e3f2b9e1b55144c06157e22), [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0), [`8661303`](https://github.com/pyreon/pyreon/commit/8661303933f408f08229cb69232f4ae87de5200c), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7740e2f`](https://github.com/pyreon/pyreon/commit/7740e2fe6bd8b35d142075d5ebe1b8b236ae525c), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606), [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`6906adf`](https://github.com/pyreon/pyreon/commit/6906adf78bbac38802fdbd1829efcdc24ed25448), [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c), [`08bcee8`](https://github.com/pyreon/pyreon/commit/08bcee866ba0fbd0fbf876a1ecdf8e709a1244f3), [`b4d22e1`](https://github.com/pyreon/pyreon/commit/b4d22e1bf55775947b35e76b8f42a561a11483fd), [`6aef1c9`](https://github.com/pyreon/pyreon/commit/6aef1c91c0b8d30530cf36adaaf5ef7116ea9ad0), [`3524576`](https://github.com/pyreon/pyreon/commit/3524576b802b5365c1d1b58d02a225949d012309), [`a41c7f0`](https://github.com/pyreon/pyreon/commit/a41c7f08f9a950a4d2bbff0206e10491386d3d2a), [`310bf91`](https://github.com/pyreon/pyreon/commit/310bf91f6673d747a77e1996647673fce725d0db), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`817d232`](https://github.com/pyreon/pyreon/commit/817d23245ea8b00b1680a8d1fc6933d919cd0a0c), [`f4e5d4a`](https://github.com/pyreon/pyreon/commit/f4e5d4af5af609bbd98e6356a3491b9386109d59), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea), [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee), [`f31f903`](https://github.com/pyreon/pyreon/commit/f31f903baa6b09cbe66afa07a48202b7fcfe6c92), [`6eff04e`](https://github.com/pyreon/pyreon/commit/6eff04ee8bd5b35b2f981a6fa006dc00a15300f9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`1f751e7`](https://github.com/pyreon/pyreon/commit/1f751e77167667c463904f2cc4e12a7061743ed4), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`50fa51d`](https://github.com/pyreon/pyreon/commit/50fa51d062bd1bc260a72536ed1f49e585f78dfe), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656), [`8b3214b`](https://github.com/pyreon/pyreon/commit/8b3214bb6d8392493939513870b9ff7b52ecf8b5), [`db8c255`](https://github.com/pyreon/pyreon/commit/db8c255cea867d0bd092ab377629a47c5cdaaefe), [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f), [`22ca310`](https://github.com/pyreon/pyreon/commit/22ca310101833666295f7d941509b4c7467f89d0), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d73d237`](https://github.com/pyreon/pyreon/commit/d73d2370bc1ef349722eec6cdd73db686e733547), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15), [`d55ecbb`](https://github.com/pyreon/pyreon/commit/d55ecbb061f0599836fc4385b5d694854e47a935), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`760cbef`](https://github.com/pyreon/pyreon/commit/760cbefcbbd7378413f1020a1b33740c60b0ec5e), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`e883da2`](https://github.com/pyreon/pyreon/commit/e883da2c5a4e37e2c886b2399c28ae31e27c5d61), [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe), [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f), [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5), [`764069d`](https://github.com/pyreon/pyreon/commit/764069d69b1e75603d5123199ea845c5c48a51f0), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66), [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194), [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14), [`eab5598`](https://github.com/pyreon/pyreon/commit/eab5598203c2973217cf815a47c7a27567e268fa), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`f8601a1`](https://github.com/pyreon/pyreon/commit/f8601a1910062b979ad49cfc2204cd3bfc11b011), [`6ea59b1`](https://github.com/pyreon/pyreon/commit/6ea59b115639d71b3645b267c9572185a9d52a63), [`24bbbfd`](https://github.com/pyreon/pyreon/commit/24bbbfded6d857f8c638da7d059c6eadf13bb977), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984), [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2), [`9bdd9e4`](https://github.com/pyreon/pyreon/commit/9bdd9e4fcc36a841cf57e0e907a925fd402013c7), [`abc4561`](https://github.com/pyreon/pyreon/commit/abc45618892cbbcf375bc856656699f7d3515af6), [`d5bc305`](https://github.com/pyreon/pyreon/commit/d5bc3050a472edddae91df05c2b6b19c06efeff4), [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`b441a1d`](https://github.com/pyreon/pyreon/commit/b441a1d2ba7013a6690cfce4dbbd5015c247f60c), [`d670dae`](https://github.com/pyreon/pyreon/commit/d670daed2965e1bc95b6ab50a4ed3873d96af70d), [`5d3e94b`](https://github.com/pyreon/pyreon/commit/5d3e94b2c733696fef6ac0498a8b0a810901016d), [`bd75ce2`](https://github.com/pyreon/pyreon/commit/bd75ce2c2c44c44759197de1fccdc78f013c3bce), [`38ab691`](https://github.com/pyreon/pyreon/commit/38ab691ed91a14391fbe0138327d1748c246c170), [`71fe560`](https://github.com/pyreon/pyreon/commit/71fe5608b1d95b7df6f550281a278290e33a0f90), [`15434f5`](https://github.com/pyreon/pyreon/commit/15434f55159337beada1cb7526aa956abcbd2de9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`39242af`](https://github.com/pyreon/pyreon/commit/39242af07e2a192db33a5a1e92f4c89b08f88a6c), [`6c04b2a`](https://github.com/pyreon/pyreon/commit/6c04b2a86fd20c1837c134a40cc7fc82c5975582), [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d), [`10adf79`](https://github.com/pyreon/pyreon/commit/10adf79a515a7852d357099e22ff75b6d9ba8cc8), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574)]:
  - @pyreon/native-compiler@0.54.0
  - @pyreon/reactivity@0.54.0
  - @pyreon/validation@0.54.0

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
  - @pyreon/reactivity@0.53.0
  - @pyreon/validation@0.53.0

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

- [#3681](https://github.com/pyreon/pyreon/pull/3681) [`bcb04bd`](https://github.com/pyreon/pyreon/commit/bcb04bd844bd46bb8f30760e269f38746e911b5e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/validate`: `s.string().url({ protocol })` (and the `/mini` `url({ protocol })` action) accepts any RFC 3986 absolute URI whose scheme matches the RegExp — the same option as zod 4's `z.url({ protocol })`. The default is unchanged (`http:` / `https:`): widening it would admit `javascript:` and `data:` in apps that used `.url()` to keep them out of rendered links.

  `@pyreon/compiler`: the build-time validator emitter no longer compiles `.url({ protocol })` or `.email({ precision })` to the default check (which would have rejected in a compiled build what the runtime accepts); a schema carrying either option falls back to the runtime.

### Patch Changes

- [#2765](https://github.com/pyreon/pyreon/pull/2765) [`443a646`](https://github.com/pyreon/pyreon/commit/443a646875093e1987fbf4be56ffac934ba60c17) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Diagnosability round from an upstream report. `atlas scan`'s dual-instance refusal now prints the TWO resolved framework copies (path + version, extracted from the caught sentinel error's own `A:`/`B:` lines) — the summary alone said "align the versions" while withholding where the second copy lives, sending the reader into node_modules archaeology for a fact the error already carried. A message shape with no `A:`/`B:` lines degrades to the summary standing alone. Plus: `@pyreon/validate` and `@pyreon/validation` READMEs each open with an explicit not-to-be-confused cross-reference (near-identical names, different jobs — validator-you-use vs stack-wide contract/adapters — a documented conflation trap).

- [#3593](https://github.com/pyreon/pyreon/pull/3593) [`890f785`](https://github.com/pyreon/pyreon/commit/890f785acfeaed76836d925a2ff61e5169b97789) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Correct the documented speed of `pyreon({ compileValidators: true })`. It was described as 1.6–3× faster than the default `.is()`; measured today it is ~2× slower (0.42–0.63× across four schemas, two load-gated runs), because the runtime `.is()` has since gained its own verdict-only JIT while the build still emits an issues-array validator. The option now documents that it is only useful where runtime code generation is blocked (a CSP without `unsafe-eval`).

- [#3174](https://github.com/pyreon/pyreon/pull/3174) [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update third-party dependencies to their latest compatible releases,
  extending [#3174](https://github.com/pyreon/pyreon/issues/3174)'s sweep to every package.json the first pass hadn't reached
  (that pass touched only the root manifest, so nothing there tripped the
  Changeset gate — this one edits per-package manifests directly and does).

  Runtime dependencies that reach consumers: `oxc-parser`/`oxc-transform`
  0.147 → 0.148 (`@pyreon/compiler`, `@pyreon/native-compiler`, `@pyreon/lint`
  — `@oxc-project/types` alongside it), `magic-string` 1.2.2 → 1.2.3
  (`@pyreon/compiler`), the CodeMirror 6 family — `@codemirror/search` and
  `@codemirror/state` 6.7.1 → 6.7.2, `@codemirror/legacy-modes` 6.5.3 → 6.5.4
  (`@pyreon/code`), TipTap 3.30.3 → 3.31.2 (`@pyreon/rich-text`), TanStack Query
  5.102.2 → 5.102.8 across `@tanstack/query-core` and its persist/devtools
  companions (`@pyreon/query`, and the shared root override so `@pyreon/http`
  agrees), `@tanstack/table-core` 9.1.2 → 9.2.4 (`@pyreon/table`), the
  pragmatic-drag-and-drop family (`@pyreon/dnd`) — core 3.0.0 → 3.1.0,
  auto-scroll 3.1.0 → 3.2.0, hitbox 2.1.0 → 2.2.0, all in-range within the
  v3 major this repo already adopted.

  Dev-only comparison/tooling bumps across the touched packages: `rolldown`,
  `react-hook-form`, `hotkeys-js`, `axios`, `ky`, `i18next`, `xstate`, `joi`,
  `typia`, `nuqs`, `@tanstack/react-virtual`, `@tanstack/react-table`,
  `@tanstack/react-query`, `motion`, and `mobx-state-tree` 7.4.0 → 8.0.0 — a
  real major, but its own peer range for `mobx` moved `^6.3.0` → `^7.0.0`,
  which matches what this repo already declares (`^7.0.3`); the OLD pin was
  the one silently out of range.

  `happy-dom` deduped to ONE resolved version repo-wide — three stale copies
  (20.11.6/20.12.0/20.13.2) were co-installed before this pass across the ~17
  packages that each pin it independently. The unification target is
  **20.11.6, not the newest 20.13.2** — bumping past 20.11.6 breaks
  `@pyreon/styler`'s `memory-growth.test.ts` deterministically (5/5 local
  runs, plus a CI failure on `test (fundamentals+ui-system+zero)`), a pure
  `environment: 'happy-dom'` test whose eviction-cycle counting depends on
  CSSOM/`cssRules` behavior that changed somewhere between those versions —
  confirmed by isolating the version with an exact pin, not by assumption; 3/3
  clean at 20.11.6, 5/5 failing at 20.13.2. Verified pre-existing on `main`
  (3/3 passes there, at 20.11.6) so this is the same "routine bump, unvetted
  runtime behavior change" shape as the `@tanstack/virtual-core` finding
  below, just caught before push instead of by CI. The one other consumer
  pinning past 20.11.6 — `@happy-dom/global-registrator` in
  `examples/benchmark`, whose own 20.13.2 release requires `happy-dom
  ^20.13.2` as a peer — is reverted to `^20.11.6` alongside it, so the whole
  graph resolves to one version again.

  `examples/benchmark`'s framework competitors were refreshed too so the
  "fastest framework" comparisons stay honest against current releases: Vue +
  `@vue/server-renderer` + `@vue/compiler-dom` 3.5.41 → 3.5.42, Svelte 5.56.10
  → 5.57.0, and Octane 0.1.46 → 0.2.2 (its peer `@octanejs/vite-plugin`
  0.1.46 → 0.1.52 alongside it) — a real minor jump, verified with a clean
  production build before committing to it. Octane 0.2.2 replaces the
  `forBlock` fast-path flag the row-list bench's own doc comment describes
  un-handicapping with a new `fastKeyedForBlock` path; the bench impl still
  reaches it (confirmed by compiling `octane.tsrx` through `octane/compiler`
  0.2.2 and reading the emitted flags), so the comparison stays fair, but
  every previously-published Pyreon-vs-Octane number in
  `.agents/guides/benchmarks/README.md` was measured against 0.1.46 and
  needs re-verification against 0.2.2 before being cited again — flagged
  there, not restated as fact here.

  Held deliberately, each for a stated reason found by actually reading the
  dependency rather than assuming: TypeScript stays capped `<7.0.0` (removes
  the classic Compiler API `@pyreon/compiler`/`@pyreon/mcp`/`@pyreon/cli` are
  built on). `vitest`/`@vitest/browser`/`@vitest/browser-playwright`/
  `@vitest/coverage-v8` stay on 4.1.11 as one locked unit (5.0.0 just went GA
  and changes `clearMocks` to default `true`, tightens `coverage.include`/
  `exclude` matching, and removes several import entrypoints — exactly the
  class of change this repo's `Coverage (Full)` gate has already rotted on
  three times; a real migration, not a version bump). `@changesets/cli`
  2.31.1 → 3.0.1 and `@changesets/changelog-github` 0.7.0 → 1.0.0 stay put:
  1.0.0 ships `"type": "module"` with no CJS export, and this repo's own
  `.changeset/resilient-changelog.cjs` does `require('@changesets/changelog-
  github')` — bumping it would break `changeset version` at release time with
  `ERR_REQUIRE_ESM`, verified by reading the published package's `exports`
  map, not assumed. The root `uuid` override stays at `11.1.1` for the same
  reason, one level removed: it force-pins a transitive dep of `exceljs`
  (`^8.3.0`, itself already outside its own declared range on purpose), and
  `uuid` 12.0.0 dropped CommonJS support entirely — `exceljs`'s own bundled
  code does `require('uuid')`, verified directly in its installed `dist/`, so
  the same ESM-only trap applies one hop further down the graph.

  One more found by actually running the browser test tier, not just typecheck
  and the node/happy-dom suite: `@tanstack/virtual-core` was bumped 3.17.4 →
  3.17.8 in this branch's first pass (a routine-looking override edit, not
  vetted as carefully as the deps above), and it broke
  `@pyreon/virtual`'s real-Chromium `repositions a STAYING row below when row 0
  is remeasured taller` test deterministically (3/3 local runs, plus 3/3 CI
  retries) — bisected down to virtual-core's own 3.17.7 "synchronous
  notification for scroll compensation" change, not to anything else in this
  branch (ruled out `@tanstack/react-virtual`, unrelated — not imported by this
  code path at all; ruled out the `oxc-parser`/`magic-string`/`rolldown`
  bumps too, by reverting each in isolation and rebuilding). Reverted back to
  3.17.4, matching what's currently on `main`, and NOT bumped further.

  This surfaced something that predates this PR: `@pyreon/virtual`'s own
  `package.json` has declared `@tanstack/virtual-core: "^3.17.7"` since an
  earlier fix (commit 973c4e323, "the root overrides pinned
  @tanstack/virtual-core to 3.17.4 while three packages declared ^3.17.7, so
  the installed version did not satisfy its own consumers' declared range")
  — but the root override was only ever bumped to 3.17.4 there, not to
  3.17.7+, so the exact mismatch that fix describes is still live on `main`
  today: the declared floor and the resolved version disagree, silently,
  because the currently-resolved 3.17.4 happens to still pass. Bumping the
  override to actually satisfy the package's own declared range (3.17.7,
  confirmed — not just 3.17.8) is what surfaces the real compatibility break
  in `use-virtualizer.ts`'s remeasurement handling. Left as-is here rather
  than fixed, because closing it needs either updating the wrapper for
  virtual-core's new synchronous-notification timing or re-adjudicating the
  test's assumptions against it — real source-level work, not a version
  bump. Tracked as a known gap, not silently left broken: someone picking
  this up should treat `bun run test:browser` in `@pyreon/virtual` as the
  regression gate, not just `bun run test`, which does not exercise this
  path at all (confirmed: the full node/happy-dom suite passes 1805/1805
  regardless of which virtual-core version is resolved).

- [#3298](https://github.com/pyreon/pyreon/pull/3298) [`7110f50`](https://github.com/pyreon/pyreon/commit/7110f5064fedd4e9de17910fd54517b9ed664df4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop emitting async-deferral machinery into JIT validators that can never
  defer.

  A fallback arm is the only subtree that can return a Promise — jit.ts says so
  itself at the pending-list barrier ("A fallback is the ONLY subtree that can
  return a Promise"). But the array codegen set `usesAsyncMachinery` for _any_
  inline array, because it referenced the pending list `A` for slot bookkeeping
  in its own-check guard. So every array- or array-bearing-object schema carried
  the deferral machinery on every parse, whether or not the tree contained a
  fallback at all: three prelude initialisers, a `NOOP` closure literal, a
  baseline slot count, and a live `Promise.all` ternary on both the array's
  own-check branch and every return.

  `compileJit` now takes `emitAsync` and re-enters itself once with it disabled
  when the walk has proven `!hasFallback` — the same condition that already sets
  the `_jitPure` brand. Re-entering rather than pre-scanning is deliberate:
  `hasFallback` is only known _after_ the walk, and inlinability is decided in
  exactly one place in this file, so a pre-scan would mean a second copy of that
  decision that could drift from the real one.

  Emit for `s.array(s.object({ id, name }))`, before → after: the `var A = null;
  var B = null; var NOOP = () => {};` prelude is gone, the `let t4 = A === null ?
  0 : A.length` slot baseline is gone, the four-branch own-check collapses to
  `if (ctx.issues.length === t3) { … }`, and the root return goes from a
  `Promise.all` ternary to `return t0;`. Still `_jitPure: true`.

  This is a codegen-shape change, and it is deliberately not being published with
  a speedup figure — no measurement was taken, because every window available
  while writing it sat at load 8–500 on a machine running seven concurrent
  sessions, far above the `load < 3` bar this repo's bench protocol requires.
  What can be stated without a stopwatch: the removed statements were provably
  unreachable on the trees they were emitted into, and jit.ts's own existing
  comment records this same elision as "measured ~10% faster" for the
  scalar/flat-object shapes the flag already happened to spare. Treat that as
  prior art in this file, not as a measurement of this change.

  Locked by `jit-pure-no-async-machinery.test.ts`. Those are source-shape
  assertions on purpose: the three differential suites (`jit-differential`,
  `jit-async-differential`, `pure-seam-differential`) pass whether or not the
  dead machinery is emitted, which is exactly why the elision needs a test of its
  own — without one, re-broadening the flag is a silent regression with nothing
  failing. Bisect-verified: reverting the gating fails four specs with `expected
  … not to contain 'var A = null'` / `'Promise.all'` / `/return A === null \?/`,
  restoring passes 9/9. The fallback-bearing half of the suite asserts the
  machinery is still emitted _and_ still resolves and rejects correctly through
  `parseAsync`, so the elision cannot quietly widen to trees that need it.

- [#3674](https://github.com/pyreon/pyreon/pull/3674) [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: filled in manifest `api[]` gaps against each package's real `src/index.ts` exports. No runtime behavior changes.

  Notable additions: `@pyreon/hooks`'s 10 web-half hooks that had no manifest entry (`useGeolocation`, `useMap`, `useWebSocket`, `useAuth`, `usePush`, `usePayments`, `useDatabase`, `useCrashReporter`, `useAppState`, `setCrashTransport`); `@pyreon/http`'s typed error hierarchy, URL/transport utilities, and `defineEndpoint`; `@pyreon/router`'s active-router, link-classification, redirect-safety, and loader-serialization utilities; `@pyreon/reactivity`'s `registerSingleton`/context-owner APIs and `defineCrossModuleState`; `@pyreon/core`'s `Defer`, `registerErrorHandler`/`reportError`, `isClient`/`isServer`; `@pyreon/zero`'s theme system, locale runtime, `Meta`, typed-routes codegen, and `generateRssFeed`; `@pyreon/zero-content`'s remaining docs components (`Details`, `Tabs`, `PropTable`, `APICard`, `CompatMatrix`, `PackageBadge`, `Mermaid`, `Math`, `Sidebar`, `Breadcrumbs`, `PrevNext`, `Toc`, `Playground`, `Search`/`useSearch`, `getEntry`/`getEntries`); `@pyreon/form`'s `<Form>`/`<Submit>` components; smaller additions to `@pyreon/store`, `@pyreon/validate`, `@pyreon/validation`, `@pyreon/a11y`, `@pyreon/i18n`, `@pyreon/code`, `@pyreon/feature`, `@pyreon/charts`, `@pyreon/hotkeys`, `@pyreon/virtual`, `@pyreon/sync`, and `@pyreon/server`.

  Also corrected an inaccurate claim in `@pyreon/zero`'s `i18nRouting` manifest entry: it said components read the detected locale via `createLocaleContext`, but nothing in the framework reads `req.__localeContext` back out today — the working app-facing API is `useLocale()`/`setLocale()`. Verified `@pyreon/reactivity`'s `onCleanup` documentation is accurate (not outdated as initially suspected) via `effect.test.ts`'s explicit "onCleanup outside an effect is a silent no-op" test.

  `packages/tools/mcp/src/api-reference.ts` is the generated output of `bun run gen-docs` reflecting the above.

- [#2937](https://github.com/pyreon/pyreon/pull/2937) [`0dbf4ac`](https://github.com/pyreon/pyreon/commit/0dbf4ac9e16589dca6d6090fb2787992f019f190) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC now lowers STANDALONE `@pyreon/validate` schema validation. Before, only a top-level `const X = s.object({ … })` declaration lowered (the `@pyreon/form` path); an inline `s.object({ n: s.number() }).safeParse(x).success` — the shape real feature code writes to validate data — warned and emitted `s.object(...)` verbatim ("cannot find 's' in scope"). Now the inline schema is synthesized into a `PyreonZodSchema_Inline<N>` struct (reusing the Gap-4 field walker, so scalar objects, nested objects, arrays and constraint chains all lower), and `.safeParse(x)` lowers to a web-faithful `safeParseResult(<x-as-dictionary>)` returning `PyreonParseResult { success, data }` — so a wrapping `.success` / `.data` composes. The argument becomes a native dictionary (`[String: Any]` / `Map<String, Any?>`), so validation checks a runtime map the way the web `safeParse(unknown)` does; identical inline schemas dedup to one struct. Only a LITERAL `s.object({ … })` shape lowers — `s.object(someVar)`, inline `.parse(x)` (throwing), and a user's own `s` binding stay web (warned, never a silent broken emit). Verified end-to-end against real swiftc 6.x + kotlinc 2.x.

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

- [#3637](https://github.com/pyreon/pyreon/pull/3637) [`5438e9a`](https://github.com/pyreon/pyreon/commit/5438e9a7496e4c6e5dac43bc03ab90459d147a59) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Published type declarations now compile strictly (`skipLibCheck: false`), and no longer degrade to `any` under the default `skipLibCheck: true`.

  - `@pyreon/core`: component props may be a plain `interface`. `ComponentFn`, `defineComponent`, `lazy`, `Defer`, `HigherOrderComponent` and `h()` bounded props by `Record<string, unknown>`, which an interface does not satisfy (no implicit index signature). `ComponentFn<ButtonProps>` was TS2344, and every `@pyreon/elements` props type violated the bound once emitted into a `.d.ts`. The bound is now `object`; `Props` is unchanged.
  - `@pyreon/rocketstyle`: the origin-props parameter of `RocketStyleComponent` accepts interface-typed props for the same reason.
  - `@pyreon/validate`: `s.string().iso.date()` / `.dateTime()` / `.time()` returned `any` to consumers. The inferred type put polymorphic `this` inside an object type literal, which is invalid in a declaration file. It is now typed as the named `IsoChecks<this>`, and the chain stays typed.
  - `@pyreon/feature`: its declarations import `@tanstack/table-core`, which it now declares as a dependency. Before, the import resolved only where the package manager hoists transitive dependencies.
  - `@pyreon/document-primitives`: declares `@pyreon/ui-core`, which its declarations import.

- [#3402](https://github.com/pyreon/pyreon/pull/3402) [`47dfb62`](https://github.com/pyreon/pyreon/commit/47dfb62f7ea49b523dfff216710e0ce6e1f5ec73) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Three silent-wrong-answer fixes, one per package.

  **`@pyreon/validate` — `.strict()` short-circuited on a key COUNT, which is not a membership test.** Both strict emitters reduced "no unknown keys" to `Object.keys(x).length === N`, on the premise that the field checks had proven all N declared keys present — but a field check reads `x.name`, which walks the prototype chain. So `Object.create({ name, age })` (and any class instance whose fields are prototype getters) had `is()` return `false` while `parse().ok` was `true`, breaking the locked `is() ⇔ parse().ok` invariant; and `{ nmae: 'Ada', age: 36 }` — a typo'd key in place of a real one, keeping the own-key count at N — never reported `Unrecognized key "nmae"`, which is the case `.strict()` exists for. The short-circuit now proves membership in the same set the count came from (`|Object.keys(x)| === N` **and** every declared key is in `Object.keys(x)`, tested with `Object.prototype.propertyIsEnumerable.call`) before skipping the scan; anything else falls through to the interpreter's own per-key predicate. `Object.hasOwn` is deliberately NOT the test: it is true for an own non-enumerable property, which `Object.keys` does not return, and that leaves the same hole one shape over.

  **`@pyreon/kinetic` — `show={signal}` rendered permanently invisible.** Every kinetic surface normalized `props.show` to an accessor at component setup. The compiler emits `show={isOpen}` as an `_rp` getter, so that single read fired the getter outside any tracking scope and froze the "accessor" on a snapshot: the element mounted hidden and never left — silently, since children stay mounted and nothing throws. On the EXPORTED surface the reproduction is `kinetic('div').preset(fade)` with `show={sig}`, or `useTransitionState` passed a getter-bearing options object. `show` is now read from its holder inside the accessor, per call, at all six call sites (`kinetic(tag)`, `useTransitionState`, and the internal `Transition` ×2, `Collapse`, `Stagger`), matching `<Show>`'s `callWhen(props.when)`. Sibling props read at setup off the same holders (`transition`, `timeout`, the callbacks) carry the same freeze and are NOT changed here — the reason `show` is singled out is recorded in `show-accessor.ts`.

  **`@pyreon/styler` — the second streaming SSR request shipped class names with no CSS.** The per-request bag scoped the SSR buffer and its flush watermark, but the className dedup stayed per-instance and `insert()` returned on a cache hit before any buffer push. So a request rendering a class an earlier request had already inserted flushed an empty `<style>`. Buffer dedup is now scoped like the buffer, and every SSR emit path — the scoped insert, both cache-hit returns, `insertKeyframes`, `insertGlobal`, and `injectRules` (collapsed rocketstyle bundles, which had the identical hole through its own per-instance `injectedBundles` dedup) — pushes through one predicate. `getStyleTag()`, the seam `renderPage` collects string-mode SSR through, was affected the same way and is covered.

- [#3164](https://github.com/pyreon/pyreon/pull/3164) [`41cf641`](https://github.com/pyreon/pyreon/commit/41cf6415f6cad623315f2fbbad460c5a4df2d995) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Validation benchmark extended to six libraries (seven entries), two axes, and a fixed
  measurement-validity bug.

  Zod 4.5 shipped `z.compile()` — a `new Function` codegen path — so the suite now
  measures `zod-c` alongside interpreted `zod`, plus `@sinclair/typebox`
  (`TypeCompiler`), `typia 14`, `yup` and `joi`. Zod is bumped 4.4.3 → 4.5.4 repo-wide.

  typia is ahead-of-time: it generates validators from a TypeScript TYPE at build time
  through `ttsc` + TypeScript 7 — a toolchain this repo deliberately pins away from, since
  TS7 removed the classic Compiler API `@pyreon/compiler` depends on. Its fixtures are
  therefore compiled OUTSIDE the repo and the emitted plain JS is vendored under
  `bench/typia/`, so the benchmark needs no transformer and the workspace's TypeScript
  resolution is untouched. Nothing gates that file's freshness except the benchmark's own
  cross-library correctness gate, which fails if it drifts from the shapes the other
  libraries validate. It runs `plain.createValidateClone` on the parse axis — `typia.validate`
  returns the input by reference and `typia.is` skips both the allocation and the error
  collection, so either would credit typia for work it never does.

  Two axes, because these libraries do not all return the same thing. `parse` produces
  a validated output value; `check` is a boolean verdict through each library's
  cheapest such API. TypeBox has no output-producing equivalent, so it runs only the
  `check` axis rather than being given a cheaper call and scored against it; Zod has no
  boolean-only API, so its `check` cells run a full `safeParse()` — both disclosed in
  the printed footer. Setup cost (schema construction plus any ahead-of-time compile)
  is reported separately, since an AOT compiler buys steady-state speed with a one-off
  cost a cold invocation may never amortize.

  MEASUREMENT-VALIDITY FIX: every scenario now rotates over a pool of distinct inputs.
  With one constant input the call is loop-invariant and V8 may hoist it out of the
  timed loop — ArkType's `string.email` cell read ~3ns/op, below the cost of the regex
  test the check has to perform, while libraries V8 could not hoist kept reporting
  their real ~28ns. The table was ranking inlinability, not speed. A result sink does
  not fix this (a hoisted value still satisfies it); only varying the input does.

  Also fixed: processes are now ROUND-ROBINED across the libraries in a row rather than
  run cell-consecutively. A load burst outlasts a single cell, so the old schedule let one
  land entirely on one library — observed as a Pyreon cell reading 155ns against its own
  5ns on the interleaved schedule. And the "setup cost" table measured shared scenario
  construction (all nine columns read ~1.4ms); it now reports only the explicit compile
  CALL — `z.compile()` ~55µs, `TypeCompiler.Compile()` ~48µs — and `—` for the libraries
  that compile lazily or at definition time, rather than a number measuring something else
  for them.

- [#3077](https://github.com/pyreon/pyreon/pull/3077) [`69c191f`](https://github.com/pyreon/pyreon/commit/69c191f7235dabc5ecc6b6dd41f7ca72376076d5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Export the schema wrapper classes (`OptionalSchema`, `NullableSchema`,
  `NullishSchema`, `DefaultSchema`, `TransformSchema`, `PipeSchema`,
  `PreprocessSchema`, `SuperRefineSchema`, `NonOptionalSchema`) from the package
  entry.

  `.optional()` is public API and its return type had no public name, so any
  consumer that EXPORTED a schema using it hit `TS2883: the inferred type of 'X'
  cannot be named without a reference to '.../core/schema'`. The classes were
  already exported from their module and already in the bundle; only the
  re-export was missing, so this costs nothing at runtime.

  Found while generating schemas with `@pyreon/lathe`, where every emitted
  `export const X = s.object({ … })` with an optional field tripped it.

- [#3164](https://github.com/pyreon/pyreon/pull/3164) [`41cf641`](https://github.com/pyreon/pyreon/commit/41cf6415f6cad623315f2fbbad460c5a4df2d995) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix: `.is()` and `.parse().ok` could disagree after a shared child schema was mutated.

  Chained methods mutate a schema IN PLACE and invalidate only the schema they were
  called on — never its ancestors. That ancestor staleness is long-standing and benign
  on its own, because every reader went through one compiled validator and was stale
  _together_. The verdict-only JIT introduced a second artifact for the same verdict,
  and once the two were built at different moments they could be stale differently:

  ```ts
  const Email = s.string()
  const A = s.object({ e: Email })
  A.is({ e: 'x' }) // builds A's verdict function → true
  s.object({ e: Email.email() }) // in-place chain mutates the SHARED leaf
  A.is({ e: 'x' }) // stale verdict            → true
  A.parse({ e: 'x' }).ok // freshly compiled         → false
  ```

  The verdict function is now built in the SAME pass as the parse validator, not lazily
  on first `.is()`. Invalidating the two together is not sufficient — a verdict compiled
  later reads a newer tree than a stale parse validator — so they must come from one
  snapshot. `is(x) === parse(x).ok` then holds whether or not either is stale, which is
  what the contract actually promises.

  Found by adversarial review of the verdict-JIT change, not by the test suite; the
  first fix attempt was incomplete and the regression test added for it caught that.
  Bisect-verified in both directions.

- [#3680](https://github.com/pyreon/pyreon/pull/3680) [`f74c37c`](https://github.com/pyreon/pyreon/commit/f74c37cac8b162012b6bcb8494eef3bd5c3be85b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `multipleOf` is float-safe for a fractional step. It used `value % step === 0`, and `0.01` has no binary representation, so `19.99 % 0.01` is not `0` and `.multipleOf(0.01)` rejected every valid price — on the interpreter, the JIT (which inlined the same `%`) and the `/mini` action alike. A fractional step now accepts a value whose quotient is an integer to within one division's rounding error, falling back to exact decimal arithmetic when the quotient is beyond 2^52; an integer step is unchanged and still inlines `%` in the JIT.

- [#3354](https://github.com/pyreon/pyreon/pull/3354) [`da78513`](https://github.com/pyreon/pyreon/commit/da78513125d0239bc61a9b504ba7d98fae15e6db) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A pure-JIT schema installs `parse` as an own property after its first parse.

  The prototype `parse` ([#3316](https://github.com/pyreon/pyreon/issues/3316)) is already two field loads, one call, one
  `issues.length` read and a `Result` literal, and still sat over the emitted
  validator alone: its `this` loads go through a many-field instance and its
  call target is monomorphic only per process. A closure that captures the
  compiled artifact and its reused ctx, installed as the instance's OWN `parse`,
  has neither cost. It is built in the same pass as the artifact it closes over
  and deleted with it on invalidation (a chained method after use), so the two
  cannot disagree; a non-pure tree keeps the prototype method and a subclass
  override is left alone.

  Measured on the process-isolated four-cell runner (load 2.9, three rounds,
  median-of-medians): `number.int.range` 5.02 → 4.65 / 4.61 ns across two runs
  (1.82× → 1.67× against zod's compiled parser); `du.3-member`,
  `object.array-of-objects` and `array.20-objects` unchanged within noise.

- [#3316](https://github.com/pyreon/pyreon/pull/3316) [`0a8824d`](https://github.com/pyreon/pyreon/commit/0a8824db9de64f76de17f2df303eb789a7788f77) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Make the pure-JIT parse seam small enough to inline. `parse()` and the Standard
  Schema `validate` closure each carried the pure fast path, the general path, the
  async refusal and its error literal in ONE body; the fast path itself — two
  field loads, one call, one `issues.length` read, one Result literal — costs
  ~3 ns as a small method, but inside that body it cost ~10 ns on the
  `number.int.range` cell (bun/JSC, quiet box) while the emitted validator ran at
  2.63 ns and zod-c's whole `safeParse` at 2.61. The seam was 75% of the cell and
  its SIZE was the whole reason. The cold halves now live in module-level
  `parseGeneral` / `stdValidateGeneral` / `pureFail` / `stdFail`; verdicts, issue
  objects and value identity are unchanged (the pure-seam differential fuzz and
  all 816 specs hold). Measured: `S.parse` 10.2 → 4.9 ns under load; quiet figures
  in the PR.

- [#3348](https://github.com/pyreon/pyreon/pull/3348) [`a7d1d44`](https://github.com/pyreon/pyreon/commit/a7d1d44db8b61d8fb2922ce61a424b32234d4640) Thanks [@vitbokisch](https://github.com/vitbokisch)! - JIT parse: an inline array whose element subtree is pure inline (no fallback
  anywhere under it) no longer materialises `ctx.path` on every parse. Its loop
  index stays PENDING like the static keys already did, and every failure site
  under it — nested arrays included — reconstructs the full path from trailing
  index arguments; only a `_runInto` fallback (or an array whose elements can
  reach one) still flushes the real path. A pure object/array field is also
  absorbed into the enclosing object LITERAL instead of `{}` + per-key
  assignment. Verdicts, issue order and issue paths are byte-identical (816
  specs + the JIT↔interpreter differential fuzz; 6 new path/emit locks incl.
  strict keys, format checks and discriminated-union members under nested
  arrays). Measured raw-emit A/B on a quiet box, two runs: the
  `object.array-of-objects` cell 37–39 → 34–35 ns (a nominal 5–13%, CI-overlap),
  `array.20-objects` unchanged. A small win, stated as one.

- [#3182](https://github.com/pyreon/pyreon/pull/3182) [`576119e`](https://github.com/pyreon/pyreon/commit/576119ec8c36d41750fe2f7277b1a25b4a38ca64) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `.strict()` no longer accepts an unknown key whose name exists on `Object.prototype`.

  The unknown-key scan tested `key in known`, and `in` walks the PROTOTYPE CHAIN — so
  `known` (a plain object holding the shape) reported `toString`, `constructor`,
  `hasOwnProperty`, `valueOf`, `isPrototypeOf`, `propertyIsEnumerable` and
  `toLocaleString` as KNOWN fields, and every one of them slipped through strict mode.
  Rejecting unknown keys is the only thing `.strict()` does, and callers reach for it
  precisely when unknown keys matter, so this defeated the feature for that set of
  names.

  `.catchall()` had the same bug from the same line: those keys were treated as known
  and never validated against the catchall schema, so `catchall(s.string())` silently
  accepted `{ toString: 123 }`.

  Own-key membership (`Object.hasOwn`) is the correct predicate — a shape's OWN keys
  are exactly its declared fields. A field genuinely NAMED `toString` still works.

- [#3183](https://github.com/pyreon/pyreon/pull/3183) [`89c9a19`](https://github.com/pyreon/pyreon/commit/89c9a19e10aa2235388d1d1c4f9ac21189e0a853) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The verdict JIT now serves `.strict()` as well, pairing it with an own-key scan.

  `.strict()` was excluded because rejecting an unknown key needs a scan the inline
  loop does not emit, and silently accepting one would be a validation hole. The
  emission now pairs eligibility WITH the scan, so the two cannot drift apart: the
  predicate is own-key membership (a `Set` built from the shape's keys), matching the
  interpreter's `Object.hasOwn` — never `in`, which walks the prototype chain.

  An all-required shape takes a cheaper route still: because the known-key checks
  already reject a missing required field, "no unknown keys" reduces to a key COUNT,
  and one integer compare replaces N `Set` lookups. A shape with a validly-absent
  field (`s.undefined()`) keeps the scan, since the count identity breaks there.

  Measured on an 8-field object: 244.7ns → 67.9ns (3.6×). In the independent
  typescript-runtime-type-benchmarks harness, `assertStrict` goes 4,012,670 →
  15,153,771 ops/s, narrowing the gap to TypeBox from 19× to 5.2× and to arktype from
  4.5× to 1.2×. It does NOT lead — TypeBox compiles a specialised checker ahead of
  time; this scan is generic.

  `.catchall()` remains refused in both modes: the inline loop skips unknown keys and
  a catchall must VALIDATE them.

- [#3164](https://github.com/pyreon/pyreon/pull/3164) [`41cf641`](https://github.com/pyreon/pyreon/commit/41cf6415f6cad623315f2fbbad460c5a4df2d995) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `.is()` gets its own verdict-only JIT — no output value, no issue objects, no ctx.

  `.is()` previously ran the PARSE validator and threw its issues away, so a boolean
  verdict paid for every `makeIssue`: a `path.slice()`, a params record and a
  template-literal message per failure, plus the strip-clone of the output object it
  never returned. Measured against TypeBox's `Check()` on the same schema, that cost
  `.is()` between 5× and 33× on invalid input and ~2× on valid arrays.

  Measured against an in-run control interleaved with every other cell: **1.2×–25.7×**
  (flat-object invalid 180ns → 7ns, deep-nested invalid 137ns → 7ns, array-of-20 valid
  119ns → 51ns). `.is()` is now fastest or CI-tied on 10 of 12 `check`-axis cells.

  `tryCompileJitCheck` is a second emission from the existing codegen: every failure
  site is a bare `return false`, the root returns `true`, no output is constructed and
  the emitted function takes only the input. Shapes it cannot express — a `_runInto`
  fallback, or a check with neither an inline condition nor a `_pred` predicate, both
  of which need a real ctx to decide — are REFUSED, and `.is()` keeps its previous
  path unchanged.

  Locked by `jit-check-differential.test.ts`, whose whole contract is
  `schema.is(x) === schema.parse(x).ok`. Because the verdict emitter refusing a shape
  would make that comparison compare `parse` to itself and pass vacuously, every block
  also asserts how many of its schemas the emitter actually served, and the 2000-case
  fuzz asserts a coverage floor. Bisect-verified in three directions: dropping a check
  condition, removing the object type guard, and deleting the discriminated-union
  unknown-tag arm each fail the suite with `is() != parse().ok`; restored, 771 pass.

  Also: `typeIssue` built its identical `message` and `fallback` strings with two
  separate template-literal evaluations — now built once.

  It covers `.strip()` (the default) and `.passthrough()`. In verdict mode those are
  the same question — both accept unknown keys, and a verdict builds no output, so
  each only asks whether the known keys are valid — and compiling passthrough took it
  from 256.3ns to 11.0ns on an 8-field object, landing exactly on strip's 11.0ns.
  `.strict()` is deliberately excluded: it must REJECT an unknown key, which needs a
  key scan the inline loop does not emit, and silently accepting one would be a
  validation hole. A `.catchall()` is excluded for the same reason in both modes.

  That gap was found by putting `@pyreon/validate` into the independent
  typescript-runtime-type-benchmarks harness rather than trusting our own numbers: it
  measured us 27x behind TypeBox on the case that uses `.passthrough()`. With the
  extension, the same harness measures 4,159,437 -> 124,809,662 ops/s — ahead of
  TypeBox's 113,006,350. The `.strict()` case is still 19x behind, and that is the
  next lever.

- Updated dependencies [[`443a646`](https://github.com/pyreon/pyreon/commit/443a646875093e1987fbf4be56ffac934ba60c17), [`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`b1f9914`](https://github.com/pyreon/pyreon/commit/b1f991412dbd53cb2e943678aadbe89a6dfdb513), [`e56b865`](https://github.com/pyreon/pyreon/commit/e56b865f08946b7f848906bf2562911fa7f95066), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`cf64ac7`](https://github.com/pyreon/pyreon/commit/cf64ac738115998ade80f3c8ed984a2d109cbc17), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67)]:
  - @pyreon/validation@0.52.0
  - @pyreon/reactivity@0.52.0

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

- Updated dependencies:
  - @pyreon/reactivity@0.51.0
  - @pyreon/validation@0.51.0

## 0.50.0

### Patch Changes

- Updated dependencies [[`b428e47`](https://github.com/pyreon/pyreon/commit/b428e47766cc3c8be381b85458782884a4e3d241)]:
  - @pyreon/validation@0.50.0
  - @pyreon/reactivity@0.50.0

## 0.49.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/validation@0.49.0
  - @pyreon/reactivity@0.49.0

## 0.48.0

### Patch Changes

- [#2359](https://github.com/pyreon/pyreon/pull/2359) [`2ce27e3`](https://github.com/pyreon/pyreon/commit/2ce27e3534a004c7538c6f14219d52136e9d8039) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pure-JIT fast seam: a fully-inline JIT tree (no `_runInto` fallback ⇒ provably no user code, no Promise return, no `pending`) now reuses a per-schema parse context at the public seams (`parse` / `~standard.validate` / `is`) instead of allocating a fresh ctx + issues array per parse, and skips the two branches that are unreachable for such trees. Semantics are byte-identical to the general seam (verdicts, issue objects/paths, value identity, immutable stripped-clone contract) — locked by a new 10,000-case pure-seam differential fuzz that runs interleaved `parse`/`is`/`~standard` input SEQUENCES through the same schema instance (the ctx-reuse hazard surface) against the unchanged general seam. Monomorphic hot-loop wins (rotating valid inputs, consumed results — the shape where allocations can't be engine-elided): scalar number ~35% faster (flips the last documented ArkType edge on the single-schema scalar loop), scalar string ~28% faster (from ~1.4× behind ArkType to a statistical tie at the Result-API floor), flat object `object.user` ~18% faster (flips the monomorphic flat-object row), nested/array shapes ~10–35% faster. Error path, impure schemas (refine/transform/coerce/optional/serverCheck/catch) and `parseAsync` are unchanged.

- Updated dependencies [[`a333656`](https://github.com/pyreon/pyreon/commit/a333656ac79c7a43163b0a07f593aa71a59e124d), [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67), [`1fa3347`](https://github.com/pyreon/pyreon/commit/1fa33473514e64ebc07e3e75ad818fe1a9f89245)]:
  - @pyreon/reactivity@0.48.0
  - @pyreon/validation@0.48.0

## 0.47.0

### Patch Changes

- [#2334](https://github.com/pyreon/pyreon/pull/2334) [`bfaa59d`](https://github.com/pyreon/pyreon/commit/bfaa59df337af89ebf2a8521f6de4e6a294a9984) Thanks [@vitbokisch](https://github.com/vitbokisch)! - JIT-compile discriminated-union roots. `tryCompileJit` now accepts a plain `s.discriminatedUnion(...)` root (and inlines nested DU fields/elements): the discriminant dispatch compiles to a raw-value `switch` when every tag is literal-bakeable (`===` is exactly the interpreter's `Map.get` SameValueZero for everything except NaN — a NaN tag keeps the captured-`Map` small-int dispatch), the matched member's object body inlines through the object codegen with the already-read discriminant preset (single read, no re-check), and non-inlinable members (own checks / strict / catchall) fall back to their `_runInto` closures per case, async members included. Additionally, all-inline-primitive object bodies now construct their strip-clone as ONE object literal (final shape in a single allocation — no empty-object + per-key structure transitions). Interpreter-identical semantics locked by a new DU differential suite (NaN tags, enum discriminants, `__proto__` fields, fallback members, async members, nested DUs) plus DU-root arms in the partial-inline and async differential fuzzers.

- Updated dependencies []:
  - @pyreon/reactivity@0.47.0
  - @pyreon/validation@0.47.0

## 0.46.0

### Patch Changes

- [#2305](https://github.com/pyreon/pyreon/pull/2305) [`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs: fix 4 audit-found manifest inaccuracies that shipped wrong claims to AI assistants via MCP

  - **runtime-dom (safety-inverted):** `dangerouslySetInnerHTML` is intentionally RAW (React parity — developer owns sanitization); the manifest claimed it was sanitized. Also corrected: the Sanitizer API (`el.setHTML`) lives only in the `innerHTML` PROP sink (where it bypasses a custom `setSanitizer` policy), `sanitizeHtml()` itself is always the custom-or-DOMParser allowlist; `_bindText` is emitted for non-computed member chains too (with a `caller` 3rd arg preserving `this`), not "only a bare signal identifier"; KeepAlive's non-thunk `active={cond}` THROWS `TypeError` at mount (no `<Show when>`-style value normalization), it is not "captured once".
  - **validate:** `parseReactiveAsync` DOES supersede stale results (internal version counter — an awaited stale frame resolves to the latest run's verdict); the mistakes entry claimed the opposite. The true residual caveat is no AbortSignal (in-flight validators run to completion). Also updated the stale union prod-crash string (`member._runInto is not a function`, not `member["~standard"] is undefined`).
  - **router:** `onBeforeRouteLeave` called outside setup DOES register (unconditional `router.beforeEach`) — the real failure mode is a LEAKED guard (the `onUnmount` auto-removal never attaches), not "never registers". RouterView also accepts an optional `router` prop.
  - **hooks:** `useScrollLock`'s per-instance `isLocked` guard makes an extra `unlock()` a no-op — it can NOT release another component's lock; corrected to teach the real limitation (one instance holds at most one refcount unit and does not nest).
  - **validation:** schema libraries are detected by duck-typing `~standard` with zero dependency records — they are no longer declared as optional peer dependencies.
  - **compiler:** `_bind` is imported from `@pyreon/reactivity` (not runtime-dom/core).

- [#2236](https://github.com/pyreon/pyreon/pull/2236) [`f1bcdf2`](https://github.com/pyreon/pyreon/commit/f1bcdf23baf538154f43f6eba995e862e62d958e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(validate): source-verified foot-gun catalogs (`mistakes[]`) added to 11 flagship
  APIs (serverCheck, catch, stringbool, formatErrors, or/union, superRefine, instanceof,
  getMeta, preprocess, parseReactiveAsync, nonoptional). Regenerates the MCP api-reference
  validate region. No runtime behavior change — manifest/docs only.

- [#2289](https://github.com/pyreon/pyreon/pull/2289) [`9cf96a3`](https://github.com/pyreon/pyreon/commit/9cf96a33645154a18b68506c7d6ae76db0687317) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Faster valid-path parsing for scalars + flat objects — Pyreon's `s` runtime now beats ArkType on flat-object, nested, number-range, and array valid-parse (was behind on flat-object-with-email + number-range).

  Three JIT/runtime optimizations, all semantics-preserving (JIT↔interpreter differential fuzz + format-registry-routing tests green; error messages, paths, and the client/server `/server` validator swap unchanged):

  - **Format-check JIT inlining.** A format check (`.email()`/`.url()`/`.uuid()`/`.regex()`/…) now exposes a pure `_pred` predicate that the JIT calls on the valid path, invoking the issue-pushing closure ONLY on failure. The old path called a `wrapCheckWithPath` wrapper that pushed/popped `ctx.path` (with a `try/finally`) on EVERY valid parse — the dominant per-field cost of an object with a format field, which kept flat-object-with-email ~1.16× behind ArkType. The resolver is memoized against a registry version counter, so the per-parse `Map.get(name)` string-hash lookup is gone too.
  - **Lazy `EMPTY_PATH` sentinel.** `makeCtx` starts every parse's `path` at a shared frozen empty-array sentinel; a scalar / flat-object parse (path-elided by the JIT) allocates ZERO path arrays. Only a keyed descent that actually writes swaps in a real array (`mutablePath`). Roughly doubles ctx-allocation throughput — the dominant cost of a trivial scalar parse.
  - **Sync-only JIT body.** When a compiled schema tree has no fallback/array subtree (no source of an async result), the generated validator omits the async `A`/`B` pending lists + the `Promise.all` root barrier + the per-call `NOOP` closure — a leaner body the engine optimizes better.

- Updated dependencies [[`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04), [`75a49be`](https://github.com/pyreon/pyreon/commit/75a49befac42202c8237911aa4b111efbbfb1a61), [`cc5250d`](https://github.com/pyreon/pyreon/commit/cc5250d4022638286a0bf89facffb5a585fe2a18), [`19c1ce1`](https://github.com/pyreon/pyreon/commit/19c1ce12a54305ac875d1b19682ecf084addc607), [`f67f3fe`](https://github.com/pyreon/pyreon/commit/f67f3fe451f0aeeb74a024501d30f593ce50b7ff), [`d93e7d3`](https://github.com/pyreon/pyreon/commit/d93e7d3f9a4d679b25a3fc646d99673c2fe276c5), [`c67cbb9`](https://github.com/pyreon/pyreon/commit/c67cbb9795c8f6cfed4669f34d7f726e26f0e10d), [`87ba16e`](https://github.com/pyreon/pyreon/commit/87ba16e3dc9cfa44ef03f8e2cb229a3b6fd11d47), [`661a748`](https://github.com/pyreon/pyreon/commit/661a7485a93abb9fc64592e25c5214b0a27d8597)]:
  - @pyreon/validation@0.46.0
  - @pyreon/reactivity@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/validation@0.45.0
  - @pyreon/reactivity@0.45.0

## 0.44.0

### Minor Changes

- [#2168](https://github.com/pyreon/pyreon/pull/2168) [`0274fb6`](https://github.com/pyreon/pyreon/commit/0274fb6a0f838a9f7b4ec41295adef1bf5ed4e95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/validate` excellence pass — async-composition correctness, a fuzz-found `.catch` bug, JSON Schema emit, and a valid-path perf sweep that wins back the scalar-email benchmark row.

  **Fixes (all bisect-verified, locked by three JIT↔interpreter differential fuzz suites):**

  - Async members (`.refine(async)` / `.transform(async)` / registered `.serverCheck`) now work inside EVERY composition — `union`, `discriminatedUnion`, `intersection`, `map`, `set`, `record`, `tuple` previously hard-errored "async member in sync parse" even under `parseAsync` (and Map/Set silently DROPPED async entries). A sync `parse()` of an async tree now reports the one canonical "use parseAsync" issue at the root.
  - The runtime JIT is async-aware: an async fallback subtree defers onto a pending list the root return awaits (previously any Promise from a fallback hard-errored — `parseAsync` was broken for JIT'd objects with async-refine fields). `serverCheck` no longer disqualifies a tree from the JIT.
  - **`.catch` no longer eats sibling issues under `parseAsync`** (fuzz-found): the catch window snapshotted the shared ctx's issue count across an await, so a concurrent sibling failure could misfire the fallback AND truncate the sibling's issue — an invalid object parsed `ok: true`. `.catch` now runs against a private child ctx.
  - `parseReactiveAsync` supersedes stale in-flight results (the file header claimed this but the implementation didn't do it): an awaited stale frame resolves to the LATEST run's verdict — typing fast can never apply a stale validation.
  - `s.discriminatedUnion` registers `s.enum(...)` / `s.nativeEnum(...)` discriminant values (previously only literals — enum-tagged members were unreachable) and dev-throws at construction on a non-registrable discriminant field or a duplicate tag value.
  - Union members now run against the shared parse ctx: a winning member's `pending` serverCheck entries propagate (previously silently dropped), and per-member result-envelope allocation is gone.
  - `schema['~standard']` is memoized — repeated reads return the same object (was a fresh object + closure per access).

  **New:**

  - `toJsonSchema(schema, { unrepresentable? })` — JSON Schema draft 2020-12 emission from the new `@pyreon/validate/json-schema` subpath (input-shape contract; unrepresentable kinds throw or emit `{}`; cyclic `s.lazy` throws — no `$defs` in v1).
  - `@pyreon/validate` now serves MCP `get_api` (api-reference region migrated).

  **Performance** (process-isolated bench, pooled CI95): scalar-email valid-parse is now 🤝 TIED with ArkType (was 1.4× behind) via a table-driven email scanner (~1.6× the Zod-parity regex, exhaustive+fuzz equivalence-locked); array rows now win 1.9–2.3× vs ArkType (were ~1.1–1.2×) via JIT static-path elision (`ctx.path` untouched on the valid path, full issue paths reconstructed only at failure sites); flat-object narrows to ~1.2× (ArkType aliases the input; Pyreon keeps immutable strip-clone semantics — documented Pareto). Error-path dominance kept on every row (33–44× Zod, 20–53× ArkType).

  **Security hardening:** numeric check bounds (`.min`/`.max`/`.length`/`.gt`/`.lt`/`.between`/`.multipleOf`) are now rendered into the JIT-generated source through `Number`-coercion (`numLit`), so the interpolated token is always a numeric literal — byte-identical for every real bound (incl. `Infinity`), and injection-proof for any non-numeric a raw-JS caller could sneak past the `number` types. Closes the CodeQL code-construction finding at its root (all runtime values were already closure-captured; literals `JSON.stringify`'d — this was the sole raw-value interpolation). Regression-locked by `jit-codegen-safety.test.ts` (bisect-verified: the payload executes at compile time without it).

  **Breaking (pre-1.0):** the never-implemented `ParseCtx.abortOnFirst` field is removed; JIT-compiled schemas now report field-level async-in-sync errors at the ROOT (interpreter parity) instead of a per-field message.

### Patch Changes

- Updated dependencies [[`38deec0`](https://github.com/pyreon/pyreon/commit/38deec0695ae616960966766e530e1b42d138ed1), [`d859370`](https://github.com/pyreon/pyreon/commit/d8593704b0941ef0e51a427147ebce2a385ecae3)]:
  - @pyreon/validation@0.44.0
  - @pyreon/reactivity@0.44.0

## 0.43.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/validation@0.43.1

## 0.43.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.43.0
  - @pyreon/validation@0.43.0

## 0.42.0

### Patch Changes

- [#2132](https://github.com/pyreon/pyreon/pull/2132) [`f2a5a26`](https://github.com/pyreon/pyreon/commit/f2a5a262b5b497e735c825678c2b7a86d55ec87a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/validation` is now the single canonical home for the Standard Schema contract. It owns `StandardSchemaV1<In,Out>` (the strict, spec-accurate type — promoted from `@pyreon/validate`'s superior definition), the lax `StandardSchemaLike` accept-type, `StandardSchemaResult<Out>`, and `StandardSchemaIssue` — and `@pyreon/validate` + `@pyreon/state-tree` now IMPORT them instead of re-declaring their own copies (which could drift). `@pyreon/validation`'s `InferSchema` is also now universal across strategies: it resolves the `~standard.types` phantom (zod/valibot/arktype/`s`) AND, for a schema that omits that optional phantom, the `validate` return — so `@pyreon/state-tree`'s `InferSchemaState` delegates to it with no regression. The legacy `StandardSchemaShape` is kept as a deprecated alias. (`@pyreon/zero` + `@pyreon/zero-content` keep their inline duck-typing — they sit above the fundamentals layer and can't depend on a fundamentals package.)

- Updated dependencies [[`f2a5a26`](https://github.com/pyreon/pyreon/commit/f2a5a262b5b497e735c825678c2b7a86d55ec87a), [`1a29fc3`](https://github.com/pyreon/pyreon/commit/1a29fc3d761b4facfe5e77d1503ffc3fd4f036e3), [`707e1be`](https://github.com/pyreon/pyreon/commit/707e1bee8455d0347dc13dd0f6845dd60971588e)]:
  - @pyreon/validation@0.42.0
  - @pyreon/reactivity@0.42.0

## 0.41.2

## 0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [[`c184330`](https://github.com/pyreon/pyreon/commit/c184330594a7726c4f1f1095cc3a785cfe9ef3f7), [`ed364d2`](https://github.com/pyreon/pyreon/commit/ed364d2a34f4b74df94c02f3c2e630b96a4f2e7f)]:
  - @pyreon/reactivity@0.40.0

## 0.39.0

### Patch Changes

- [#2000](https://github.com/pyreon/pyreon/pull/2000) [`0cd49a7`](https://github.com/pyreon/pyreon/commit/0cd49a710bb361c90a3480938b929103f25240c7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Harden the validation benchmark's objectivity (no runtime changes): per-cell process isolation (every scenario×path×library cell runs in fresh `bun` child processes, 3 pooled so the CI covers process-level jitter), seeded bootstrap 95% confidence intervals with 🤝 tie detection, a cross-library correctness gate before timing, and an explicit author-judge disclosure. Manifest/docs performance claims refreshed to the new verdicts.

- [#1988](https://github.com/pyreon/pyreon/pull/1988) [`17daf5b`](https://github.com/pyreon/pyreon/commit/17daf5b97e0975e3bb3df7992c46ddf452c621b8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `s.union` now accepts the array form `s.union([a, b])` in addition to the rest form `s.union(a, b)`, matching Zod / Valibot / ArkType and staying consistent with `s.tuple([...])` / `s.enum([...])`. Previously the array form was a type error that, if reached at runtime (dynamic construction, `as` cast, plain JS), crashed with a cryptic `member['~standard'] is undefined` deep in the union validator. Non-schema members and unions of fewer than two members now throw a clear `[Pyreon]` error at construction instead of crashing at parse time.

  Also: the JIT object codegen no longer emits the redundant `if (r !== undefined || (key in src))` strip-assignment guard for fields whose valid value is provably defined (inline primitives past their type-guard, and freshly-built nested objects/arrays) — smaller generated validators, behavior-identical (locked by the JIT↔interpreter differential fuzz).

- Updated dependencies [[`fa95aba`](https://github.com/pyreon/pyreon/commit/fa95aba3aebc24d0178093cd89870b8807beca72), [`794fb27`](https://github.com/pyreon/pyreon/commit/794fb27e6fa67e71608b603cd627cf4eff61a102), [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09), [`c82687c`](https://github.com/pyreon/pyreon/commit/c82687c07a2b2ba976787dea74bc891f72a1165a)]:
  - @pyreon/reactivity@0.39.0

## 0.38.0

### Patch Changes

- [#1955](https://github.com/pyreon/pyreon/pull/1955) [`1302e57`](https://github.com/pyreon/pyreon/commit/1302e5726a05a3ffe08f18be75908de4359f3689) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(validate): JIT-inline `between` / `multipleOf` / `startsWith` / `endsWith` / `includes`

  The JIT already inlined the cheap numeric/length conditions (`min`/`max`/`int`/…)
  but fell back to a per-parse CLOSURE call for five more common checks. They are
  all trivially inlinable with a byte-exact condition, so the generated validator
  now emits the comparison directly instead of `H[k](v, ctx)`:

  - `check:number:between` → `v < lo || v > hi`
  - `check:number:multiple-of` → `v % n !== 0`
  - `check:string:starts-with` → `!v.startsWith("…")`
  - `check:string:ends-with` → `!v.endsWith("…")`
  - `check:string:includes` → `!v.includes("…")`

  Each matches its check closure's fail condition exactly (verified by the
  `jit-differential` seeded-fuzz suite — 1000 random object schemas + 300 array
  roots agree JIT-vs-interpreter; 619 tests green). Removes one closure call per
  such check on the valid parse path — measured ~10% faster on a range/positional
  schema with no format checks (e.g. `{ age: between(0,150) }`: ~21ns → ~19ns).

  Note: the flagship valid-parse benchmark rows all carry `string().email()`,
  whose regex closure dominates, so this doesn't move those headline numbers — it
  speeds up the (very common) class of schemas doing numeric-range / prefix /
  suffix / multiple-of validation without a format check.

- Updated dependencies [[`cfa422f`](https://github.com/pyreon/pyreon/commit/cfa422fdb6985e50c74e06cf0f4c1318213d6303), [`0376a3d`](https://github.com/pyreon/pyreon/commit/0376a3ddc75dd1fbee582e7cabe98beb01d60073), [`6ee46e7`](https://github.com/pyreon/pyreon/commit/6ee46e7dca1cb01aacaa7c61ef5dbbcf12b30668)]:
  - @pyreon/reactivity@0.38.0

## 0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.37.0

## 0.36.0

### Minor Changes

- Add the lean validator engine behind compile-time tree-shaking: lean base constructors (`string()`/`number()` — type-check + a generic `.check(...)`, no format methods on the prototype) plus standalone check actions (`minLength`/`email`/`url`/`uuid`/`minValue`/`integer`/`multipleOf`/…), exported from `@pyreon/validate/mini`. This is the target `@pyreon/vite-plugin`'s `optimizeValidators` rewrite lowers chainable `s.` schemas to — so you keep writing the chainable API and the compiler ships the tree-shakeable output (a typical 3-field schema drops ~11 KB → ~6.5 KB gz). `/mini` is also importable directly (`string().check(email(), minLength(2))` / `pipe(string(), email())`) as an escape hatch for dynamically-built schemas or non-Vite bundlers. Mini schemas are Standard Schema-native and produce byte-identical verdicts + issues to the chainable equivalent (parity-locked). Also adds a generic `.check(...actions)` to every schema. The shipped chainable classes are unchanged (zero behavior change for `s.` users). Corrects two stale docs claims (the runtime is not ~3.9 KB at the published entry; the `@pyreon/validate/checks/*` subpath never existed). (7852409)

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.36.0

## 0.35.0

### Minor Changes

- [#1759](https://github.com/pyreon/pyreon/pull/1759) [`b0fe759`](https://github.com/pyreon/pyreon/commit/b0fe7598b0e811788c85fb910c3fa2959e445d0b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(validate): bigint comparison bounds — `.gt` / `.gte` / `.lt` / `.lte` / `.step` / `.between`.

  Numeric parity for `s.bigint()`, matching `s.number()`'s comparison surface:

  - **`.gt(n)` / `.lt(n)`** — strictly greater / less than `n` (EXCLUSIVE bounds; the existing `.min` / `.max` are inclusive-only, so an open interval `gt(0n).lt(100n)` wasn't expressible).
  - **`.gte(n)` / `.lte(n)`** — inclusive aliases for `.min` / `.max`.
  - **`.step(n)`** — alias for `.multipleOf(n)`.
  - **`.between(lo, hi)`** — inclusive range.

  bigints are genuinely used for crypto/financial validation, so symmetric bounds matter. bigint checks use the interpreter closure path (not JIT-inlined, like the existing bigint min/max), so no JIT changes. 11 tests (incl. values beyond `Number.MAX_SAFE_INTEGER`); the exclusive `gt` bound is bisect-verified.

- [#1742](https://github.com/pyreon/pyreon/pull/1742) [`53a75ea`](https://github.com/pyreon/pyreon/commit/53a75ea957efefef5d3ca09dfedc7bd4c05696a2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(validate): `.catch(fallback)` (resilient parse) + `.readonly()` (freeze + `Readonly<T>`).

  Two terminal schema methods from the `s` runtime, matching Zod's surface.

  - **`.catch(value)`** — on parse FAILURE, discard the issues this schema produced and return a fallback instead of erroring. The fallback is a static value or a function of the raw input. Terminal regardless of chain position (`.min(3).catch('x')` ≡ `.catch('x').min(3)`). Scoped per-schema: a caught field failure is substituted while a sibling's failure still fails the object. Async-aware — under `parseAsync`, a failing async `.refine` is caught after the Promise settles.
  - **`.readonly()`** — `Object.freeze` the parsed output (shallow) and mark it `ShallowReadonly<T>` at the type level. Uses a primitive-safe shallow-readonly mapped type (not the built-in `Readonly<T>`, whose `Readonly<unknown>` resolves to `{}` and would break `Schema<T>` → `Schema<unknown>` assignability).

  Both are op-based (no new wrapper classes); a schema carrying either op falls out of the JIT fast path onto the interpreter automatically. 15 new tests, both code paths bisect-verified.

- [#1684](https://github.com/pyreon/pyreon/pull/1684) [`9ce4743`](https://github.com/pyreon/pyreon/commit/9ce474358f4646af32ac06a9a9c3f95da9f5f559) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add coercion: `s.coerce.string()` / `.number()` / `.boolean()` / `.date()` / `.bigint()`.
  Each coerces the input via the JS constructor before validation, then runs the
  primitive's normal checks on the coerced value (`s.coerce.number().int().min(0)`
  accepts `"42"` → `42`). Mirrors Zod's `z.coerce.*`.

- [#1684](https://github.com/pyreon/pyreon/pull/1684) [`9ce4743`](https://github.com/pyreon/pyreon/commit/9ce474358f4646af32ac06a9a9c3f95da9f5f559) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the remaining composition combinators: `map(key, value)` (native `Map<K,V>`),
  `set(value)` (native `Set<V>`), `intersection(a, b)` (must satisfy both; merges object
  outputs → `A & B`), and `lazy(() => schema)` (recursive / self-referential schemas).
  All strictly type-inferred. This brings the `s` runtime to parity with Zod/Valibot on
  composition (only `.required` / `.catchall` and a JIT-codegen fast path remain).

- [#1684](https://github.com/pyreon/pyreon/pull/1684) [`9ce4743`](https://github.com/pyreon/pyreon/commit/9ce474358f4646af32ac06a9a9c3f95da9f5f559) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add composition combinators to the `s` validator: `union`, `discriminatedUnion`
  (O(1) literal-keyed dispatch with precise discriminator errors), `record` (string-keyed
  dictionary, prototype-pollution-safe), and `tuple` (fixed-length positional). All are
  strictly type-inferred — `union(s.string(), s.number())` → `string | number`,
  `tuple([...])` → positional tuple type, `discriminatedUnion` → the exact member union.
  Closes the largest feature gap vs Zod/Valibot (unions/records/tuples were the blocker
  for modeling most real-world API/domain schemas).

- [#1766](https://github.com/pyreon/pyreon/pull/1766) [`bc93849`](https://github.com/pyreon/pyreon/commit/bc93849581ab7bab66d3843bb9cc54fca915e276) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Composition completeness (Zod-4 parity gaps): `s.record(keySchema, valueSchema)` now validates keys against an optional key schema (the single-arg `s.record(valueSchema)` form is unchanged); `s.tuple([...]).rest(schema)` accepts a variadic tail validated against `schema` (length is then "at least the fixed count" instead of exact); `s.set(...)` and `s.map(...)` gain `.min(n)` / `.max(n)` / `.size(n)` size checks (plus `.nonEmpty()` on sets). All checks compose through the existing interpreter path and carry per-check `opts` (code / key / params / fallback / message) like every other built-in check.

- [#1757](https://github.com/pyreon/pyreon/pull/1757) [`4562f97`](https://github.com/pyreon/pyreon/commit/4562f97d3a9c799a1285918c0a1e42581fb1c3fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(validate): composition shorthand methods — `.array()` / `.or()` / `.and()`.

  The Zod-parity chainable composition sugar:

  - **`s.string().array()`** ≡ `s.array(s.string())` — `Schema<T> → ArraySchema<T>`.
  - **`a.or(b)`** ≡ `s.union(a, b)` — `Schema<T | U>`.
  - **`a.and(b)`** ≡ `s.intersection(a, b)` — `Schema<T & U>`.

  They chain and nest (`s.string().min(2).array().min(1)`, `s.number().array().array()`) and infer the right output types.

  **Implementation — tree-shake-safe, no circular import.** The base `Schema` class can't import the composition classes (that would be a load-order-fragile `extends`-time cycle). Instead it holds a tiny late-bound factory registry (reads only); each composition module self-registers its factory from its export's INITIALIZER (`export const array = registerArrayFactory(fn)`). Rollup must evaluate the initializer to produce the used export — so registration is tree-shake-safe for `s`/composition consumers — yet drops entirely for the DX-helpers-only path (verified against the built lib: `s.string().array()` works; a `withField`-only bundle contains zero composition code). The composition return types are `import type`-only in the base (erased → no runtime dependency). A bare `import { string }` that never references composition throws a clear error directing to import `s`.

  14 tests; the base never imports composition as values (the cycle is structurally impossible), and the registration is empirically verified to survive production tree-shaking in `lib/`.

- [#1684](https://github.com/pyreon/pyreon/pull/1684) [`9ce4743`](https://github.com/pyreon/pyreon/commit/9ce474358f4646af32ac06a9a9c3f95da9f5f559) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `s.string().email()` — fix overly-loose default + add server/client precision tiers.

  The default email regex was `^[^\s@]+@[^\s@]+\.[^\s@]+$`, which accepted `a@b.c`
  (single-char TLD) and most malformed input — looser than Zod 4 / Valibot / ArkType
  (all of which reject `a@b.c`). The default is now the modern consensus ('standard')
  regex: requires a 2+ char alpha TLD and rejects leading / consecutive dots.

  New `precision` option on `.email({ precision })`:

  - `'html5'` — exactly what `<input type=email>` accepts (lenient; allows `a@b.c`).
  - `'standard'` — DEFAULT, Zod-4-grade.
  - `'rfc5322'` — `'standard'` + RFC 5321 length limits (local ≤64, domain ≤255,
    total ≤254), for server-authoritative validation. The client uses the lean
    default for fast UX; the server can opt into the stricter tier (bundle size
    doesn't matter server-side) and add `.refine()` for DNS / disposable-domain checks.

  `validateEmail(value, precision?)` is exported for reuse. **Behavior change:** inputs
  the old loose regex wrongly accepted (e.g. `a@b.c`) now fail the default `.email()` —
  pass `{ precision: 'html5' }` to keep the lenient behavior.

- [#1762](https://github.com/pyreon/pyreon/pull/1762) [`6b46b71`](https://github.com/pyreon/pyreon/commit/6b46b71d1aa5c4e1a0f251a8d32f83323c20e37f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Escape-hatch primitives (Zod parity): `s.never()` (accepts no value — every input including `undefined` is an error; pair with `.optional()` to forbid a key only when present), `s.custom<T>(check?, message?)` (validate by a user predicate; with no predicate it accepts everything as `T`, emitting a `custom`-coded issue when the predicate fails), and `s.instanceof(Ctor, message?)` (assert `input instanceof Ctor` — for `File` / `Date` / `URL` / user classes; the default message names the class). All three are real `s` factories with manifest + MCP `get_api` entries.

- [#1781](https://github.com/pyreon/pyreon/pull/1781) [`aa3a8bb`](https://github.com/pyreon/pyreon/commit/aa3a8bbf2947f9e81ed9d24333ab4406ad0eb9ed) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `toFormValidator(schema, t?)` — adapt a `@pyreon/validate` schema into a `@pyreon/form` `schema` validator: a `(values) => Record<field, errorMessage>` function. Runs `schema.safeParse` and maps each issue path to a per-field error via `formatErrorsByPath` (so i18n keys resolve through `t` like every other error); valid input → `{}`. Designed for a flat object schema whose field names match the form's fields. Proven end-to-end by a new dogfood integration test in `@pyreon/form` driving a real `useForm` with an `s.object` schema (field errors, submit gating, blur, error-clearing).

- [#1780](https://github.com/pyreon/pyreon/pull/1780) [`a22d40f`](https://github.com/pyreon/pyreon/commit/a22d40fe5f8b7cec88b514968b8e41f009a70a12) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `schema.is(input): boolean` — a pure boolean validity check (typia's `is<T>` analogue): `true` iff `input` is valid, cheaper than `.parse(...).ok` when you only need the verdict. It's also the runtime half of the compile-time fast path: an internal `_attachCompiledVerdict(fn)` hook lets `@pyreon/vite-plugin` attach `@pyreon/compiler`'s `emitValidator`-produced specialized verdict for EMITTABLE schemas, so `.is()` skips the runtime op-array entirely (the cross-runtime equivalence gate proves the verdict matches). Falls back to `.parse(input).ok` when no verdict is attached; the hook is dropped on any post-attach chained method so a stale verdict can never be used. `.is()` is sync-only — an async schema returns `false` (use `parseAsync`).

- [#1762](https://github.com/pyreon/pyreon/pull/1762) [`6b46b71`](https://github.com/pyreon/pyreon/commit/6b46b71d1aa5c4e1a0f251a8d32f83323c20e37f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `s.nativeEnum(MyEnum)` — validate a VALUE of a TS native `enum` (or a `const` value-object), Zod's `z.nativeEnum`. Output type is the enum's value union (`E[keyof E]`). Correctly filters out the numeric reverse-mappings TS auto-generates (a numeric `enum { A }` compiles to `{ A: 0, 0: 'A' }`, so `'A'` is NOT accepted as input — only `0` is); `getValidEnumValues` is exported for reuse. Also fixes a latent type bug: `PyreonIssue` now declares `code?: string` (it was always set at runtime by `makeIssue`/`makeCheckIssue` but missing from the type, so reading `issue.code` failed to typecheck).

- [#1756](https://github.com/pyreon/pyreon/pull/1756) [`91aa0d0`](https://github.com/pyreon/pyreon/commit/91aa0d04f8ab21b141f3e7e0e4b05f90c02892fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(validate): number comparison methods — `.gt` / `.gte` / `.lt` / `.lte` / `.step` / `.safe`.

  Zod-parity number bounds on `s.number()`:

  - **`.gt(n)` / `.lt(n)`** — strictly greater / less than `n` (EXCLUSIVE bounds). New capability — the existing `.min` / `.max` are inclusive-only, so an open interval like `gt(0).lt(10)` wasn't previously expressible.
  - **`.gte(n)` / `.lte(n)`** — inclusive aliases for `.min` / `.max` (the names Zod migrants reach for).
  - **`.step(n)`** — alias for `.multipleOf(n)`.
  - **`.safe()`** — within the IEEE-754 safe-integer RANGE (`Number.MIN_SAFE_INTEGER` … `MAX_SAFE_INTEGER`). Bounds-only, matching Zod's `.safe()` — NOT an integer-ness check (compose with `.int()` for that).

  `gt` / `lt` / `safe` are inlined on the JIT fast path (cheap comparison conditions); `gte` / `lte` / `step` delegate to the existing checks. 19 tests; both the interpreter check and the JIT inline condition are bisect-verified for `gt`.

- [#1684](https://github.com/pyreon/pyreon/pull/1684) [`9ce4743`](https://github.com/pyreon/pyreon/commit/9ce474358f4646af32ac06a9a9c3f95da9f5f559) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Object algebra on `s.object(...)`: `.pick(keys)` / `.omit(keys)` / `.partial()` /
  `.extend(shape)` / `.merge(other)` / `.keyof()`, plus the unknown-key policy
  `.strip()` (default) / `.strict()` (error on unknown) / `.passthrough()` (keep unknown,
  prototype-pollution-safe). All strictly typed (`Pick` / `Omit` / intersection / key-union).

  Also upgrades object type inference: `.optional()` / `.nullish()` fields (and every
  `.partial()` field) now infer as TRUE optional keys (`{ k?: T }`) instead of
  required-with-undefined (`{ k: T | undefined }`) — matching Zod exactly under
  `exactOptionalPropertyTypes`.

- [#1684](https://github.com/pyreon/pyreon/pull/1684) [`9ce4743`](https://github.com/pyreon/pyreon/commit/9ce474358f4646af32ac06a9a9c3f95da9f5f559) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add missing primitives to the `s` validator: `date` (with `.min`/`.max`), `bigint`
  (with `.min`/`.max`/`.positive`/`.negative`/`.multipleOf`), `null`, `undefined`,
  `void`, `nan`, `symbol`, `any`, `unknown`. Each is fully type-inferred (`Infer<S>`
  yields the exact TS type) and available on the `s.` namespace + as named exports.
  Closes the primitive-coverage gap vs Zod/Valibot from the validation audit.

- [#1734](https://github.com/pyreon/pyreon/pull/1734) [`854b611`](https://github.com/pyreon/pyreon/commit/854b611c24e96e70018c3fb81fe9138d66ab6345) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(validate): `.required()` + `.catchall()` object methods + a parse benchmark vs Zod/Valibot/ArkType

  Closes the two object-algebra follow-ups flagged in `v1.ts`:

  - **`.required()`** — inverse of `.partial()`; unwraps `.optional()` / `.nullish()` fields back to required (round-trips with `.partial()`). `OptionalSchema`/`NullishSchema` now expose their wrapped `inner` schema so `.required()` can rebuild.
  - **`.catchall(schema)`** — validates every unknown key against `schema` and keeps it on the output (Zod semantics); takes precedence over strip/strict/passthrough and is preserved through `.pick`/`.omit`/`.partial`/`.extend`/`.merge`.

  JIT-correctness: `.catchall` disqualifies an object from the JIT plain-object inline path (`jit.ts:isPlainObject` now checks `!_catchall`) — otherwise the shape-only inline loop would silently strip unknown keys without validating them. A catchall object (root or nested under a JIT'd object) falls back to the interpreter, which is correct. Bisect-locked.

  Adds `scripts/bench/core/validate.ts` + the `bench:validate` script — a parse benchmark vs Zod 4 / Valibot 1 / ArkType 2 (warmup + timed-ops harness, `NODE_ENV=production`, a correctness gate asserts all four agree valid/invalid before timing). Result: `@pyreon/validate` is the **fastest on the error/invalid path** across every shape (2.5–50× — early-exit vs rich error allocation), and **2nd-fastest on valid-parse** (behind only ArkType's JIT, faster than Zod + Valibot). The discriminated-union root not being JIT'd is the widest valid-parse gap and the clearest tracked perf follow-up.

  All additive — no breaking changes. 348 tests (6 new), all features bisect-verified.

- [#1762](https://github.com/pyreon/pyreon/pull/1762) [`6b46b71`](https://github.com/pyreon/pyreon/commit/6b46b71d1aa5c4e1a0f251a8d32f83323c20e37f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(validate): schema transform/refine completeness — `.pipe()` / `.superRefine()` / `.preprocess()` / `.nonoptional()`.

  Closes the remaining Zod-parity gaps in the transform/refine surface:

  - **`.pipe(target)`** — validate with `this`, then feed the (validated, transformed) output into `target`. Ideal for `coerce → validate` chains (`s.string().transform(Number).pipe(s.number().positive())`). Short-circuits if `this` fails; async-aware. Output type is `target`'s.
  - **`.superRefine(fn)`** — like `.refine`, but the callback gets a `ctx` and may add ANY number of issues (or none) via `ctx.addIssue({ message, path? })` — for cross-field validation reporting multiple problems at once. Runs only if `this` passed.
  - **`s.preprocess(fn, schema)`** — transform the raw input BEFORE `schema` validates it (Zod's `z.preprocess`), e.g. trim/coerce before the type-check.
  - **`.nonoptional(message?)`** — reject `undefined` (Zod 4), re-requiring a present value after an `.optional()`.

  All four are **wrapper schemas** (`PipeSchema` / `SuperRefineSchema` / `PreprocessSchema` / `NonOptionalSchema`) with a custom `_compileType` — zero changes to the shared compile pipeline. New exports: `preprocess` (+ on the `s` namespace), `SuperRefineCtx` type. 12 tests; superRefine's `addIssue` and preprocess's pre-validation transform are bisect-verified.

- [#1739](https://github.com/pyreon/pyreon/pull/1739) [`2c903b6`](https://github.com/pyreon/pyreon/commit/2c903b63ef1bd0488d8d2aecc1ccf01cd420728f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(validate): client/server validation tiers — `.serverCheck(key)` + `Result.pending` + `parseAsync` context.

  One shared schema, a thin client and a heavy server. `.serverCheck(key, opts?)` declares a server-only validation step (unique-email, breach-check, DNS-MX, cross-field DB lookups). On the **client** (no validator installed) it's a no-op: the value passes and the deferred check is recorded on `Result.pending` — so the UX can show a "checking…" affordance. On the **server**, the validator registered via `registerServerCheck(key, fn)` (from `@pyreon/validate/server`) runs, sync or async; an async check promotes the parse to `parseAsync(input, { context })`, which threads an opaque context (DB handle, request) to the validator.

  Enabling infrastructure shipped alongside:

  - **Async-aware object fields and array elements.** A field/element validator that returns a Promise (an async `.serverCheck` / `.refine` under `parseAsync`) is now collected and awaited instead of rejected as "async in sync parse". The all-sync path is unchanged (no Promise allocation, byte-identical behavior).
  - **Sync/async parity in the compile pipeline.** When a composite type-check resolves async, the object/array's own checks/transforms/refines run against the resolved value, and are skipped when an async field already failed — matching the synchronous early-return semantics.
  - **JIT correctness.** A schema containing any `serverCheck` is never JIT-compiled (the generated sync code can't await); it uses the async-aware interpreter. Issue `path` is snapshotted at the check site, so a field/array-element check reports the correct path even though it resolves after the path unwinds.

  New exports: `registerServerCheck` / `uninstallServerCheck` / `ServerCheckFn` (from `@pyreon/validate/server`); `installServerCheck` / `getServerCheck` / `uninstallServerCheck` / `ServerCheckFn` and the `PendingCheck` type (from the main entry). `Result<T>`'s ok-branch gains an optional `pending?: ReadonlyArray<PendingCheck>` (additive — existing consumers unaffected). `parseAsync` now accepts an optional `{ context }` second argument.

- [#1685](https://github.com/pyreon/pyreon/pull/1685) [`7704ac1`](https://github.com/pyreon/pyreon/commit/7704ac16622a5ba6a480fef1c4364cbe8207fbb7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Shared client/server validation — one schema, one syntax, lightweight on the client and
  superior on the server.

  A new format registry lets a format check resolve a lightweight in-bundle validator by
  default (client) and a heavy superior validator when `@pyreon/validate/server` is imported
  (server). The SAME shared schema (`s.string().email()` / `.phone()`) validates leniently

  - fast on the client and strictly on the server — with the heavy server code tree-shaken
    out of the client bundle entirely (proven: the disposable-domain list / strict validators
    are absent from the main-entry bundle; present only in `@pyreon/validate/server`).
  * **New formats** everyone needs: `s.string().phone()` (lightweight E.164 shape; the
    server upgrades it to full E.164 / `libphonenumber`-grade), `.ip()` (v4/v6), `.creditCard()`
    (Luhn + length). Exported standalone validators: `validatePhone` / `validateIp` /
    `validateCreditCard`.
  * **`@pyreon/validate/server`** (new subpath, side-effect install): strict email (rfc5322
    length + disposable-domain blocklist, extensible via `addDisposableDomains`) + strict
    phone (full E.164, requires `+`). `installServerValidators()` / `isDisposableEmail` /
    `strictEmail` / `strictPhone` exported. Async DNS-MX / BIN checks compose via
    `.refine(asyncFn)` + `parseAsync`.
  * **`installFormatValidator(name, fn)`** — public API to plug your own superior validator
    for any format (e.g. wire `libphonenumber-js` server-side).

  The mechanism: presence of an installed heavy validator IS the client/server switch — the
  client never imports `/server`, so its registry stays empty (light) and the heavy code
  never reaches the browser; the server imports `/server` and the same schemas validate
  strictly. Resolved at parse time, so it works even with the compile-once validator cache.

- [#1772](https://github.com/pyreon/pyreon/pull/1772) [`b74d773`](https://github.com/pyreon/pyreon/commit/b74d773a7ed348790e5648cd3599d95f7aec508b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - String format long-tail (Zod-4 parity): `s.string()` gains `.cuid()` (v1 cuid, distinct from the existing `.cuid2()`), `.base64url()` (URL-safe alphabet), `.cidr()` (IPv4/IPv6 CIDR notation — splits on `/` and reuses the vetted IP regexes + an in-range prefix check, avoiding a ReDoS-prone IPv6 regex), `.duration()` (ISO 8601 duration, e.g. `P3Y6M4DT12H30M5S` / `PT1H`), and `.e164()` (E.164 phone). All route through the same client/server `resolveFormat` registry as the other formats and carry per-check `opts`.

- [#1745](https://github.com/pyreon/pyreon/pull/1745) [`feff537`](https://github.com/pyreon/pyreon/commit/feff5377d068298ec0a936381bcafedec3bd9a68) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(validate): modern string format checks — `cuid2` / `ulid` / `nanoid` / `emoji` / `base64` / `jwt`.

  Adds the modern ID + encoding formats every Zod/Valibot migrant expects, as `s.string()` methods:

  - `.cuid2()` — lowercase alphanumeric, starts with a letter
  - `.ulid()` — Crockford base32, 26 chars (case-insensitive)
  - `.nanoid()` — URL-safe alphabet (`A-Za-z0-9_-`)
  - `.emoji()` — one or more emoji code points (Unicode property escapes)
  - `.base64()` — standard alphabet with optional `=` padding
  - `.jwt()` — three base64url segments (`header.payload.signature`)

  Each routes through the **client/server registry seam** (`resolveFormat`), so a server can swap in a stricter validator for any of them in place via `installFormatValidator(name, fn)` — the same mechanism `@pyreon/validate/server` uses to upgrade `email` / `phone`, without touching the shared schema. (`datetime` is intentionally omitted — already covered by `.iso.dateTime()`.)

  15 new tests; the registry-routing + check logic both bisect-verified. No new public exports (these are `s.string()` methods, like the existing `.email()` / `.uuid()`), so no manifest `api[]` / snapshot change.

- [#1762](https://github.com/pyreon/pyreon/pull/1762) [`6b46b71`](https://github.com/pyreon/pyreon/commit/6b46b71d1aa5c4e1a0f251a8d32f83323c20e37f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(validate): `s.stringbool()` + manifest `api[]` enrichment for the new methods.

  - **`s.stringbool(opts?)`** — coerce a boolean-ish STRING to a real boolean (Zod 4's `z.stringbool`). Type-checks a string, then maps configured truthy/falsy tokens (case-insensitive, trimmed; defaults `true`/`1`/`yes`/`on`/`y`/`enabled` ↔ `false`/`0`/`no`/`off`/`n`/`disabled`) to `true`/`false`; anything else errors. Stricter + more explicit than `s.coerce.boolean()` (which applies JS truthiness to any input). Custom `truthy` / `falsy` / `message` via options.
  - **Docs:** added `api[]` manifest entries (→ MCP `get_api` + the generated reference page) for the notable methods shipped across this batch that were changeset-only: `array` / `or` / `and` / `pipe` / `superRefine` / `preprocess` / `nonoptional` / `stringbool`.

  19 stringbool tests; manifest snapshot updated to 21 entries.

### Patch Changes

- [#1688](https://github.com/pyreon/pyreon/pull/1688) [`0f32910`](https://github.com/pyreon/pyreon/commit/0f3291083795e3b48ca5567e1f62b1dc5258e0e3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Recursive JIT validator codegen — faster on more shapes, two latent bug-fixes.

  The `s` validator's JIT fast path now compiles a whole composite tree to ONE
  specialized function instead of only a flat object-of-primitives. It recurses
  into nested objects, composite array elements, **array roots**, and now also
  **inline-primitive roots** (`s.number().int().min(0).max(150)`), inlining
  every level's type guard + cheap check conditions with zero closure calls on
  the valid path.

  Measured (monomorphic / real-app usage, separate process per lib — see
  `bench/validation-mono.ts`): Pyreon now **beats or ties ArkType** on
  `number.int.range` (7.0 vs 8.4ns), `object.deep-nested` (27.4 vs 27.5ns) and
  `array.20-objects` (163 vs 187ns), and stays 3–10× faster than Zod/Valibot —
  on top of the existing 15–48× error-path wins.

  Two latent correctness bugs in the old flat JIT are fixed in the same change
  (both were masked because no test exercised the shape):

  - a number **field** accepted `NaN` (`typeof NaN === 'number'`); it is now
    rejected, matching the interpreter and a bare `s.number()` root.
  - an array carrying its **own** `.refine()` / `.transform()` had that op
    silently dropped (the array branch only ran check ops); such arrays now fall
    back to the interpreter, which runs the refine.
  - a coercing schema (`s.coerce.number()`) used as an object **field** skipped
    coercion; it now correctly coerces.

  A **differential fuzz harness** (`src/tests/jit-differential.test.ts`, 1300+
  seeded cases) now runs every JIT-able schema through BOTH the JIT and the
  interpreter and asserts byte-identical `{ value, issues }`. It is the permanent
  correctness gate for the JIT, and it immediately found two more divergences
  that are fixed here:

  - a `literal()` type-mismatch emitted the generic "Expected literal, received
    X" issue instead of the interpreter's `invalid_literal` "Expected <value>".
  - an array's own `min`/`max`/`length` check ran even when an element already
    failed; the interpreter skips checks once the type-check produced issues.
    The JIT now runs array checks AFTER the element loop and only when it added
    no issues — matching the interpreter exactly.

  No public API change. A codegen depth cap bounds the emitted function on
  pathologically deep schemas (the subtree beyond it uses the interpreter).

- [#1749](https://github.com/pyreon/pyreon/pull/1749) [`73ccb68`](https://github.com/pyreon/pyreon/commit/73ccb68938cfa572ca8314b711224aeab52c8c65) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(validate): route `url` / `uuid` / `iso.date` / `iso.dateTime` / `iso.time` through the client/server format registry.

  These five string formats validated against a hardcoded regex, so — unlike `email` / `phone` / `ip` / `creditCard` (and the new cuid2/ulid/nanoid/emoji/base64/jwt) — a server could NOT upgrade them via `installFormatValidator`. They now route through `resolveFormat(name, lightDefault)` like every other format, so **all** string formats are client/server-upgradeable.

  The client default behavior is unchanged (same regexes); the method signatures are unchanged. Registry names: `url`, `uuid`, `iso-date`, `iso-datetime`, `iso-time`.

  9 tests; the routing is bisect-verified (reverting `uuid` to the hardcoded regex fails the upgrade specs).

- [#1684](https://github.com/pyreon/pyreon/pull/1684) [`9ce4743`](https://github.com/pyreon/pyreon/commit/9ce474358f4646af32ac06a9a9c3f95da9f5f559) Thanks [@vitbokisch](https://github.com/vitbokisch)! - JIT validator codegen — the "fastest" path. Pure object-of-primitives / primitive-array
  schemas now compile to a flat, monomorphic `new Function`-generated validator that
  inlines the object type guard, field access, primitive `typeof` checks, and cheap
  check conditions (length / numeric comparisons), while reusing the existing per-check
  issue logic for correctness. Anything it can't inline (optional/nested/transform/refine/
  union/record/tuple/coerce/…) falls back per-field to the interpreter, and unsupported
  roots return to the interpreter entirely — so it is always correct, fast where it can be.

  Measured vs the audit harness (Node 24, darwin/arm64): object-of-4-fields valid parse
  **262 → 75 ns** (3.5×; now 2nd only to ArkType's 46 ns, beating Zod 205 / Valibot 142),
  the same invalid **300 → 99 ns** (3×), 20-element array valid **1610 → 228 ns** (7×;
  1.2× ArkType, beating Zod 1.64µs / Valibot 1.24µs). Pyreon `s` goes from slowest to a
  close 2nd on valid-parse, decisively faster than Zod + Valibot. (ArkType's mature JIT
  still edges it 1.2–1.6× — being literally fastest-of-all remains a tracked follow-up.)

- [#1684](https://github.com/pyreon/pyreon/pull/1684) [`9ce4743`](https://github.com/pyreon/pyreon/commit/9ce474358f4646af32ac06a9a9c3f95da9f5f559) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Object / array / record / tuple / discriminatedUnion parse is now 33–75% faster:
  child values are validated against the SHARED parse context via a new `_runInto`
  fast path instead of `~standard.validate`, eliminating a per-field `ctx` allocation,
  a per-field result-object allocation, and a per-issue path spread. Measured (vs the
  validation-audit harness): object-of-4-fields valid parse 393→262 ns (−33%), the
  same invalid 1180→300 ns (−75%, now the fastest of Zod/Valibot/ArkType on that op),
  20-element array valid parse 3434→1610 ns (−53%, now beats Zod). Also fixes a latent
  correctness bug surfaced by the change — issue `path`s were stored as references to
  the mutated `ctx.path` array (reading back as `[]` after parse unwound); issue paths
  are now snapshotted at creation.
- Updated dependencies []:
  - @pyreon/reactivity@0.35.0

## 0.34.0

### Patch Changes

- [#1611](https://github.com/pyreon/pyreon/pull/1611) [`038a58c`](https://github.com/pyreon/pyreon/commit/038a58c0f39a35ad4338f6d2596c33c47e4e30cc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal coverage hardening — documented `v8 ignore`s for genuinely-unreachable
  defensive guards (deepMerge's non-plain-input safety net, the plain-mode
  `config.state ?? {}` fallback that `model()` rejects upstream, the
  `snapshotValue` meta-guard already gated by `isModelInstance`, the nested-walk
  `applyPatch` non-instance guard) + a test for the `onValidationError`-suppressed
  patch path. No behavior change. Branches → 98.85%, S/F/L → 100%.
- Updated dependencies [[`66d44c5`](https://github.com/pyreon/pyreon/commit/66d44c58920bf81848e9ba858c413a88727a3c65)]:
  - @pyreon/reactivity@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.33.0

## 0.32.0

### Patch Changes

- [#1499](https://github.com/pyreon/pyreon/pull/1499) [`4529407`](https://github.com/pyreon/pyreon/commit/4529407d69ba0875568b5c78ff14e2850aa2d690) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Core + fundamentals deep-audit fixes. `@pyreon/validate`: corrected the outdated "Pyreon does NOT ship its own validator runtime / ~1-2KB gz" claim across the entry docstring, README, manifest, and docs page — since v1 the package ships Pyreon's own `s` validator runtime; the accurate, measured contract is tree-shaking (DX-helpers-only import ≈0.5KB gz; the runtime ≈3.9KB gz pulled in only when `s`/primitives are imported). `@pyreon/code`: minimap's canvas click listener is now stored and explicitly removed in the plugin's `destroy()` — completes the destroy contract (the listener was element-scoped so it normally died with the canvas, but explicit removal protects against any external retention of the canvas). `@pyreon/runtime-dom`: fixed a misleading dev-gate comment in template.ts (claimed `import.meta.env.DEV`; the code correctly uses the bundler-agnostic `process.env.NODE_ENV !== 'production'` gate).

- Updated dependencies [[`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`e36bbe5`](https://github.com/pyreon/pyreon/commit/e36bbe52e7f1417a703b4e6ce23281c448d9132f), [`65ccdf2`](https://github.com/pyreon/pyreon/commit/65ccdf2ad95a16b676b58948acea51f957e5cf62), [`7f89196`](https://github.com/pyreon/pyreon/commit/7f89196dd3d99f61b0bba032481b9d389fdd8264)]:
  - @pyreon/reactivity@0.33.0

## 0.31.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.33.0

## 0.30.0

### Patch Changes

- Updated dependencies [[`6feb9d4`](https://github.com/pyreon/pyreon/commit/6feb9d4bc8cc873191bfe97fac0afb88d5135388), [`960bb0f`](https://github.com/pyreon/pyreon/commit/960bb0f139839de49508d836878b98556b1c7d07), [`b720267`](https://github.com/pyreon/pyreon/commit/b720267f0d9fbe260398c56d49834dc1dd2b09fb)]:
  - @pyreon/reactivity@0.33.0

## 0.29.0

### Patch Changes

- Updated dependencies [[`c54ce0f`](https://github.com/pyreon/pyreon/commit/c54ce0f284dab0335d9b597488ba75c6dea92b43), [`6d3e085`](https://github.com/pyreon/pyreon/commit/6d3e085183ec42883a842967afe22f806f0ea21d), [`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0)]:
  - @pyreon/reactivity@0.33.0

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

## 0.28.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.33.0

## 0.27.1

## 0.27.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/reactivity@0.33.0

## 0.26.3

## 0.26.2

## 0.26.0

### Minor Changes

- [#966](https://github.com/pyreon/pyreon/pull/966) [`77ba200`](https://github.com/pyreon/pyreon/commit/77ba200143f6092bbea41737e86612f6a75ed8bf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(validate): chainable `.toLowerCase()` / `.toUpperCase()` / `.trim()` on StringSchema + coverage hardening (closes BELOW_FLOOR_EXEMPTIONS)

  The validator's `core/ops.ts` declared `Op` kinds for `to-lower-case`/
  `to-upper-case`/`trim` from v1 (PR [#952](https://github.com/pyreon/pyreon/issues/952)) but never exposed chainable
  methods for them — the gap that drove the temporary `BELOW_FLOOR_EXEMPTIONS`
  entry for `@pyreon/validate` at 80/75/80 vs the 90/85/90 fundamentals
  floor. This PR ships the missing chainable surface AND lifts coverage
  from 83.58 → 98.69% statements / 78.38 → 94.3% branches / 83.21 → 98.6%
  functions via 46 additional bisect-targeted tests across the string
  transforms + `pipe()` invocation paths + uncovered-but-typed branches
  in number/array/object/schema/issue.

  What changes for users:

  ```ts
  import { s } from '@pyreon/validate'

  // New: declarative case + whitespace transforms — applied before any
  // further checks, so `.trim().min(3)` works the way it reads.
  const handle = s.string().trim().toLowerCase().min(3)
  handle.parse('  Alice  ') // → { ok: true, value: 'alice' }
  ```

  Internally these are `{ kind: 'transform', fn }` ops with the same
  compile-once-cached-thereafter contract as `.transform(fn)` — no new
  hot-path cost.

  Coverage exemption + lowered vitest thresholds removed in the same PR;
  `@pyreon/validate` now sits at the fundamentals 90/85/90 floor with
  significant headroom.

- [#952](https://github.com/pyreon/pyreon/pull/952) [`c288ea4`](https://github.com/pyreon/pyreon/commit/c288ea4a5356d7c0bb92a32914a2243a5c6e1311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(validate): Pyreon's own validator library — Standard Schema-native, hybrid chainable + function-comp API

  **This is a major rev that turns `@pyreon/validate` from a DX overlay (its previous shape — `withField` / `parseReactive` / `formatErrors` only) into a full Pyreon-owned validator runtime. The DX layer stays — it now works on top of Pyreon's own schemas AND any other Standard Schema validator (Zod 3.24+, Valibot 1.0+, ArkType 2.0+, typia, etc.).**

  ## What ships

  ### Hybrid API surface — chainable + function-comp

  ```ts
  // Chainable (Zod-like, familiar):
  import { s } from '@pyreon/validate'

  const userSchema = s.object({
    name: s.string().min(2).max(50).field({ label: 'Name' }),
    email: s.string().email().field({ i18nLabel: 'auth.email' }),
    age: s.number().int().between(0, 150).optional(),
  })

  type User = s.Infer<typeof userSchema>

  // Function-comp (Valibot-like, tree-shake-friendly):
  import { object, string, number, email, min, max, int, between, optional } from '@pyreon/validate'

  const userSchema = object({
    name: string().min(2).max(50).field({ label: 'Name' }),
    email: string().email().field({ i18nLabel: 'auth.email' }),
    age: number().int().between(0, 150).optional(),
  })
  ```

  Both produce identical schema instances. Internally a single `Schema<T>` class with an `_ops` list; chainable methods append; the compiler turns the ops into a single closure on first parse — chain-friendly DX, no method-dispatch cost per parse.

  ### v1 surface
  - **Primitives**: `string`, `number`, `boolean`, `literal`, `enum` (exported as `enum_` to avoid the reserved-word collision; `s.enum` alias works)
  - **Composition**: `object`, `array`
  - **Modifiers**: `optional`, `nullable`, `nullish`, `default`, `transform`, `refine`, `brand`, `describe`, `field`
  - **String checks**: `min`, `max`, `length`, `nonEmpty`, `regex`, `email`, `url`, `uuid`, `iso.date`, `iso.dateTime`, `iso.time`, `startsWith`, `endsWith`, `includes`
  - **Number checks**: `min`, `max`, `int`, `finite`, `positive`, `negative`, `nonNegative`, `nonPositive`, `between`, `multipleOf`
  - **Array checks**: `min`, `max`, `length`, `nonEmpty`
  - **Parse entry points**: `.parse(input)` → `Result<T, Issue[]>` (no throw); `.parseOrThrow(input)` → `T` (throws `ValidationError`); `.safeParse(input)` (Zod-compat alias); `.parseAsync(input)` for async refines; `~standard.validate(input)` for Standard Schema interop
  - **Type helpers**: `Infer<S>`, `Input<S>`, `Output<S>`
  - **DX layer (unchanged from prior shape)**: `withField` / `getMeta` / `resolveMetaField`, `parseReactive` / `parseReactiveAsync` / `watchValid`, `formatError` / `formatErrors` / `formatErrorsByPath`

  ### Standard Schema-native

  Every schema implements `StandardSchemaV1` directly. This means:

  - Existing `@pyreon/form` (which accepts StdSchema via `bindSchema()` in `@pyreon/validation`) works with Pyreon-validate schemas with zero adapter overhead.
  - DX helpers (`withField` / `parseReactive` / `formatErrors`) work on Pyreon-validate schemas AND any other StdSchema validator — full backward compat for users who already have Zod / Valibot / ArkType schemas.
  - A future compiler-emit PR can target any Standard Schema validator (Pyreon-validate or external) — the `_compiled` sidecar contract is generic.

  ### Issues carry i18n keys natively

  Every built-in check emits issues with pre-populated `code` / `key` / `params` / `fallback`. `s.string().min(2).parse('a')` produces:

  ```ts
  {
    ok: false,
    issues: [{
      code: 'too_small',
      key: 'validate.string.too-short',
      params: { min: 2, actual: 1 },
      fallback: 'Must be at least 2 characters',
      message: 'Must be at least 2 characters',
      path: [],
    }]
  }
  ```

  Apps pipe `result.issues` through `formatErrors(issues, t)` from `@pyreon/i18n` to get translated strings.

  ### Tests + validation
  - **113 tests** covering primitives × checks × composition × modifiers × parse paths × hybrid-API parity × cross-lib StdSchema compat (Pyreon-validate schemas plugged into `@pyreon/validation`'s `wrapStandardSchema`).
  - **Typecheck + lint + repo-wide gates** all green.
  - **3 bisect-verified specs**: string type-check disabled → 4 specs fail; optional/nullish modifier prelude disabled → 4 specs fail; object unknown-key stripping disabled → 1 spec fails.
  - Bundle size **4.41 KB gz** (locked at 5.5 KB with 25% headroom).

  ### Out of scope (deliberate v1 deferrals)
  - **PR [#2](https://github.com/pyreon/pyreon/issues/2) — Compiler-emit.** `@pyreon/compiler:analyzeValidate()` emits typia-class specialized validators per schema at build time, working against any Standard Schema validator. Plan documented in `.claude/plans/synchronous-chasing-puffin.md`.
  - **PR [#3](https://github.com/pyreon/pyreon/issues/3) — Composition surface.** `tuple`, `record`, `union`, `discriminate`, `intersection`; primitive `date`, `bigint`, `null`/`undefined`/`void`; modifiers `.pick`, `.omit`, `.partial`, `.required`, `.extend`, `.merge`, `.coerce`.
  - **PR [#4](https://github.com/pyreon/pyreon/issues/4) — `@pyreon/feature` migration.** `defineFeature` defaults to Pyreon-validate schemas; existing Zod adapter remains.
  - **PR [#5](https://github.com/pyreon/pyreon/issues/5) — `@pyreon/zero` loader integration.** Loaders / search-param validators take Pyreon-validate or any StdSchema directly.

  ## Supersedes PR [#952](https://github.com/pyreon/pyreon/issues/952)

  PR [#952](https://github.com/pyreon/pyreon/issues/952) introduced `@pyreon/validate` as a DX-only overlay on top of any Standard Schema validator. This PR keeps every line of that DX code (it's verbatim — `withField` / `parseReactive` / `formatErrors` and their 53 tests) AND adds the actual validator runtime. PR [#952](https://github.com/pyreon/pyreon/issues/952) is closed in favor of this PR.

### Patch Changes

- Updated dependencies [[`885d6d9`](https://github.com/pyreon/pyreon/commit/885d6d95f02b9dd1b462c1ba1114ecf94350671a), [`cc8e6ac`](https://github.com/pyreon/pyreon/commit/cc8e6ac08faaea4e486cbb09d1ea22404421e8b6), [`ba09525`](https://github.com/pyreon/pyreon/commit/ba09525e947ebff5573222332bd0f1548fcfae77), [`a31f7dd`](https://github.com/pyreon/pyreon/commit/a31f7dd8f8ddba6864c69bbf53117d36ddd477a3), [`71901d4`](https://github.com/pyreon/pyreon/commit/71901d4366e993542a0a8252647b7a4b0e8ec3d2), [`1921168`](https://github.com/pyreon/pyreon/commit/192116843a0547c777e884f0254ffc51a69bfae1), [`749c2f4`](https://github.com/pyreon/pyreon/commit/749c2f435909740ea43d528ebfc00a2155e64f74)]:
  - @pyreon/reactivity@0.33.0
