# @pyreon/form

## 0.64.0

### Patch Changes

- Updated dependencies [[`a14f918`](https://github.com/pyreon/pyreon/commit/a14f91818febd7974a692a267b5abef4b9ebeb15), [`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/core@0.64.0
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

- Updated dependencies [[`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e), [`dd3c197`](https://github.com/pyreon/pyreon/commit/dd3c1974fc4cb162f91686d1ff67de21c0b84964), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8)]:
  - @pyreon/core@0.63.0
  - @pyreon/native-compiler@0.63.0
  - @pyreon/validation@0.63.0
  - @pyreon/reactivity@0.63.0

## 0.62.0

### Minor Changes

- [#5768](https://github.com/pyreon/pyreon/pull/5768) [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix: in an app that comes from React or Preact, a form, a query and every other `use…` of Pyreon lasts as long as its component

  The body of a component runs again there with every state change, and a hook of Pyreon that it calls used to start over each time. A form lost what was typed, a table its sorting, a drag ended. **A body that read `useQuery()`, such as `data()` or `isFetching()`, asked the server again and again, without end.** If your app has one, update.

  Now what such a hook makes lasts, as with the hooks of React:

  - **`useQuery`, `useInfiniteQuery`, `useQueries`, `useMutation`, `useStream`** ask once for each key, and show what they got.
  - **`useForm`, `useFieldArray`, `useTable`, `useFlow`, `useVirtualizer`, `useUploader`**, the hooks of `@pyreon/dnd` and those of a feature keep their state.
  - **`useHotkey`** knows the first key of `g d` when the second one comes, and `once` is once. **`useCommand`** stays in its place in the list. **`useScript`** loads its script once, `useImage` keeps an image that is there, and a file dialog may stay open.
  - **`useUpdateEffect`** no longer cancels a delayed save at the next render, and **`useEditorSignal`** no longer writes over a text that is not finished.
  - The options are those of the last run: another `queryKey` asks for that one, and `onSubmit` sees the state on the screen. What a hook starts with counts once, such as `initialValues`.

  The same holds in the layers for Vue, Solid and Svelte. A component of Pyreon itself runs once, as before.

  Upgrade: manual — only in an app with a compat layer: a form whose `initialValues` come from state that changes keeps the first ones. Give the component a `key`, or call `form.reset(values)`. The edit form of a feature does it by itself: another `id` is another form. A bare `signal()` in such a body still starts over with each run; keep state in `useState()`.

### Patch Changes

- [#5782](https://github.com/pyreon/pyreon/pull/5782) [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The type you give to these functions can be an `interface`, not only a `type`: `useForm<User>()` and the rest of `@pyreon/form`, `defineFeature<User>()`, the schema adapters of `@pyreon/validation`, `defineStore`, `syncedStore`, `useUrlState(defaults)`, `serverIsland<Props>()`, `getSession<Visitor>()`, `useSession` and `requireUser`.

- [#5795](https://github.com/pyreon/pyreon/pull/5795) [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native compiler knows for every name of an app what it stands for: the export of a package (also behind an alias, a namespace import, or another package that passes it on), a declaration of the app with its file, a local variable, or nothing. The Swift and Kotlin output is the same.

  A plugin of the native compiler reads it with `bindingOf(node)` from `@pyreon/native-compiler/plugin-api`.

  `@pyreon/compiler/jsx-auto-imports` has the list of the elements that a `.tsx` file uses without an import. The Vite plugin and the native compiler read the same one.

  Upgrade: manual — for authors of plugins of the native compiler. A plugin that returns IR of its own makes identifiers and elements with `madeIdentifier` and `madeElement`, and copies IR with `cloneIr` instead of `structuredClone`; the types of the two nodes ask for it.

- Updated dependencies [[`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`fecb11d`](https://github.com/pyreon/pyreon/commit/fecb11d16a96a8cd4e48abeea345b5c9bb13a68a), [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a), [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`8434418`](https://github.com/pyreon/pyreon/commit/8434418b713ac4eaf717e70ac3bb96a03be0ca79), [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`9d2bb98`](https://github.com/pyreon/pyreon/commit/9d2bb9882194f68a88ca78e7389943c52b01f638), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/validation@0.62.0
  - @pyreon/reactivity@0.62.0
  - @pyreon/core@0.62.0
  - @pyreon/native-compiler@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.61.1
  - @pyreon/reactivity@0.61.1
  - @pyreon/validation@0.61.1

## 0.61.0

### Minor Changes

- [#5668](https://github.com/pyreon/pyreon/pull/5668) [`3582c01`](https://github.com/pyreon/pyreon/commit/3582c01d88f82c12d5a22c851f3a1c076dfd21b1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A submit that is refused because of a field that is not on the page gets an answer. `form.error()` is set, `formMessage(form, failed)` returns your text, and the console names the field in development. What the server says about such a field becomes the message of the form.

  Upgrade: manual — a form that shows the error of a field only through `form.errors()` shows the message of the form too. Bind the element with `form.errorProps(name)`, and only the error of the field is left.

### Patch Changes

- Updated dependencies [[`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e), [`ebb8809`](https://github.com/pyreon/pyreon/commit/ebb88094f0c0808a625e1e7a5059936e919af5bc), [`546c830`](https://github.com/pyreon/pyreon/commit/546c83026f27de4d95f205b2dc6e7d026134fb17), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02), [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080)]:
  - @pyreon/core@0.61.0
  - @pyreon/reactivity@0.61.0
  - @pyreon/native-compiler@0.61.0
  - @pyreon/validation@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.60.1
  - @pyreon/reactivity@0.60.1
  - @pyreon/validation@0.60.1

## 0.60.0

### Minor Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Keep what was typed after a failed form post made without JavaScript, safely by default.

  - `@pyreon/zero`: a failed no-JS post (status 400 or above) keeps its posted text fields on the server, for that request only (files skipped, 64 KiB cap). `useSubmission(action).echo(name)` reads one of them while the page re-renders; only the values read reach the page and its hydration template. The re-rendered answer is now `Cache-Control: private, no-store` (was `no-store`).
  - `@pyreon/zero`: a password never comes back into the page. A posted value is taken out of an `<input type="password">` (or one whose `autocomplete` names a secret), whatever the field is called, and the hydration result gets a value only for a field that is on the page and takes no secret. A field whose name reads like a secret (`password`, `pin`, `token`, `apiKey`, `cardNumber`, `heslo`, …) is dropped before the page renders.
  - `@pyreon/zero`: `defineAction(handler, { secrets: ['iban'] })` and `defineAction(schema, handler, { secrets })` declare the ones nobody can guess. The server drops their values before the page renders; a name covers everything nested under it (`account` covers `account.password` and `account[password]`, `members.password` covers `members[0][password]`), and a text that cannot be a field name throws when the action is defined. An issue of any `fail()` keeps its message unless the message contains a secret or a longer part of one; then it says `Invalid value`. This is a safety net: a check must not put the typed value into its message. A declared name reads as `undefined` with `useSubmission(action).echo`. An issue is sent with its `path`, `message`, `code`, `key` and `params` only; the `path` keeps its form, a text or a list. A posted secret, declared or named like one, is also left out of `fail()` data: under any key, at any depth, in lists and class instances. A longer text that holds its whole value says `Invalid value`, and any posted text under a key that reads like a secret is left out. Declare a short secret, such as a PIN, with `secrets`, and do not return it in `fail()` data. In development, a field that is not kept because of its name, a secret in `fail()` data and a message that quotes one each log a warning.
  - `@pyreon/zero`: an action sends at most 1,000 issues, and messages of at most 2,000 characters, which is what the browser reads. A result JSON cannot hold (a BigInt, a value that contains itself) no longer breaks the body of the re-rendered page: it is reported through `onError` and the page hydrates without it.
  - `@pyreon/form`: new subpath `@pyreon/form/echo`. `formEcho(form, useSubmission(action))` returns a binder like `form.register` that names each field bound through it and puts its posted value back, and touches no other field. Bind every field with it: a checkbox, a file, a field bound with `{ type: 'password' }` and a secret get their name only. An app that does not import the subpath pays nothing for it.

  - `@pyreon/zero`: after a no-JS post, the result for hydration is written at the end of the document instead of inside `<Form>`. A page that posts through a plain `<form method="post">` and reads `useSubmission(action)` now keeps the result when it hydrates.

  Upgrade: none

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One issue shape for the whole stack: `FieldIssue` (`path`, `message`, and optional `code`, i18n `key` and primitive `params`), owned by `@pyreon/validation`. Its fields are read-only: code that wrote to an issue gets a type error (build a new one).

  From the new `@pyreon/validation/issues` subpath (outside the main entry, so an app that only uses an adapter pays nothing for it):

  - `toFieldIssues(issues)` maps Standard Schema issues your own process produced, keeping `code` / `key` / primitive `params`.
  - `fieldIssuesOf(value)` reads the issues of a CARRIER: a value implementing the global `Symbol.for('pyreon.fieldIssues')` protocol (`FIELD_ISSUES`). Nothing else counts; a plain `{ issues }` object is data. The list is checked as a whole and bounded (`MAX_FIELD_ISSUES` 1000, `MAX_ISSUE_PATH_DEPTH` 32, `MAX_ISSUE_PATH_SEGMENT` 256, `MAX_ISSUE_MESSAGE` 2000); one entry out of shape or over a bound rejects the whole list.

  - **Breaking (renames, codemod `validation-field-issue-names`):** the per-field error type `ValidationError` (from `@pyreon/validation` and `@pyreon/form`) is now `FieldError`, so `ValidationError` names only `@pyreon/validate`'s thrown class. `ValidationIssue` and its alias `SchemaIssue` (from `@pyreon/validation`, `@pyreon/store`, `@pyreon/meta`) are now `FieldIssue`. The codemod keeps a library's public API: `export type { ValidationError }` becomes `export type { FieldError as ValidationError }` (and is listed by hand, to be renamed on purpose).
  - `@pyreon/http`: new `carryFieldIssues()` (`@pyreon/http/schema`), opt-in and called once: from then on a `ClientError` for a 400 or 422 whose body is `{ issues: [...] }` is a field-issue carrier; 401 / 403 / 404 / 409, any other body and a 5xx are not. A response validated through a `@pyreon/validation` adapter (`.json(zodSchema(…))`) now names the failing field in its error; it used to fail inside the formatter with `issue.path.map is not a function`.
  - `@pyreon/validate`: a thrown `ValidationError` is not a carrier (a `parseOrThrow` that failed on response data must not land on a form's fields; convert with `toFieldIssues(err.issues)`). `.refine()` / `.serverCheck()` take `publicParams: true`, which lets a server action send that issue's `params` to the client.

  Upgrade: codemod validation-field-issue-names

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The form consumes the shared `FieldIssue` shape and owns its field errors.

  - `@pyreon/form/issues` (new subpath, outside the main entry so a form that does not use it pays nothing): `setIssues(form, issues)` routes `FieldIssue`s by path (leaf, then ancestor field; the first issue per path wins), shows an issue matching no field through `formMessage(form, failed)`, and focuses the first errored field; `formatIssue` maps an issue to its displayed text (for example through i18n by `key`). `useForm({ issues: fieldIssues() })` routes what `onSubmit` throws or returns when it is a field-issue carrier (an `@pyreon/http` `ClientError` for a 400 / 422 `{ issues }` body once the app called `carryFieldIssues()` from `@pyreon/http/schema`, a zero `fail(422, { issues })`); the submit then fails without an `error()`. `formMessage(form, 'Could not save. Please try again.')` is the one call for the whole form: the message about the input as a whole, from the server or from a rule of your own schema without a path ("Passwords must match"), else your text when the submit itself broke; `failed` may be a function of the error, and the raw error is never shown on its own. A returned failure whose issues cannot be read (`fail(409, { error })`) fails the submit like a thrown one. A plain `{ issues }` object and a thrown `@pyreon/validate` `ValidationError` do not count.
  - Fixed: an error set with `setFieldError`, `setErrors`, `setIssues` or by `bindFileField` disappeared when the user left the field, because blur validation cleared it. It stays now until the field's value changes, the next submit (or `validate()` / `trigger()`), or a reset.
  - Fixed: a submit that was still running when the form was reset wrote its error onto the new form, and the next submit was joined to it instead of being sent. `reset()` now ends it for the form, also while a schema is still checking; a late failure is logged in development, and a late success does not mark a newer submit as successful.
  - **Breaking (codemod `form-field-error-writes`):** `FieldState.error` and `useField(...).error` are read-only accessors (`ReadonlySignal<FieldError>`): call them to read. `.set` is gone; write errors through `form.setFieldError` / `form.setErrors` / `setIssues(form, …)`. `.peek()` and `.subscribe()` are gone too (by hand: `untrack(() => field.error())`, and an `effect`).
  - Fixed: a field's error, and the `checked`, `disabled`, `readOnly` and `aria-*` bindings of `register()`, stopped updating after the first component that read them unmounted (a dialog closed and opened again). They belong to no component now, and are plain accessors: call them to read.
  - `resetScope('user')` also clears a form that stays on the page (in a shell outside `<UserScope>`): what was typed, its errors, what `reset(values)` loaded and the rows of a `useFieldArray` go, a submit still running shows nothing in it, and the form is back at its `initialValues` (an accessor is asked again; a field it names no longer is blank). zero's `<Form>` loses what was typed too, and calls no `onSuccess` for a submission the sign-out overtook. An edit form of `@pyreon/feature` refuses to submit until it is built again: it does not hold the record any more.
  - Fixed: a file input bound with `register(name, { type: 'file' })` went on showing and posting the chosen file after `reset()` or `setFieldValue(name, null)`. It is emptied with its field; a list the app still holds stays whole.
  - Fixed: leaving an input whose field was removed with `unregisterField` was an unhandled rejection.
  - Fixed: zero's `<Form>` threw after a successful submit when a control in it was called `reset`.
  - Fixed: after a failed post without JavaScript and a corrected one, zero's `<Form>` showed the first, rejected values again.
  - Fixed: `reset()` during a validation left `isValidating` on, and `<Submit>` disabled, until the old validator answered.
  - `<Form of={form}>` renders `method="post"`, and every input below it that spreads `register()` gets its `name`, so a submit before hydration posts the fields under their form keys. In any other form `register()` sets no `name`: write it yourself, in a form with `method="post"`. **Breaking (codemod `form-register-name-last`):** the bag now has a `name`, so write your own AFTER the spread (`<input {...form.register('email')} name="email" />`); one before it is overwritten, and TypeScript reports it (TS2783). The codemod moves it, and lists for you what it cannot follow (a form that comes from a prop or an import, another spread between the two, `register()` spread into an object). A wrapper component that types `name` as a string gets a type error for the bag: accept an accessor, or write `name` after the spread.
  - `@pyreon/lint` (`pyreon/no-id-with-register-spread`) and the MCP `validate` detector (`register-spread-with-id`) also report a `name` before a `register()` spread.
  - `@pyreon/core`: `name` on `<input>`, `<textarea>` and `<select>` accepts an accessor, like `id`, `value` and `disabled`.
  - **Breaking (codemod `form-field-error-writes`):** `@pyreon/upload`'s `bindFileField(uploader, form, name, options?)` takes the form and the field name and writes the error through `form.setFieldError`.
  - **Breaking (by hand):** `@pyreon/zero`'s `ActionInputError` drops `fields`; read the issues from `issues`. An `ActionFailure` (from `fail()` or a failed client call) carries its `data.issues` through the field-issue protocol, so a form routes a returned or thrown failure directly.
  - Fixed: an `onSubmit` that rejects without a reason (`Promise.reject()`) left the error of the form empty (`submitError()`, now `error()`); it holds an `Error` now.
  - `useField('email')` (from context, without a type argument) type-checks when its `register()` props are spread onto an input, textarea or select; `value()` stays `unknown`. The same holds for `useFormContext().register('email')`. In development, typing into a text-like `register()` binding whose field held a boolean, a `Date` or an array warns and names the right binding, unless a wrapper converts the value itself; where the field's type is known it stays a type error.

  Upgrade: manual — `error.peek()` becomes `untrack(() => field.error())`; zero action failures: read `result.data.issues` instead of `result.data.fields`; form and upload writes migrate with codemod form-field-error-writes, and a `name` before a `register()` spread with codemod form-register-name-last

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept: `pending()` and `error()` on everything that loads or submits

  What is on its way has `pending()`, and what went wrong is in `error()`, which is `undefined` when nothing did:

  - form: `isSubmitting` is `pending`, `submitError` is `error` (`errors` is still the map of the fields).
  - feature: the record that edit mode loads is `form.record.pending()` and `form.record.error()` (they were `isLoading` and `loadError`). `form.record.data()` is new: the record as the server sent it.
  - `useFetch`: `isPending` is `pending`. `createResource`: `loading` is `pending`. Both give an `Error` for a rejection without a reason.
  - router and i18n: `loading` and `isLoading` are `pending`. i18n has a new `error()`: why a namespace that the current locale shows could not be loaded. A loader that throws at once is a failed load like one that rejects: `loadNamespace` rejects and `pending()` ends.
  - query: `error()` of `useQuery`, `useInfiniteQuery`, `useMutation` and `useSSE` is `undefined`, not `null`, when nothing failed, and so are `data()` of `useSSE` before the first message and `error` of the query states in Atlas. `result()` is still TanStack's own object, with `null`.
  - upload: `isUploading` is `pending`; the `busy` prop of the drop zone is `pending`; `error()` of a file is `undefined` instead of `null` when there is none.
  - auth: `Auth` and `useOidc()` have `pending()`, and their `error()` is `undefined` instead of `null`.
  - `useAuth`, `useGeolocation`, `usePayments`, `usePush`, `useWebSocket`, `useBackgroundTasks`, `useCrashReporter` and `useMap` return accessors like every other hook: `auth.user` is `auth.user()`, so a destructured value stays live. `error()` of the first five is `undefined` instead of `null` when nothing failed.
  - On iOS and Android an absent `error()` in a template or in `String(...)` reads `undefined`, as on the web.

  `pyreon upgrade` makes these edits with the codemod `one-name-per-concept`. It finds the names by their type, changes only what the types prove, and lists the rest with file and line: a comparison with `null` that such an `error()` can reach through a variable or a function is on that list. `pyreon upgrade` stops without a change when a `@pyreon/*` import cannot be found, so install the project first. It also stops when the codemod fails, and names the `package.json` files of a workspace that it does not raise. If you raised the versions by hand before the codemod ran, it changes nothing for those packages and says how to go back one step: https://pyreon.dev/docs/upgrading-to-v1#the-versions-are-raised-already

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept: a type has one name and one package

  `ThemeMode` and `ChartThemeMode` are `ColorMode`, `ThemeModeInput` is `ColorModeInput` (both from `@pyreon/core`). `SignalLike` is `Signal`, `ValueOrSignal` is `MaybeAccessor`, and `ReactiveSource`, `ReadableSignal` and form's `Accessor` are `ReadonlySignal` (all from `@pyreon/reactivity`). `TableColumn` of `@pyreon/document` is `DocTableColumn`.

  The `signal` option of the code and rich text editors still accepts an object with only `()` and `set`.

  The codemod `one-name-per-concept` moves the imports.

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A function next to every provider component

  `provideForm`, `provideI18n`, `providePermissions`, `provideQueryClient`, `provideRouter`, `provideHead` and `provideChartTheme` do what the provider component does, from the setup of your own component:

  ```tsx
  function App(props: { children?: VNodeChild }) {
    provideQueryClient(client)
    provideI18n(i18n)

    return <>{props.children}</>
  }
  ```

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Children of a provider switch. In `<QueryClientProvider client={client}>{user() ? <App /> : <Login />}</QueryClientProvider>` the page stayed at the first answer for ever, also after signing in or out. The same was true below `<FormProvider>`, `<I18nProvider>`, `<HeadProvider>`, `<HydrationBoundary>`, `<IsRestoringProvider>`, `<PersistQueryClientProvider>` and `<QueryErrorResetBoundary>`.

  `<HydrationBoundary>` also takes a new `state`: when a loader ran again, its data goes into the client, and data the page has fetched since stays when it is newer. Paused mutations go in once, with the first `state` that is not empty. After `resetScope('user')`, a `state` object that was in a client before is left out.

  **Breaking:** a function child of these providers is followed like every other function child, so it runs again and has no mount and no unmount. Hooks that were called straight in it belong in a component; development warns where they are not.

  ```tsx
  // before
  ;<QueryClientProvider client={client}>
    {() => {
      const user = useQuery(options)
      return <p>{user.data()}</p>
    }}
  </QueryClientProvider>
  // after
  const User = () => {
    const user = useQuery(options)
    return <p>{user.data()}</p>
  }
  ;<QueryClientProvider client={client}>
    <User />
  </QueryClientProvider>
  ```

### Patch Changes

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README starts with a complete form: labels, error messages, a failed request and the sending state.

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An early `return` in a callback ends that callback and nothing else on iOS and Android, as it does on web. A value it returns (`if (!ok) return error.set('…')`) is allowed when nobody reads it, and kept when somebody does: a component gets the result of its own callback prop unless the prop's type says `void`. This holds for press handlers, `onMount`, `effect`, `forEach`, `setTimeout`, `setInterval`, `useInterval`, `useTimeout`, `useDebouncedCallback`, `useThrottledCallback`, `useHotkey`, `useKeyboard`, `onSubmit`, `onReorder`, the callbacks of `useDroppable`, `onEvent` of a stream and the callbacks of a mutation. A `useUpdateEffect` callback may leave with a bare `return`.

  A cleanup that `onMount` or `effect` returns works however it is written: a closure, a function by its name, a prop (`props.stop!`), an element of a list, one of two values, a value behind a condition (`ready() && stop`), the call of a function that gives one (`onMount(() => subscribe(…))`), an action of a store or a model, a computed, a call inside `untrack`, a subscription (`flow.onConnect(…)`). It runs only when the callback returned it. When the compiler cannot see whether a returned call gives a cleanup, it says so.

  A parameter that is changed (`x = x + 1`) is named: a native parameter is a constant, so the build failed without a word from the compiler.

  An interval on iOS goes on with its next tick after an early `return`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In a React or Preact compat app, a provider of Pyreon (`RouterProvider`, `PyreonUI`, `QueryClientProvider`, `HeadProvider` and the others) is set up once and stays when its parent renders again. Its children change in place, whatever they are: an element, a text or nothing. So a router no longer ends when `{user ? <App /> : null}` changes below it.

  A component you mark with `nativeCompat()` that reads `props.children` once, while it sets up, is mounted again when they change from or to a text, a number or nothing. To keep its state, read them in a function: `{() => props.children}`. One case is not followed: a component that reads them in an effect or a `computed()`, and shows what it read once inside an element of its own.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A validator that calls `unregisterField` for its own field no longer makes the form skip the next field. Before, that field was not validated and the form could submit with an invalid value. `clearErrors()` had the same gap. `trigger()` does not count a field that its validator removed as invalid.

  A listener of `subscribe`, `onAction`, `onStoreChange` or `onFormChange` can unsubscribe and subscribe again while it runs: it is called once for each change. A listener that is added while others run starts with the next change. A store plugin that removes itself while it runs does not make the next one be skipped; one that a plugin installs runs for the current store too. A plugin that installs itself again runs once for each store.

  The events of a store `patch(fn)` are only its own changes, also when a subscriber patches again or throws.

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/core@0.60.0
  - @pyreon/reactivity@0.60.0
  - @pyreon/native-compiler@0.60.0
  - @pyreon/validation@0.60.0

## 0.59.1

### Patch Changes

- Updated dependencies [[`e31cbeb`](https://github.com/pyreon/pyreon/commit/e31cbebab3122f1a2458f9db6baa7842448f996d)]:
  - @pyreon/validation@0.59.1

## 0.59.0

### Patch Changes

- Updated dependencies [[`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8), [`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb), [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d), [`664d884`](https://github.com/pyreon/pyreon/commit/664d8848fd716f1f544df4fffe9de4e2a64e03be), [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/core@0.59.0
  - @pyreon/native-compiler@0.59.0
  - @pyreon/validation@0.59.0
  - @pyreon/reactivity@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`4292712`](https://github.com/pyreon/pyreon/commit/42927127fe10845741932718d2985ba11ad267bf), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`4198104`](https://github.com/pyreon/pyreon/commit/4198104d9c4bed93c03394441c6cfde0a5da2d90), [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f)]:
  - @pyreon/native-compiler@0.58.0
  - @pyreon/core@0.58.0
  - @pyreon/reactivity@0.58.0
  - @pyreon/validation@0.58.0

## 0.57.0

### Patch Changes

- [#5036](https://github.com/pyreon/pyreon/pull/5036) [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The generated Swift reserved-name list (`src/swift-reserved-names.ts`) now includes the runtime's new types, so a user type with one of these names is renamed in the emitted Swift instead of shadowing the runtime's: `PyreonHttpTimeoutError`, `PyreonTypedNil`, `PyreonUndefined`, `PyreonSchemaNils`, and the schema encoder's `PyreonSchemaArray`, `PyreonSchemaEncoder`, `PyreonSchemaIndexKey`, `PyreonSchemaKeyed`, `PyreonSchemaObject`, `PyreonSchemaSingle`, `PyreonSchemaSlot`, `PyreonSchemaUnkeyed`. The compiler's Swift and Kotlin runtime stubs mirror the schema runtime's new read helpers (`PyreonTypedNil`, `PyreonUndefined`, `PyreonSchemaNils`, `pyreonSchemaPresent` / `pyreonSchemaHasValue`, `pyreonSchemaAbsent`, `pyreonSchemaIsNull`, `pyreonSchemaNilValue`, `pyreonSchemaWithUndefined`, `pyreonSchemaSpread`) and its `missing` / `wrongType` errors.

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

  An object spread lowered as a copy of its source (`const o = { ...q, tag: undefined }`, natively `q` with `tag` set to nil) now warns by name when an override writes a nil the source's declared type does not hold (`undefined` into a `tag: T | null`, `null` into a `tag?: T`): the copy is a struct, whose property's nil is read as its declared type says (a schema parse of it, its JSON), where the web value holds the written nil. It was silent. The same check now covers EVERY object literal constructed as a DECLARED struct (one funnel per emitter, the new `nil-kind.ts`): a literal matched to a struct by its field names (stored, returned from an un-annotated helper, or in an expression a schema parse does not lower) that writes a nil the struct's property does not declare, or a nil into a property with none, is warned by name, with the literal's `line:col` and the function it is in. A literal whose nils are the declared ones is unchanged and silent.

  **Public API (why minor):** `@pyreon/native-compiler/plugin-api` exports `nilKind`, `writtenNil` and `NilKind` (what a nil is on the web, read from a TypeScript type or a written value), and `nilWarningTag` / `NilWarningCode`: every warning about a nil the native lowering cannot settle ends with a stable `[<code>: <subject>]` (`nil-struct`, `nil-either`, `nil-unknown`, `nil-spread-order`, `nil-condition`; the subject is the value it is about, as written), which tests and tools match instead of the prose. `EmitContext` gains `localLiteral(name)` (the object literal a body-local was initialized with and never changed from), `localShadowed(name)` (whether a body-local is declared more than once in the function, so its inferred type is not proof of what a read holds) and `helperLiteral(name)`, which returns a `HelperLiteral` (also exported): the literal a file-scope helper's whole body returns, its parameters, its return type, and `inferType(e)`, which types an expression in the helper's scope. A plugin reads what such a value holds from what its literal wrote.

  A literal that omits a property is matched to a declared struct by subset only where TypeScript lets it omit that property: `f?: T` or `f: T | undefined`, no longer `f: T | null` (`typeAdmitsAbsent`, for the subset and the expected-type rungs on both targets). `const o = { id: 'i' }` beside `interface Q { id: string; tag: string | null }` was constructed as `Q(id: "i")`, inventing a `null` the source never wrote (a schema parse of it then saw `tag: null`); it is now a synthesized struct with only `id`. Nothing else in the compiler's suite or the golden fixtures depended on the old rung.

  An empty `{}` that is a spread's operand (`{ ...(c ? { tag: null } : {}) }`) is part of the enclosing literal and contributes nothing; it is no longer warned as an "EMPTY object literal" that emits `()`.

- Updated dependencies [[`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca)]:
  - @pyreon/core@0.57.0
  - @pyreon/reactivity@0.57.0
  - @pyreon/native-compiler@0.57.0
  - @pyreon/validation@0.57.0

## 0.56.0

### Patch Changes

- Updated dependencies [[`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449), [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27), [`f8f51f1`](https://github.com/pyreon/pyreon/commit/f8f51f1669bba39bc03d9c25805693e12cfa3a96), [`8825253`](https://github.com/pyreon/pyreon/commit/88252536024077e7395434100320b85a711f1d9a), [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d), [`58f6e62`](https://github.com/pyreon/pyreon/commit/58f6e62c86b05b1723e358347855ef4d12c0343c), [`49e84f9`](https://github.com/pyreon/pyreon/commit/49e84f98ccb6e91e1fb2b876b5ea137370b42b1e), [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`4904017`](https://github.com/pyreon/pyreon/commit/4904017c99da3d2fc3eabbf4c2f7de40a8820b9d), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/native-compiler@0.56.0
  - @pyreon/validation@0.56.0
  - @pyreon/reactivity@0.56.0
  - @pyreon/core@0.56.0

## 0.55.0

### Minor Changes

- [#4801](https://github.com/pyreon/pyreon/pull/4801) [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404) Thanks [@vitbokisch](https://github.com/vitbokisch)! - BREAKING: `useForm` has one option shape, `useForm({ initialValues, validators, onSubmit, … })`. The second shape, `useForm({ fields: [field('email', '', validate), …] })`, was a translation to the first and is removed, together with `field()` and the `FieldDefinition`, `InferFieldValues` and `UseFormFieldsOptions` types. `useField`, `<Form>`, `<FormProvider>` and context-based reads are unchanged.

  Also BREAKING: `_resetDevtools` moved from `@pyreon/form/devtools` to the new `@pyreon/form/internal` subpath (no semver promise).

  Upgrade: codemod form-use-form-fields (rewrites `fields: [email, password]` to `initialValues: { … }, validators: { … }` when the definitions are inline or declared in the same file) and codemod internal-exports-subpath (the `_resetDevtools` import).

### Patch Changes

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `useFieldArray` row can be edited from its own row on iOS and Android: `item.value.set(text)` from a `<Field>` in the row, and `item.value.update(fn)`. The native row is a value type, so the generic signal write (`item.value = text`) compiled on neither target, and the compiler gave no warning. The form plugin now routes the write through the array by the row's key (`PyreonFieldArray.setValue(key:)`). Edits therefore keep landing in the right row after an earlier row is removed.

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useWatch(form, 'field')`, `useFormState(form, (s) => …)` and `form.resetField(name, { keepError, keepTouched })` now lower to iOS and Android.

  - `useWatch` and `useFormState` used to be reproduced verbatim, with a warning, and did not compile. They are now computeds over the native form: the selector's `s.isValid`, `s.isSubmitting` and `s.isDirty` read the form's own flags.
  - `resetField` reached a runtime that had no such method, and the compiler gave no warning. Both runtimes now have `resetField` and `isDirty`.
  - The overloads with no native shape are refused by name: multi-field and whole-form `useWatch`, `useFormState` without a selector, and a selector that reads another summary field.

  Also fixed: on Android, `form.isSubmitting()` lowered to the `MutableState` itself, not its value. In text, `{form.isSubmitting()}` printed the state object's `toString` (`MutableState(value=false)@…`) where the web prints `false`. It now reads `.value`.

- [#4843](https://github.com/pyreon/pyreon/pull/4843) [`bdd5321`](https://github.com/pyreon/pyreon/commit/bdd5321063c57638b76f3dbd9388ab08efdb049e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every read accessor now tracks ([#4824](https://github.com/pyreon/pyreon/issues/4824)). `useFieldArray().values()` read `items.peek()` and each `item.value.peek()`, so a `computed` / effect / JSX accessor built on it was evaluated once and never again — after `append`, `remove`, `update` or an item's `value.set`. The same mistake was in `useForm`'s `values()`, `getValues()`, `getValues(name)` and `errors()`, and `dirtyFields()` / `touchedFields()` did not see a field added by `registerField()`. All of them now read through the tracking call (and the registered field set), so a derived "is this list dirty?" computed updates. `values()` still returns a cached object that keeps its reference until a value changes, and it no longer returns a stale snapshot after a direct `form.fields.x.value.set(...)`. Inside an effect that also writes the array, read it with `untrack(() => arr.values())`.

  `values()` / `getValues()` are one memoised computed: a clean read is a cached return, and it re-derives once per change. `useFormState()`'s `touchedFields` / `dirtyFields` / `errors` now read through the same accessors, so they see a field added by `registerField()` and drop an empty-string error like `form.errors()` does. `unregisterField()` notifies a `values()` consumer once, and `reset({ keepDirty, keepTouched })` no longer subscribes the calling effect. Measured (bun, paired, machine under load): the `read-all-values` bench moved from 6.9 to 8.9 ns (TanStack form-core 8.2 ns), the cost of `values()` becoming reactive; the keystroke path is unchanged (38.3 vs 38.6 ns).

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- Updated dependencies [[`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`5d7fb3e`](https://github.com/pyreon/pyreon/commit/5d7fb3ed60542ac35d7eb0d7ecb5a8686cf7adc3), [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`bdd5321`](https://github.com/pyreon/pyreon/commit/bdd5321063c57638b76f3dbd9388ab08efdb049e), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39)]:
  - @pyreon/core@0.55.0
  - @pyreon/reactivity@0.55.0
  - @pyreon/native-compiler@0.55.0
  - @pyreon/validation@0.55.0

## 0.54.0

### Minor Changes

- [#3938](https://github.com/pyreon/pyreon/pull/3938) [`5c79c52`](https://github.com/pyreon/pyreon/commit/5c79c5210ae54607248f850d5441d1699596a747) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useForm` sets up forms much faster: about 3.3× on Node and 28% on Bun for a 12-field form. Each field is now a class instance instead of an object literal with four getters. Creating that object literal was the main per-field setup cost (about 387 ns per field on V8). Field updates and `reset` are unchanged or slightly faster.

  Behavior note: `error`, `touched`, `disabled` and `readOnly` are now prototype getters rather than own properties. Reading them, destructuring them (`const { error } = field`), and destructuring `setValue` / `setTouched` / `reset` all work as before. A `{ ...field }` spread no longer copies those four signals, and `Object.keys(field)` lists only `value`, `dirty`, `setValue`, `setTouched` and `reset`. Read the lazy signals off the field directly.

- [#4572](https://github.com/pyreon/pyreon/pull/4572) [`39242af`](https://github.com/pyreon/pyreon/commit/39242af07e2a192db33a5a1e92f4c89b08f88a6c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Standard Schema type is now defined once: `StandardSchemaV1` from the official, types-only `@standard-schema/spec` package (zero runtime code), which `@pyreon/validation` and `@pyreon/http` now depend on. `@pyreon/validation` and `@pyreon/validate` re-export it; the issue and result shapes are its namespace members, `StandardSchemaV1.Issue` and `StandardSchemaV1.Result<T>`.

  Removed: `StandardSchemaShape`, `StandardSchemaLike`, `StandardSchemaIssue` and `StandardSchemaResult` from `@pyreon/validation`; `StandardSchemaIssue` and `StandardSchemaResult` from `@pyreon/validate` (including its `/mini` and `/v1` entries); `StandardSchemaShape` from `@pyreon/http`. `isStandardSchema` now narrows to `StandardSchemaV1`, and `standardSchemaToValidator` / `wrapStandardSchema` take it. `useForm({ schema })` and `@pyreon/http`'s `Validator<T>` accept `StandardSchemaV1<unknown, T>`, so a hand-written schema object must declare `version: 1` and `vendor` (zod, valibot, arktype and `@pyreon/validate`'s `s` already do). `ParseResult<T>` from `@pyreon/validate` is built from the spec result types and still reads `result.value` as `T | undefined` without narrowing.

  Migration: import `StandardSchemaV1` (from `@pyreon/validation`, `@pyreon/validate` or `@standard-schema/spec`) instead of `StandardSchemaShape` / `StandardSchemaLike`, and write `StandardSchemaV1.Issue` / `StandardSchemaV1.Result<T>` instead of `StandardSchemaIssue` / `StandardSchemaResult`.

### Patch Changes

- [#4312](https://github.com/pyreon/pyreon/pull/4312) [`4f7e8b6`](https://github.com/pyreon/pyreon/commit/4f7e8b625ea1f607bc6ac28b988034aa6a6b4451) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Form of={form}>` now accepts a typed form under `strict`. `Form` was typed as `ComponentFn<FormProps<Record<string, unknown>>>`, and because `FieldState<T>.setValue` is contravariant in `T`, every typed form (`FormState<{ email: string }>`) was rejected in JSX. `Form` is now generic over `TValues`, like `FormProvider`, matching its documented signature.

- [#3910](https://github.com/pyreon/pyreon/pull/3910) [`d599011`](https://github.com/pyreon/pyreon/commit/d5990110031efd80229ffa6fdfbe290a5cb27db2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useForm` creates its `AbortController` the first time a field validator runs, and its debounce timer set the first time a validation is debounced, instead of at setup. A form that never validates allocates neither. Setup of a 12-field form measured about 3% faster.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native configuration that cannot lower is now named instead of silently dropped, and two shapes now lower. `useQuery` options other than `queryKey` / `queryFn` / `staleTime` (`enabled: false` still fetched; `refetchInterval` never polled), `useForm`'s function-reference `onSubmit` (`handleSubmit()` submitted nothing), non-string initial values and unknown options, `createMachine`'s `always` / `entry` / guarded transitions, `createI18n`'s `loader` / `onMissingKey`, and module-scope statements (`count.set(5)` after `signal(0)` — native rendered the seed) all warn by name on both targets. `createMachine` object-form transitions `{ target: 'open' }` and `createI18n` nested message groups (`t('nav.home')`) now lower.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- Updated dependencies [[`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13), [`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09), [`52aa984`](https://github.com/pyreon/pyreon/commit/52aa984f840f760ea305457bed722fb3d2d3b01a), [`98eec21`](https://github.com/pyreon/pyreon/commit/98eec21e9dc2403f0f1ad186dab192c05fe84f10), [`5990b5b`](https://github.com/pyreon/pyreon/commit/5990b5b6742d467dcb28bc94bf2bc3fcea4ce6c3), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`282ed1a`](https://github.com/pyreon/pyreon/commit/282ed1ae49ab3f6be24cdcc290de97654ab42c2b), [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8f9db1f`](https://github.com/pyreon/pyreon/commit/8f9db1f0a5e74a37406457f5ddfb43d4acf0287e), [`7e39941`](https://github.com/pyreon/pyreon/commit/7e39941a6fe07657c5fc010ee4d0985dc26675d9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0ab9cf`](https://github.com/pyreon/pyreon/commit/a0ab9cf627a21fc83c746e0aaf1312aabe6cf0b1), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e), [`73e221c`](https://github.com/pyreon/pyreon/commit/73e221c33787842941a4e49f961aff24566ab88c), [`ad2a8de`](https://github.com/pyreon/pyreon/commit/ad2a8de7bfde34680e3f33e2b203ac62b2b04b88), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`a503e83`](https://github.com/pyreon/pyreon/commit/a503e837a25e93b61e3f2b9e1b55144c06157e22), [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0), [`8661303`](https://github.com/pyreon/pyreon/commit/8661303933f408f08229cb69232f4ae87de5200c), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7740e2f`](https://github.com/pyreon/pyreon/commit/7740e2fe6bd8b35d142075d5ebe1b8b236ae525c), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606), [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`6906adf`](https://github.com/pyreon/pyreon/commit/6906adf78bbac38802fdbd1829efcdc24ed25448), [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c), [`08bcee8`](https://github.com/pyreon/pyreon/commit/08bcee866ba0fbd0fbf876a1ecdf8e709a1244f3), [`b4d22e1`](https://github.com/pyreon/pyreon/commit/b4d22e1bf55775947b35e76b8f42a561a11483fd), [`6aef1c9`](https://github.com/pyreon/pyreon/commit/6aef1c91c0b8d30530cf36adaaf5ef7116ea9ad0), [`3524576`](https://github.com/pyreon/pyreon/commit/3524576b802b5365c1d1b58d02a225949d012309), [`a41c7f0`](https://github.com/pyreon/pyreon/commit/a41c7f08f9a950a4d2bbff0206e10491386d3d2a), [`310bf91`](https://github.com/pyreon/pyreon/commit/310bf91f6673d747a77e1996647673fce725d0db), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`817d232`](https://github.com/pyreon/pyreon/commit/817d23245ea8b00b1680a8d1fc6933d919cd0a0c), [`f4e5d4a`](https://github.com/pyreon/pyreon/commit/f4e5d4af5af609bbd98e6356a3491b9386109d59), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea), [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee), [`f31f903`](https://github.com/pyreon/pyreon/commit/f31f903baa6b09cbe66afa07a48202b7fcfe6c92), [`6eff04e`](https://github.com/pyreon/pyreon/commit/6eff04ee8bd5b35b2f981a6fa006dc00a15300f9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`1f751e7`](https://github.com/pyreon/pyreon/commit/1f751e77167667c463904f2cc4e12a7061743ed4), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`50fa51d`](https://github.com/pyreon/pyreon/commit/50fa51d062bd1bc260a72536ed1f49e585f78dfe), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656), [`8b3214b`](https://github.com/pyreon/pyreon/commit/8b3214bb6d8392493939513870b9ff7b52ecf8b5), [`db8c255`](https://github.com/pyreon/pyreon/commit/db8c255cea867d0bd092ab377629a47c5cdaaefe), [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f), [`22ca310`](https://github.com/pyreon/pyreon/commit/22ca310101833666295f7d941509b4c7467f89d0), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d73d237`](https://github.com/pyreon/pyreon/commit/d73d2370bc1ef349722eec6cdd73db686e733547), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15), [`d55ecbb`](https://github.com/pyreon/pyreon/commit/d55ecbb061f0599836fc4385b5d694854e47a935), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`760cbef`](https://github.com/pyreon/pyreon/commit/760cbefcbbd7378413f1020a1b33740c60b0ec5e), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`e883da2`](https://github.com/pyreon/pyreon/commit/e883da2c5a4e37e2c886b2399c28ae31e27c5d61), [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe), [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f), [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5), [`764069d`](https://github.com/pyreon/pyreon/commit/764069d69b1e75603d5123199ea845c5c48a51f0), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66), [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194), [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14), [`eab5598`](https://github.com/pyreon/pyreon/commit/eab5598203c2973217cf815a47c7a27567e268fa), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`f8601a1`](https://github.com/pyreon/pyreon/commit/f8601a1910062b979ad49cfc2204cd3bfc11b011), [`6ea59b1`](https://github.com/pyreon/pyreon/commit/6ea59b115639d71b3645b267c9572185a9d52a63), [`24bbbfd`](https://github.com/pyreon/pyreon/commit/24bbbfded6d857f8c638da7d059c6eadf13bb977), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984), [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2), [`9bdd9e4`](https://github.com/pyreon/pyreon/commit/9bdd9e4fcc36a841cf57e0e907a925fd402013c7), [`abc4561`](https://github.com/pyreon/pyreon/commit/abc45618892cbbcf375bc856656699f7d3515af6), [`d5bc305`](https://github.com/pyreon/pyreon/commit/d5bc3050a472edddae91df05c2b6b19c06efeff4), [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`b441a1d`](https://github.com/pyreon/pyreon/commit/b441a1d2ba7013a6690cfce4dbbd5015c247f60c), [`d670dae`](https://github.com/pyreon/pyreon/commit/d670daed2965e1bc95b6ab50a4ed3873d96af70d), [`5d3e94b`](https://github.com/pyreon/pyreon/commit/5d3e94b2c733696fef6ac0498a8b0a810901016d), [`bd75ce2`](https://github.com/pyreon/pyreon/commit/bd75ce2c2c44c44759197de1fccdc78f013c3bce), [`38ab691`](https://github.com/pyreon/pyreon/commit/38ab691ed91a14391fbe0138327d1748c246c170), [`71fe560`](https://github.com/pyreon/pyreon/commit/71fe5608b1d95b7df6f550281a278290e33a0f90), [`15434f5`](https://github.com/pyreon/pyreon/commit/15434f55159337beada1cb7526aa956abcbd2de9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`39242af`](https://github.com/pyreon/pyreon/commit/39242af07e2a192db33a5a1e92f4c89b08f88a6c), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`6c04b2a`](https://github.com/pyreon/pyreon/commit/6c04b2a86fd20c1837c134a40cc7fc82c5975582), [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d), [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`10adf79`](https://github.com/pyreon/pyreon/commit/10adf79a515a7852d357099e22ff75b6d9ba8cc8), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574)]:
  - @pyreon/native-compiler@0.54.0
  - @pyreon/core@0.54.0
  - @pyreon/reactivity@0.54.0
  - @pyreon/validation@0.54.0

## 0.53.0

### Minor Changes

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move form and field-array native lowering into the form package's discoverable plugin. Add generic field, iteration, callback-scope and validator hooks while preserving generated Swift/Kotlin output. Direct compiler consumers must install the form plugin explicitly.

### Patch Changes

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Complete package-owned native compilation with optional plugins for reactivity, attrs, styler, rocketstyle and kinetic-presets. Factory recognition and native rewrites live in their owning packages; generic state, JSX, theme and style operations remain shared compiler services. The CLI discovers each package independently, and the multiplatform contract gate requires a published plugin for every package that advertises native lowering.

  Programmatic native compilation must load the owning package plugins. Style factory definitions now use generic module items instead of the former styledComponents, rocketstyleComponents and attrsComponents parse-result arrays. Reactivity aliases bind to core state operations, while the kinetic factory consumes the preset package's own imported vocabulary. Mark native compiler peers optional in a11y and sync so web consumers do not install compiler tooling.

  Upgrade: update the compiler and package plugins together to the next minor release. Plugin descriptors must pin `apiVersion: 2`; API 1 (including old plugins importing the legacy runtime version constant) is rejected before compilation. Migrate style definition arrays to generic module items. The workspace fixed release group advances every optional compiler peer to the same minor.

  Discover installed runtime and peer plugin dependencies without traversing dependency development tools. Plain Mode imports activate the reactivity owner before generated signal/computed imports are compiled.

- Updated dependencies [[`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`87879d0`](https://github.com/pyreon/pyreon/commit/87879d0a04b5e221482693596cff0f7352c1e3ed), [`4b207a7`](https://github.com/pyreon/pyreon/commit/4b207a7c56938fc326b79dae1d381b7af53c8681), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`792e27e`](https://github.com/pyreon/pyreon/commit/792e27ef09c9b3dcc88c85a7ab6d969f60388848), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`6df4450`](https://github.com/pyreon/pyreon/commit/6df4450bb57c834997796f8f37c59bae3e743d74), [`9fed8dc`](https://github.com/pyreon/pyreon/commit/9fed8dc5982d850bf09a0d0afa95b6d0fc7e8bae), [`1ce711d`](https://github.com/pyreon/pyreon/commit/1ce711d63e715110f614fcc423530eb13ceee43a), [`f7b64d9`](https://github.com/pyreon/pyreon/commit/f7b64d9164eb34d202e3d84b0c729a8d6918a359), [`3ec86b7`](https://github.com/pyreon/pyreon/commit/3ec86b7d4fce4c2c2c19ae233e5387d112b97a9a), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`a110468`](https://github.com/pyreon/pyreon/commit/a1104680b3cf44b9d062ee4906b76a3ff09b2634), [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`cf21221`](https://github.com/pyreon/pyreon/commit/cf21221e4249823a8fd04be8601168817045f6eb), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`ed1e29d`](https://github.com/pyreon/pyreon/commit/ed1e29d20c98d7c6ae2c062c10aa73174afa35c3), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`2edea31`](https://github.com/pyreon/pyreon/commit/2edea31efd113364eebbd8fcc3150d730acd44a0), [`9b84418`](https://github.com/pyreon/pyreon/commit/9b844189403ed062150edff9999d2cae7838f430), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`4843a55`](https://github.com/pyreon/pyreon/commit/4843a55073c4a743522a98f86e5c35223f13c9a4), [`3de1c68`](https://github.com/pyreon/pyreon/commit/3de1c68b460f1f83deb9988192dfa4000ffb25b0), [`ace7751`](https://github.com/pyreon/pyreon/commit/ace7751243383689888779369e45420f62960e25)]:
  - @pyreon/native-compiler@0.53.0
  - @pyreon/core@0.53.0
  - @pyreon/reactivity@0.53.0
  - @pyreon/validation@0.53.0

## 0.52.0

### Minor Changes

- [#3642](https://github.com/pyreon/pyreon/pull/3642) [`0667b0b`](https://github.com/pyreon/pyreon/commit/0667b0bdad937bd79a8a7d3fef3a2b11d7a3f7ff) Thanks [@vitbokisch](https://github.com/vitbokisch)! - @pyreon/form hardening:

  - **Behaviour change:** `handleSubmit` no longer re-throws an error thrown by `onSubmit`. The error is recorded in `submitError` and the returned promise resolves, so `<Form>` / `<form onSubmit={form.handleSubmit}>` no longer produce an unhandled rejection on every failed submit. Programmatic callers that want the rejection pass `form.handleSubmit({ rethrow: true })` (new `SubmitOptions` type).
  - `handleSubmit` is re-entrancy safe: concurrent calls (double Enter, double click during a slow async validator) share one in-flight submit, so `onSubmit` runs once. `<Submit>` is also disabled while validating.
  - `field.reset()`, `form.reset()` and `setInitialValues()` now invalidate in-flight async validation (field validators and schema runs); `form.reset()` also aborts the validation `AbortSignal`. A pending "username taken" check can no longer write its error onto a freshly reset or re-based field.
  - A `''` validator result is valid everywhere: `aria-invalid` / `aria-describedby`, `useField().hasError` / `showError`, `trigger()` and `focusFirstError()` now agree with `validate()`.
  - `debounceMs` now debounces schema validation of schema-only fields (it used to apply only to per-field validators).
  - Dirty tracking compares `Date` by time, `Map` / `Set` by content and other class instances (`File`, …) by identity; values of different prototypes are never equal. A changed date field is now marked dirty.
  - A schema that throws on blur / change / `trigger()` is surfaced as `submitError` with a dev warning instead of being swallowed; `trigger()` returns `false`.
  - **Behaviour change:** `register(name, { type: 'number' })` stores `undefined` (not the raw string) for an empty or unparsable number input.
  - `useWatch(form)` now includes fields added with `registerField()` after the watch was created (and drops unregistered ones).
  - Error messages use the `[Pyreon]` prefix; `useField().register` gains the `{ type: 'file' }` overload.

  @pyreon/feature hardening:

  - `<F.Field>` binds number fields with `{ type: 'number' }` (stores a number, not `"42"`) and date fields as `Date` values, so `z.number()` / `z.date()` schemas accept them. Required fields carry `aria-required`; `z.string().email()` / `.url()` render `type="email"` / `type="url"`; number inputs get `inputmode="decimal"`.
  - Edit-mode `useForm` no longer lets a failed record load leave an enabled blank form that PUTs blanks over the record: the error is surfaced (`loadError`, `submitError`, `onError`), the form is disabled and submitting is refused (also while the load is in flight). The returned form now exposes `isLoading` and `loadError` (new `FeatureFormState` type).
  - **Behaviour change:** the edit-mode load re-bases the form (`setInitialValues`) instead of calling `setFieldValue`, so loaded values are not dirty and not validated; it goes through the query cache under the `useById` key, and ISO date strings are converted to `Date` for date fields.
  - `useUpdate` removes the optimistic partial record when a failed update had no cached record to restore.
  - `useById` accepts an accessor id (`useById(() => props.id)`) and refetches when it changes.
  - `defaultInitialValues` honours `.default(x)`, uses `[]` for arrays and `undefined` for dates; `FieldInfo` gains `defaultValue` and `format`.
  - `<F.Table>` sortable headers render a keyboard-reachable `<button>` with a live `aria-sort` on the `<th>`.

- [#2790](https://github.com/pyreon/pyreon/pull/2790) [`ed6518a`](https://github.com/pyreon/pyreon/commit/ed6518a68ec678e546713abf4e2551a3297a794f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Co-locate native runtimes into their own packages.

  The Swift/Kotlin runtimes for form, store, state-tree, machine, i18n, permissions,
  and query move out of the `@pyreon/native-runtime-*` monolith into each package's
  `native/{swift,kotlin}/` (declared via the `pyreon.native` package.json field,
  aggregated by `pyreon-native wire`). Framework-base runtimes (reactivity/styling/JSON
  helpers) stay in the monolith. A new `scripts/check-native-cosource.ts` gate compiles
  and smoke-runs every co-located `.swift`/`.kt` against the stub harness so a relocated
  runtime can't rot silently. No API change — this is a source-location move.

- [#3755](https://github.com/pyreon/pyreon/pull/3755) [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC lowers a TS integer `number` to Kotlin `Long` (64-bit) instead of `Int` (32-bit), matching Swift's `Int`. One shared source now holds the same values on both targets: `{ createdAt: 1726000000000 }` decoded on iOS and threw `Failed to parse int` on Android, and integer arithmetic past 2147483647 overflowed on Android only. Integer literals emit with the `L` suffix, and the emitter converts at every Kotlin/Compose API that takes `Int` (subscripts, `take`/`drop`/`substring`/`padStart`, `List(n)`, Compose dimensions, shift counts) and widens at every one that returns `Int` (`.size`, `.length`, `indexOf`). `parseInt` lowers to `toLongOrNull`, and a `useUrlState` integer accepts the JS safe-integer range on both targets (it was pinned to 32 bits on iOS too).

  Breaking for hand-written Kotlin against these runtime surfaces: `PyreonFieldArray` (`length`, `key`, and every index parameter) and `PyreonTableState` (`page`, `pageCount()`, `filteredCount()`, `setPage`, the `pageSize` and `rowId` index parameters) now use `Long`; the generated chart engine and `PyreonChartHandle` state (`hover`, `selected`, `hidden`, `step`, `seriesCount`) use `Long` indices and counts.

### Patch Changes

- [#3602](https://github.com/pyreon/pyreon/pull/3602) [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The repo's contributor rules moved from `.claude/rules/` to `.agents/rules/`, and the agent instructions from `CLAUDE.md` to `AGENTS.md`, so they work with any coding agent. Tools that read those files now look in the new places: the MCP `get_anti_patterns` and `get_browser_smoke_status` tools, the lint rule `pyreon/require-browser-smoke-test`, and the `pyreon doctor` doc-claims gate. Messages and comments that pointed at the old paths are updated.

  The six `@pyreon/native-*` packages no longer describe themselves on npm as "PRIVATE / EXPERIMENTAL" or "Not published"; they are published, and their descriptions now say what each one is.

  `@pyreon/mcp`: `get_content_collection` and `get_content_entry` were registered and callable but missing from the manifest, so `mcp_overview` and the API reference did not list them. They are listed now, and `check-mcp-docs` fails when a registered tool and the manifest disagree in either direction.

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

- [#2704](https://github.com/pyreon/pyreon/pull/2704) [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update external dependencies to latest across the workspace: tanstack query/virtual patches, tiptap 3.29.2, codemirror view 6.43.8, shiki 4.4.2, elkjs 0.12, yjs 13.6.32, MCP SDK 1.30, oxc 0.143, magic-string 1.1.0, pragmatic-drag-and-drop 2.0.2, and tooling (vite 8.2.0, playwright 1.62.1 — both previously held back by upstream bugs now fixed). `@pyreon/testing` widens its `@testing-library/jest-dom` peer to `^6.0.0 || ^7.0.0` (v7 verified). TypeScript stays capped `<7.0.0` (TS7 removed the classic Compiler API); `@tanstack/table-core` stays on v8 (v9 is a structural API rewrite that would break `@pyreon/table`'s public options surface — tracked as its own migration).

- [#2972](https://github.com/pyreon/pyreon/pull/2972) [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Document that `{ equals }` trades laziness for gating, and gate `useFieldArray().length`

  `computed(fn, { equals })` does not simply add an equality check — it switches
  the computed from LAZY to EAGER, because gating requires knowing the new value
  at notification time. With a live subscriber that is free (it would have
  evaluated anyway). Without one, a computed that was never evaluated now
  evaluates on every dependency change.

  That inverts the obvious advice. Gating `computed(() => walkEntireDocument(doc()))`
  buys a suppressed notification and pays a full document walk on every keystroke
  whenever nothing is subscribed. The rule is now stated where a reader meets the
  option: gate CHEAP bodies (`n > 0`, `arr.length`, `x !== undefined`), leave
  expensive ones lazy.

  `useFieldArray().length` was exactly the cheap case the docs already used as
  their example of what to gate, un-gated in our own code. `items` changes
  identity on every move/swap while the count does not, so four reorders sent
  five notifications where one was correct.

- [#3019](https://github.com/pyreon/pyreon/pull/3019) [`a0c4cd7`](https://github.com/pyreon/pyreon/commit/a0c4cd7803dd244b79a8828dca36dff6c34b0b8c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A validator returning `''` made the form permanently unsubmittable

  `''` is the natural "valid" branch when the invalid branch returns a message:

  ```ts
  username: (v) => (v.length < 3 ? 'At least 3 characters' : '')
  ```

  It was counted as an error. That produced the worst possible failure shape:
  `errors()` reads `''` so the UI renders **no message**, `validate()` returns
  `false`, `isValid()` stays false, and `handleSubmit()` silently never calls
  `onSubmit`. A form that cannot submit and does not say why.

  `undefined` and `''` now both mean valid, applied at all four places that
  decided error presence — including the incremental `_invalidCount` that backs
  `isValid`, so a submit button is not left disabled while the form submits fine.

  Found from the other end: a tri-target e2e showed a login screen that accepted
  input and did nothing on submit, on web, while both native targets device-proved
  the same flow.

- [#2806](https://github.com/pyreon/pyreon/pull/2806) [`8665c92`](https://github.com/pyreon/pyreon/commit/8665c9296c0d0fa696aad9560f039e95f9df2201) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(form): run the schema on value-change paths for schema-only fields (not just on blur)

  A schema-only field (no per-field validator) only ran the form `schema` from the blur (`setTouched`) and `trigger()` paths. Every value-change-driven validation instead called `validateField`, which for a validator-less field just clears the error and never consults the schema. Two consequences:

  - `validateOn: 'change'` never surfaced schema errors on a schema-only form.
  - Severe: after a failed submit (`submitCount > 0`, in any mode including blur), typing a still-invalid value blind-cleared the field error and flipped `isValid` to `true` while the schema still rejected — re-enabling submit and letting invalid data through until the next `handleSubmit`.

  Fix: on the value-change paths (`setValue` change/post-submit branch and change-mode initial validation), a schema-only field now re-runs `runSchemaForField` — exactly as the blur path and `trigger()` already do. Fields with a per-field validator keep `validateField` (validator precedence). Bisect-verified.

- [#3674](https://github.com/pyreon/pyreon/pull/3674) [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: filled in manifest `api[]` gaps against each package's real `src/index.ts` exports. No runtime behavior changes.

  Notable additions: `@pyreon/hooks`'s 10 web-half hooks that had no manifest entry (`useGeolocation`, `useMap`, `useWebSocket`, `useAuth`, `usePush`, `usePayments`, `useDatabase`, `useCrashReporter`, `useAppState`, `setCrashTransport`); `@pyreon/http`'s typed error hierarchy, URL/transport utilities, and `defineEndpoint`; `@pyreon/router`'s active-router, link-classification, redirect-safety, and loader-serialization utilities; `@pyreon/reactivity`'s `registerSingleton`/context-owner APIs and `defineCrossModuleState`; `@pyreon/core`'s `Defer`, `registerErrorHandler`/`reportError`, `isClient`/`isServer`; `@pyreon/zero`'s theme system, locale runtime, `Meta`, typed-routes codegen, and `generateRssFeed`; `@pyreon/zero-content`'s remaining docs components (`Details`, `Tabs`, `PropTable`, `APICard`, `CompatMatrix`, `PackageBadge`, `Mermaid`, `Math`, `Sidebar`, `Breadcrumbs`, `PrevNext`, `Toc`, `Playground`, `Search`/`useSearch`, `getEntry`/`getEntries`); `@pyreon/form`'s `<Form>`/`<Submit>` components; smaller additions to `@pyreon/store`, `@pyreon/validate`, `@pyreon/validation`, `@pyreon/a11y`, `@pyreon/i18n`, `@pyreon/code`, `@pyreon/feature`, `@pyreon/charts`, `@pyreon/hotkeys`, `@pyreon/virtual`, `@pyreon/sync`, and `@pyreon/server`.

  Also corrected an inaccurate claim in `@pyreon/zero`'s `i18nRouting` manifest entry: it said components read the detected locale via `createLocaleContext`, but nothing in the framework reads `req.__localeContext` back out today — the working app-facing API is `useLocale()`/`setLocale()`. Verified `@pyreon/reactivity`'s `onCleanup` documentation is accurate (not outdated as initially suspected) via `effect.test.ts`'s explicit "onCleanup outside an effect is a silent no-op" test.

  `packages/tools/mcp/src/api-reference.ts` is the generated output of `bun run gen-docs` reflecting the above.

- [#2752](https://github.com/pyreon/pyreon/pull/2752) [`e0e0dc0`](https://github.com/pyreon/pyreon/commit/e0e0dc066470e92066652ccbd739ae0d6e518c58) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Eight README examples are now typechecked in CI.

  `check-doc-examples` only ever looked at `docs/src/content/docs/**`; package READMEs carry ~550 `ts`/`tsx` blocks and nothing verified any of them. The gate now walks package READMEs too, and each of these packages has one verified-clean example opted in with the `// @check` marker.

  Each was compiled before being marked, not marked and then debugged. No content changed — the marker is a comment inside the fence.

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

- Updated dependencies [[`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`d5f19b9`](https://github.com/pyreon/pyreon/commit/d5f19b9700962305b1cc4fd0e5da603ec884e759), [`443a646`](https://github.com/pyreon/pyreon/commit/443a646875093e1987fbf4be56ffac934ba60c17), [`8563e97`](https://github.com/pyreon/pyreon/commit/8563e97ee5fd91daa6d74547c712ae6b71cffb47), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`e56abb6`](https://github.com/pyreon/pyreon/commit/e56abb6b44873164473b085e0e64838e7d9e7012), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`6a7c0f1`](https://github.com/pyreon/pyreon/commit/6a7c0f1bb21f285fce47fe67492ce9a14c20fd6a), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`b1f9914`](https://github.com/pyreon/pyreon/commit/b1f991412dbd53cb2e943678aadbe89a6dfdb513), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`e56b865`](https://github.com/pyreon/pyreon/commit/e56b865f08946b7f848906bf2562911fa7f95066), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`773f9df`](https://github.com/pyreon/pyreon/commit/773f9dfaafaed05a06b252b1f83a0f7d970dbb8d), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`5438e9a`](https://github.com/pyreon/pyreon/commit/5438e9a7496e4c6e5dac43bc03ab90459d147a59), [`5af143d`](https://github.com/pyreon/pyreon/commit/5af143d746be81a4a0d688243f123d532c455553), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`cf64ac7`](https://github.com/pyreon/pyreon/commit/cf64ac738115998ade80f3c8ed984a2d109cbc17), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67)]:
  - @pyreon/core@0.52.0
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
  - @pyreon/core@0.51.0
  - @pyreon/validation@0.51.0

## 0.50.0

### Patch Changes

- [#2414](https://github.com/pyreon/pyreon/pull/2414) [`f3f5d3b`](https://github.com/pyreon/pyreon/commit/f3f5d3b70d2bd19b23b802ea21ad8ba9d5e416a7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs: correct stale README examples.

  - `@pyreon/form`, `@pyreon/state-tree`, `@pyreon/i18n` READMEs documented a
    `formRegistry` / `stateTreeRegistry` / `i18nRegistry` import from their
    `/devtools` subpath, but those subpaths export individual functions
    (`getActiveForms`/`getFormSnapshot`/`onFormChange`, etc.), not a registry
    object — the examples didn't compile. Rewritten against the real API.
  - `@pyreon/core` README now documents `useControllableState`, which moved to
    `@pyreon/core` (it's a props primitive, re-exported from `@pyreon/hooks`).

- Updated dependencies [[`f3f5d3b`](https://github.com/pyreon/pyreon/commit/f3f5d3b70d2bd19b23b802ea21ad8ba9d5e416a7), [`b428e47`](https://github.com/pyreon/pyreon/commit/b428e47766cc3c8be381b85458782884a4e3d241)]:
  - @pyreon/core@0.50.0
  - @pyreon/validation@0.50.0
  - @pyreon/reactivity@0.50.0

## 0.49.0

### Patch Changes

- Updated dependencies [[`41049d8`](https://github.com/pyreon/pyreon/commit/41049d897a1804d92ac0f599a48493e9a7a0fa85), [`d935083`](https://github.com/pyreon/pyreon/commit/d935083033edd2c0e74c8fa71e46d9dfcdb661e7)]:
  - @pyreon/core@0.49.0
  - @pyreon/validation@0.49.0
  - @pyreon/reactivity@0.49.0

## 0.48.0

### Minor Changes

- [#2353](https://github.com/pyreon/pyreon/pull/2353) [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Inference type helpers across the libraries — "derive, don't annotate twice". All type-only (`export type`, zero runtime bytes):

  - `@pyreon/reactivity`: `SignalValue<S>` / `ComputedValue<C>` (unwrap a signal/computed/accessor to its value type), `MaybeAccessor<T>` (the framework-wide value-or-accessor parameter shape — NOT auto-called, resolve inside a reactive scope), `AccessorReturn<A>` (resolve a MaybeAccessor back to its value type).
  - `@pyreon/store`: `StoreState<Api>` (unwrapped per-field value shape — schema stores give the schema-inferred `TRaw`; composition stores give the signal fields unwrapped, computeds/actions excluded, mirroring the runtime `api.state` snapshot), `StoreActions<Api>` (the plain-function action surface).
  - `@pyreon/form`: `FormValues<F>` (TValues from the `useForm` return OR its options), `FieldNames<F>`, `FieldValue<F, K>`, and the standalone opt-in `NestValues<T>` (flat dot-path shape → nested payload shape — the type companion of runtime `nestValues()`; deliberately NOT threaded through `useForm`'s signature, whose value model stays flat).
  - `@pyreon/router`: `LoaderData<L>` — a loader's resolved data type from the loader function itself, for `useLoaderData<LoaderData<typeof loader>>()`.
  - `@pyreon/i18n`: opt-in typed translation keys — `MessageKeys<M>` (dot-path key union, plural suffixes collapsed, recursion depth-capped at 6 levels), `TranslationParams<M, K>` (`{{param}}` extraction incl. inline format specs + `count: number` for plural keys; needs `as const`), `TypedTranslationKey<M>`, and a purely additive generic overload `createI18n<typeof en>(options)` returning `I18nInstance<TypedTranslationKey<M>>` whose `t` rejects typos (namespaced `ns:key` strings stay unchecked). `I18nInstance` gained a `TKey extends string = string` parameter (default `string` — untyped usage byte-identical); `t` is now declared method-style so typed instances stay assignable to `I18nInstance` (Provider contract).
  - `@pyreon/machine`: `StateOf<M>` / `EventOf<M>` — state/event unions from the machine INSTANCE or a raw config (the pre-existing `InferStates`/`InferEvents` are config-only and silently yield `never` on an instance — README example fixed accordingly).
  - `@pyreon/query`: `QueryData<R>` / `QueryError<R>` — unwrap the adapter's fine-grained result bags (`useQuery`/suspense/infinite; infinite results derive `InfiniteData<Page>`); tagged query-KEY inference remains TanStack's own `InferDataFromTag` (not duplicated).

### Patch Changes

- [#2369](https://github.com/pyreon/pyreon/pull/2369) [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Whole-class bundle-size fix: every module-level `nativeCompat(X)` STATEMENT (28 sites across 16 packages) converted to the `/* @__PURE__ */` assignment form. Inside a built lib's shared chunk the bare statement is an unremovable side effect that retains the component's body in every consumer bundle that never imports it — measured ~1.2KB gz of dead transition machinery in a mount-only app from runtime-dom's three sites alone; the sweep applies the same fix to ErrorBoundary, HeadProvider, Router components, RouteAnnouncer, Form components, providers across i18n/permissions/query (6 sites)/toast's Toaster, and the ui-system providers. Marker semantics are unchanged (`nativeCompat` returns the same fn; live-probed and locked by the existing native-marker suites). Two new locks: a lib-level tree-shake spec (mount-only bundle must not contain transition machinery, with a positive control) and a repo-wide census guard that fails on any new bare statement.

- Updated dependencies [[`a333656`](https://github.com/pyreon/pyreon/commit/a333656ac79c7a43163b0a07f593aa71a59e124d), [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67), [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023), [`1fa3347`](https://github.com/pyreon/pyreon/commit/1fa33473514e64ebc07e3e75ad818fe1a9f89245)]:
  - @pyreon/reactivity@0.48.0
  - @pyreon/core@0.48.0
  - @pyreon/validation@0.48.0

## 0.47.0

### Patch Changes

- Updated dependencies [[`9799d6b`](https://github.com/pyreon/pyreon/commit/9799d6bfa1c3f99fa38f4375eebd330c2df0a715)]:
  - @pyreon/core@0.47.0
  - @pyreon/reactivity@0.47.0
  - @pyreon/validation@0.47.0

## 0.46.0

### Patch Changes

- [#2253](https://github.com/pyreon/pyreon/pull/2253) [`7798a6a`](https://github.com/pyreon/pyreon/commit/7798a6a6a9e70f977483564b23eb1bf9a554b3fa) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(form): detect callable Standard Schemas (raw ArkType) before the SchemaValidateFn fallback

  `useForm({ schema })` is documented to accept a RAW Standard Schema (zod / valibot / arktype / `@pyreon/validate`'s `s`) directly — no adapter, no `as never` cast. But `resolveSchemaValidator` short-circuited `typeof schema === 'function'` → treat as a hand-written `SchemaValidateFn` BEFORE it ever tried `isStandardSchema`. **ArkType schemas are callables** (`type({...})` returns a function that carries `~standard`), so a raw ArkType schema hit the function arm and was invoked as the whole-form validator with the wrong signature — silently reporting VALID for invalid input. Zod/valibot (object schemas) were unaffected.

  Reordered the resolver so `isStandardSchema` is checked BEFORE the bare-function fallback: a callable-that-is-a-Standard-Schema (ArkType) is now recognized as a schema and routed through `standardSchemaToValidator`. This completes the chain started by `@pyreon/validation` [#2243](https://github.com/pyreon/pyreon/issues/2243) (`isStandardSchema` accepts callables). A genuine hand-written `SchemaValidateFn` (a function WITHOUT `~standard`) still hits the function fallback; the typed-adapter and zod/valibot object paths are unchanged.

- Updated dependencies [[`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04), [`75a49be`](https://github.com/pyreon/pyreon/commit/75a49befac42202c8237911aa4b111efbbfb1a61), [`cc5250d`](https://github.com/pyreon/pyreon/commit/cc5250d4022638286a0bf89facffb5a585fe2a18), [`19c1ce1`](https://github.com/pyreon/pyreon/commit/19c1ce12a54305ac875d1b19682ecf084addc607), [`f67f3fe`](https://github.com/pyreon/pyreon/commit/f67f3fe451f0aeeb74a024501d30f593ce50b7ff), [`d93e7d3`](https://github.com/pyreon/pyreon/commit/d93e7d3f9a4d679b25a3fc646d99673c2fe276c5), [`c67cbb9`](https://github.com/pyreon/pyreon/commit/c67cbb9795c8f6cfed4669f34d7f726e26f0e10d), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435), [`87ba16e`](https://github.com/pyreon/pyreon/commit/87ba16e3dc9cfa44ef03f8e2cb229a3b6fd11d47), [`661a748`](https://github.com/pyreon/pyreon/commit/661a7485a93abb9fc64592e25c5214b0a27d8597)]:
  - @pyreon/validation@0.46.0
  - @pyreon/reactivity@0.46.0
  - @pyreon/core@0.46.0

## 0.45.0

### Minor Changes

- [#2209](https://github.com/pyreon/pyreon/pull/2209) [`e757b33`](https://github.com/pyreon/pyreon/commit/e757b33ea75a63d3b59751c22d0c290bdf8b71e0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - First-class dot-path (nested) LEAF fields. A field key containing a dot
  (`'address.city'`) now declares a first-class leaf field, addressable exactly
  like a top-level one — `register('address.city')`, `useField('address.city')`,
  `setFieldValue('address.city', …)`, `validators: { 'address.city': … }`,
  `errors()['address.city']`, `trigger('address.city')`, and blur validation all
  route to it. Per-field validators and a **flat-keyed** schema
  (`s.object({ 'address.city': … })`) route their error to the exact **leaf**;
  a **nested** schema over a single object field still routes to the **ancestor**
  object field. Two new exported pure helpers, `nestValues` and `flattenValues`,
  convert between the flat form value shape and a nested API payload.

  Fixes:

  - **Bug**: `orphanSchemaErrorKeys` flagged an exact dot-path leaf key
    (`address.city`) as an "orphan" because its top segment (`address`) is not a
    field — so a leaf field + schema produced a spurious `submitError` and dev
    warning even though the error had already routed to the leaf. It now checks
    exact-field and deep-ancestor membership before flagging.
  - **Security**: `nestValues` is hardened against prototype pollution — a crafted
    flat key like `'__proto__.polluted'` / `'constructor.prototype.x'` is dropped
    (the standard post-CVE `lodash.set` posture) instead of walking into a
    prototype.

  The value model stays FLAT (`values()` / `getValues()` / `onSubmit` keep the
  dot-path keys, so field-name types stay honest — no `NestValues<T>` type
  cascade). Not breaking. Remaining follow-ups: typed nested-value inference and
  auto-splitting a nested-schema error to per-leaf fields.

- [#2221](https://github.com/pyreon/pyreon/pull/2221) [`7176c25`](https://github.com/pyreon/pyreon/commit/7176c25c5f40b92eeeafede866dff557e2277e4a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Route nested schema errors to registered dot-path **leaf** fields (auto-split) —
  finishing the runtime residual left by first-class dot-path leaf fields.

  A DECLARATIVE schema (a raw Standard Schema or a `@pyreon/validation` typed
  adapter — never a plain function) over a dot-path-leaf form now receives the
  NESTED value shape, transiently rebuilt from the flat value model via
  `nestValues` (only when the form declares dot-path leaf fields). So a REAL
  nested schema like `z.object({ address: z.object({ city: z.string().min(1) }) })`
  validates correctly, and its per-leaf-path error (`address.city`) auto-splits to
  the registered LEAF field.

  Routing now prefers the **most-specific** registered field:
  `matchSchemaErrorForField(schemaErrors, name, fieldNames)` takes the field set,
  so an ancestor object field no longer claims a nested key owned by a registered
  leaf (or a deeper registered object ancestor). The both-registered tie-break
  (object `address` + leaf `address.city`) resolves to **leaf-wins**; the ancestor
  no longer double-claims (dev-warns, since holding "city" in two places is
  confusing). When only the ancestor object field is registered, the nested error
  still routes to it (the documented fallback, preserved), and a key matching no
  field is still flagged as an orphan (form invalid + `submitError` + dev-warn) —
  never silently dropped. A plain `SchemaValidateFn` always receives the FLAT
  `TValues` (its type contract), so imperative schemas and every top-level /
  object-field form are unchanged.

  This closes the documented "a nested error surfaces on the ANCESTOR field, not a
  per-leaf field" gap. The value model stays FLAT end-to-end (`values()` /
  `onSubmit` keep the dot-path keys). Typed deep-path inference (`NestValues<T>`)
  is still deferred — a nested declarative schema over a dot-path-leaf form needs
  an `as never` cast today, since `schema` is typed against the flat keys; its type
  cascade breaks generic wrappers like `@pyreon/feature`.

  Bisect-verified: reverting the `fieldNames` leaf-preference makes the
  `address.city` error land on the ancestor; reverting the nesting makes the real
  nested schema's leaf error vanish and a valid nested payload fail validation.

### Patch Changes

- Updated dependencies []:
  - @pyreon/validation@0.45.0
  - @pyreon/core@0.45.0
  - @pyreon/reactivity@0.45.0

## 0.44.0

### Patch Changes

- [#2149](https://github.com/pyreon/pyreon/pull/2149) [`c79a5f4`](https://github.com/pyreon/pyreon/commit/c79a5f492836645e41db6467b97c61ae2694c903) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Unknown-field-name handling is now CONSISTENT across every lookup API (release-audit finding: the same user mistake — an undeclared field name — produced five different behaviors). The contract:

  - **Binding/subscription APIs throw actionable guidance**: `register("missing")` (the flagship binding API) previously crashed with a bare `TypeError: … reading 'value'`; it now throws the same `[@pyreon/form]` message as `useField`/`setFieldValue`, including the `registerField()` escape hatch for dynamic fields. `useWatch(form, "missing")` (single + array forms) likewise now throws the guidance instead of a bare TypeError.
  - **Validity means INVALID**: `trigger("missing")` / `trigger(["title","missing"])` previously resolved `true` — silently reporting an undeclared field VALID. Unknown names now count as invalid (resolve `false`) + dev-warn naming them ("matched no field must mean INVALID", the same principle as schema-error routing).
  - **Probes stay probes, honestly typed**: `getFieldState()` returns `FieldState | undefined` — it always returned `undefined` at runtime for unknown names; the non-optional type just deferred the crash to your first property read. It now doubles as a documented existence probe for dynamic fields. (Type-level breaking: add `?.`/`!` at call sites that assume existence.)
  - **Baseline writes skip + dev-warn unknown keys**: `setInitialValues()`/`reset(values)` silently merged typo keys into the internal baseline; extra keys (e.g. server payloads carrying `id`/`createdAt`) are now skipped with a dev warning instead of polluting state — deliberately NOT a throw, so reset-to-server-data keeps working.
  - **Fields-array overload accepts `focusOnError`**: the overload's inline options literal had drifted from the exported `UseFormFieldsOptions` (TS2769) — fields-overload users couldn't opt out of a default-ON behavior. The overload now uses the exported type.

  All bisect-verified (guards reverted → 5 specs fail with the pre-fix behaviors; restored → green), plus the previously-unasserted `useField` guidance message is now test-locked.

- [#2152](https://github.com/pyreon/pyreon/pull/2152) [`7021725`](https://github.com/pyreon/pyreon/commit/702172586ab3ede234cddc19ee691f82b30c4770) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Value-integrity fixes across the form core — four release-audit defects, each with a proven failure scenario:

  - **Unrecognized `schema` now THROWS instead of silently disabling validation.** `useForm({ schema: { safeParse: (x) => x } as never })` (a zod<3.24 schema without `~standard` support, or a typo'd object) previously resolved to NO validator — `validate()` returned `true`, `errors()` stayed `{}`, and `onSubmit` fired with unvalidated data. `resolveSchemaValidator` now throws the same `[Pyreon] \`schema\` must be a SchemaValidateFn, a TypedSchemaAdapter…`guidance`@pyreon/store`gives for the identical input. Plain functions,`@pyreon/validation` adapters, raw Standard Schemas, and absent/`undefined` schemas are unaffected.

  - **`reset(values)` re-basing is now durable (react-hook-form `defaultValues`-replacement parity).** The per-field dirty compare and `field.reset()` captured the ORIGINAL initial at setup, ignoring the baseline moved by `reset(values)` / `setInitialValues`: after `reset({ name: 'saved' })`, typing `'x'` then back to `'saved'` reported `isDirty() === true` forever (unsaved-changes guards misfired on the exact reset-to-saved-server-data flow), and `resetField('name')` / a later plain `reset()` reverted to the ORIGINAL initial. All baseline reads now go through the live `currentInitials` record (one source of truth); `getValues()`'s fallback was reconciled onto it too (it read the stale `initialValues` while `getSubmitValues` read `currentInitials`). `_dirtyCount` stays consistent across baseline moves.

  - **Explicit `null`/`undefined` field values are no longer swallowed by the initial.** `values()` and the submit payload used `fields[name]?.value.peek() ?? initial`, so `setFieldValue('age', null)` silently reported the original initial — with file inputs (`FileList | null`), a server-prefilled file field cleared to `null` submitted the stale initial. Both reads now branch on FIELD EXISTENCE, never on value nullishness.

  - **Dynamic-field re-registration can no longer resurrect a stale async validation.** `registerField` seeded the per-field validation version at 0, so an unregister + re-register of the same name reused the old field's version space — a still-in-flight OLD async validator whose captured version collided wrote its stale error onto the fresh field. Every version (seed and per-run bump, for field validators AND per-field schema runs) now comes from one monotonic form-level counter, so a version value is never reused.

- Updated dependencies [[`38deec0`](https://github.com/pyreon/pyreon/commit/38deec0695ae616960966766e530e1b42d138ed1), [`d859370`](https://github.com/pyreon/pyreon/commit/d8593704b0941ef0e51a427147ebce2a385ecae3)]:
  - @pyreon/validation@0.44.0
  - @pyreon/reactivity@0.44.0
  - @pyreon/core@0.44.0

## 0.43.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/validation@0.43.1

## 0.43.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.43.0
  - @pyreon/reactivity@0.43.0
  - @pyreon/validation@0.43.0

## 0.42.0

### Minor Changes

- [#2127](https://github.com/pyreon/pyreon/pull/2127) [`6c03a11`](https://github.com/pyreon/pyreon/commit/6c03a118d2c2ee35e1ac76b9962e11f98f52077d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add explicit runtime field registration for dynamic / data-driven forms: `form.registerField(name, initialValue?, validator?)` and `form.unregisterField(name)`. A registered field is fully first-class — it reaches `values()` / `onSubmit` and participates in validity — and unregistering cleanly removes its contribution to the invalid/dirty counts. This is the explicit escape hatch from the static-by-default model (there is still no _silent_ auto-registration, which would drop data). Dynamic fields are runtime-typed (not in the static `TValues`); read them via `getValues()[name]` / `fields[name]`. Internally the per-field setup was extracted into a reusable `createFieldState` so registered fields get identical wiring.

- [#2125](https://github.com/pyreon/pyreon/pull/2125) [`b1479a5`](https://github.com/pyreon/pyreon/commit/b1479a57a83d860fc1c738d2fcfb6850c9304c88) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add file input support: `register(field, { type: 'file' })` returns a value-less props bag (a file input can't be value-controlled) whose `onInput` writes the input's `FileList` (`target.files`) to the field — so `field.value()` is a `FileList | null` (read `files?.[0]` for a single file). The file value flows into `values()` / `onSubmit` like any other field.

- [#2124](https://github.com/pyreon/pyreon/pull/2124) [`6376915`](https://github.com/pyreon/pyreon/commit/63769159fb169209278845b0e6e607879faf54ba) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Accessible error recovery: on a failed `handleSubmit`, focus now moves to the first errored + `register()`-bound field (react-hook-form's `shouldFocusError`, defaulted on). Opt out with `useForm({ focusOnError: false })`. Also exposes `form.focusFirstError()` for custom submit flows. SSR-safe; skips fields not bound via `register()`.

- [#2123](https://github.com/pyreon/pyreon/pull/2123) [`707e1be`](https://github.com/pyreon/pyreon/commit/707e1bee8455d0347dc13dd0f6845dd60971588e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useForm({ schema })` now accepts a **raw Standard Schema** (zod ≥3.24 / valibot ≥1 / arktype ≥2 / `@pyreon/validate`'s `s`) directly — no `zodSchema()` adapter and no `as never` cast. The validation contract and Standard Schema bridge moved to `@pyreon/validation` (the universal validation gate); `@pyreon/form` depends on it and re-exports `ValidationError` / `ValidateFn` / `SchemaValidateFn` for back-compat, so existing `import { ValidationError } from '@pyreon/form'` keeps working.

- [#2126](https://github.com/pyreon/pyreon/pull/2126) [`fda03d2`](https://github.com/pyreon/pyreon/commit/fda03d2c023d5aebbcb5abc1ae5908b051e418df) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Reset ergonomics (react-hook-form parity): `reset(values?, options?)` now accepts new `values` to reset TO (the named fields become the new baseline; the rest revert to their original initial — the idiomatic "reset to freshly-saved server data" flow), plus `options` to preserve state across the reset — `keepErrors` / `keepTouched` / `keepDirty` / `keepSubmitCount`. `resetField(field, options?)` gains `keepError` / `keepTouched`.

### Patch Changes

- [#2120](https://github.com/pyreon/pyreon/pull/2120) [`538c92a`](https://github.com/pyreon/pyreon/commit/538c92a651bcf55f2b97dbdeab45c4099fd8c2dc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix a silent validation bypass: a whole-form schema error keyed by a path that didn't match a top-level field was dropped, so `validate()` reported the form valid and `onSubmit` fired with invalid data. The zod/valibot/arktype adapters flatten a nested issue to a dot-path key (`address.city`) and path-less errors land under `""` — neither matched a top-level field. Now a nested error routes to its ancestor object field (`address.city` → `address`), and any key matching no field marks the form invalid + sets `submitError` + dev-warns. Both the submit and blur validation paths are fixed.

- Updated dependencies [[`f2a5a26`](https://github.com/pyreon/pyreon/commit/f2a5a262b5b497e735c825678c2b7a86d55ec87a), [`1a29fc3`](https://github.com/pyreon/pyreon/commit/1a29fc3d761b4facfe5e77d1503ffc3fd4f036e3), [`707e1be`](https://github.com/pyreon/pyreon/commit/707e1bee8455d0347dc13dd0f6845dd60971588e)]:
  - @pyreon/validation@0.42.0
  - @pyreon/core@0.42.0
  - @pyreon/reactivity@0.42.0

## 0.41.2

### Patch Changes

- [#2114](https://github.com/pyreon/pyreon/pull/2114) [`3ebf924`](https://github.com/pyreon/pyreon/commit/3ebf924cff00ed5bfeb0a099f66f578409fe4c18) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fundamental completions of the migration-finding fixes:

  - **@pyreon/styler**: `insertGlobal`'s `@layer`-unsupported fallback now flattens `@layer` blocks RECURSIVELY — handling MULTIPLE sibling blocks and NESTED blocks, not just a single outer block. Previously only a lone `@layer name{…}` spanning the whole string was unwrapped; sibling/nested layers still failed to insert in happy-dom.
  - **@pyreon/form**: documented the STATIC-FIELD-MODEL contract in `use-form.ts` (why `useField`/`register` throw for undeclared fields instead of auto-registering — auto-registering would silently drop the field from the epoch-cached `values()`), and regression-locked the actionable "declare it in useForm({ initialValues })" guidance in the field-not-found errors.

## 0.41.1

### Patch Changes

- [#2108](https://github.com/pyreon/pyreon/pull/2108) [`12ce8e7`](https://github.com/pyreon/pyreon/commit/12ce8e72ffeff8b692db698301431674f7f87c40) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two migration-surfaced fixes:

  - **@pyreon/styler**: `insertGlobal` now unwraps a single outer `@layer name{…}` block when `@layer` is unsupported (happy-dom, older engines), so global rules (e.g. a CSS reset) still land in the DOM via source order instead of being silently dropped with a per-insert DOMException warning. The scoped `insert()` path already gated `@layer` on `supportsLayer`; `insertGlobal` was the one path that didn't.
  - **@pyreon/form**: the "field not found" errors (`useField`, `setFieldValue`, `setFieldError`) now tell you the fix — declare the field in `useForm({ initialValues })` — and state that `@pyreon/form` does not auto-register fields on first use (unlike react-hook-form). Turns a "component threw during setup → blank UI" mystery into a self-explaining error.

## 0.41.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.41.0
  - @pyreon/reactivity@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [[`c184330`](https://github.com/pyreon/pyreon/commit/c184330594a7726c4f1f1095cc3a785cfe9ef3f7), [`ed364d2`](https://github.com/pyreon/pyreon/commit/ed364d2a34f4b74df94c02f3c2e630b96a4f2e7f)]:
  - @pyreon/reactivity@0.40.0
  - @pyreon/core@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [[`fa95aba`](https://github.com/pyreon/pyreon/commit/fa95aba3aebc24d0178093cd89870b8807beca72), [`794fb27`](https://github.com/pyreon/pyreon/commit/794fb27e6fa67e71608b603cd627cf4eff61a102), [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09), [`c82687c`](https://github.com/pyreon/pyreon/commit/c82687c07a2b2ba976787dea74bc891f72a1165a)]:
  - @pyreon/reactivity@0.39.0
  - @pyreon/core@0.39.0

## 0.38.0

### Patch Changes

- [#1896](https://github.com/pyreon/pyreon/pull/1896) [`5a39b0a`](https://github.com/pyreon/pyreon/commit/5a39b0ac0042dfa2ff8d120aa3679dbe98742014) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lazy-allocate the four off-hot-path per-field signals (`error` / `touched` /
  `disabled` / `readOnly`), keeping `value` + `dirty` eager (both are written by
  `setValue` on the keystroke path, so they stay captured directly in the closures
  — no getter on the hot path, no V8 deopt). A freshly created N-field form now
  allocates **2N signals at setup instead of 6N**, materializing the rest on first
  access with stable signal identity. The `error` signal's `_invalidCount`
  subscriber attaches on materialization (until then the field has no error and
  contributes 0, so `isValid` stays correct).

  Measured (Tier-A headless bench, Apple M3 / Node 24, TanStack Form as the stable
  in-bench control): `setup-12-fields` **~4.8µs → ~3.65µs (−24%)** — now ties/beats
  TanStack Form, closing the one op where Pyreon was behind; the keystroke hot path
  is unchanged (40–42ns); `reset` is ~15% faster (it skips resetting unmaterialized
  signals). All existing behavior is preserved (228 form tests pass; the lazy
  contract is bisect-verified by `form-additional.test.tsx`).

- Updated dependencies [[`cfa422f`](https://github.com/pyreon/pyreon/commit/cfa422fdb6985e50c74e06cf0f4c1318213d6303), [`0376a3d`](https://github.com/pyreon/pyreon/commit/0376a3ddc75dd1fbee582e7cabe98beb01d60073), [`6ee46e7`](https://github.com/pyreon/pyreon/commit/6ee46e7dca1cb01aacaa7c61ef5dbbcf12b30668)]:
  - @pyreon/reactivity@0.38.0
  - @pyreon/core@0.38.0

## 0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.37.0
  - @pyreon/reactivity@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.36.0
  - @pyreon/reactivity@0.36.0

## 0.35.0

### Minor Changes

- [#1736](https://github.com/pyreon/pyreon/pull/1736) [`1f29c4b`](https://github.com/pyreon/pyreon/commit/1f29c4b9791e6ad96901ca0e2b90e5335b803895) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(form): auto-wire field accessibility (zero-config ARIA)

  `register(field)` now returns, in addition to value/onInput/onBlur, an
  auto-generated stable `id` plus reactive `aria-invalid` (`'true'` while the
  field has an error, attribute removed when valid) and `aria-describedby`
  (points at the field's error element while errored). New `errorProps(field)`
  and `labelProps(field)` helpers (on both `useForm` and `useField`) return
  ids that AGREE with the input, so:

  ```tsx
  <label {...form.labelProps('email')}>Email</label>
  <input {...form.register('email')} />
  {() => form.fields.email.error()
    ? <span {...form.errorProps('email')}>{form.fields.email.error()}</span>
    : null}
  ```

  gives full label↔control and input↔error association + an announced error
  (`role="alert"`) with no hand-threaded ids — all derived from existing field
  state, reactive in place (0 re-renders). This makes the most common form a11y
  mistake the zero-effort path, and resolves the label↔control association an
  AST lint rule structurally can't (the deferred `control-needs-label` cliff) at
  the runtime layer where the ids are knowable.

  `@pyreon/core` (patch): the JSX `aria-invalid` and `aria-describedby`
  attributes now also accept the reactive accessor form (`() => …`), matching
  `aria-required`/`aria-readonly`. Additive — existing static usage is
  unchanged.

- [#1692](https://github.com/pyreon/pyreon/pull/1692) [`bf6865c`](https://github.com/pyreon/pyreon/commit/bf6865c815e2ee4499995f9aba91591fa26a86f3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - react-hook-form-parity additions + a competitor benchmark suite.

  New, strictly-typed accessors on `FormState` (all additive — no breaking
  changes):

  - **`trigger(field?)`** — validate a single field, a subset (array), or — with
    no argument — the whole form, on demand. Runs validators immediately
    (bypassing `debounceMs`) and returns whether the validated set is valid.
    Reuses the exact same per-field validation path as auto-validation, so a
    schema-only field gets its schema error applied too.
  - **`getValues(field?)`** — read one field's value (`getValues('email')`) or
    all values (`getValues()`, same as `values()`).
  - **`dirtyFields()` / `touchedFields()`** — the changed / visited fields as a
    `Partial<Record<keyof TValues, boolean>>` record. Reactive.
  - **`getFieldState(field)`** — a field's live `FieldState` signals (the same
    object as `form.fields[field]`), as a typed method.
  - **`isSubmitted`** (`Accessor<boolean>`, `submitCount > 0`) and
    **`isSubmitSuccessful`** (`Signal<boolean>`, true only after the most recent
    submit's `onSubmit` ran without a validation failure or throw; cleared by
    `reset()`). Both also surfaced on `useFormState`'s summary.

  Benchmarks (`packages/fundamentals/form/bench/`, real installed competitor
  deps) prove the perf position vs the most popular libraries:

  - Headless core vs TanStack Form (`form-bench.ts`): Pyreon's per-field signal
    write beats TanStack's store clone+notify on the keystroke hot path by
    **~17.7×** (`update-field` 193ns vs 3.48µs) and `reset` by ~4×. TanStack
    edges Pyreon on once-per-form `setup` (1.4×) and full-values `read` (15.8×) —
    the inverse face of the same plain-object-store trade-off that makes its
    writes 17.7× slower.
  - Re-renders vs Formik + react-hook-form (`form-rerender-bench.ts`): typing 10
    keystrokes into 1 field of a 20-field form triggers **0** Pyreon component
    re-renders (signals patch the bound node, values stay reactive) = RHF's 0
    (uncontrolled refs, but values not reactively bound) < Formik's 10
    (controlled — re-renders the form every keystroke).

  Known gap (deliberate, tracked): nested / deep typed field paths
  (`user.address.city`) — `TValues` keys are flat; the composable `field()` +
  flat model is the current design.

### Patch Changes

- [#1700](https://github.com/pyreon/pyreon/pull/1700) [`ce49268`](https://github.com/pyreon/pyreon/commit/ce49268f21615478fe5544ce5ab385b74704c75d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Eliminate the per-field auto-revalidation `effect()` — the keystroke hot path
  is now ~5.3× faster, with no behavior change.

  `useForm` previously created one `effect()` per field that tracked `valueSig`

  - `submitCount` to drive auto-validation. That cost a per-field `EffectScope`
    at setup (the dominant per-field allocation) AND re-ran on EVERY keystroke
    (tracking `valueSig`) — even in the default `blur` mode where the body is a
    no-op. The auto-validation logic is now driven INLINE from `setValue` (the
    canonical value-mutation path), reading `submitCount.peek()` instead of
    tracking it:
  * **`update-field` (keystroke hot path): 242ns → 46ns (~5.3× faster)** — vs
    TanStack Form the lead widens from ~15× to **~79×** (46ns vs 3.60µs).
  * **`reset`: ~35% faster** (no per-keystroke/per-reset effect flush).
  * **`setup`: ~17% faster** (no per-field `EffectScope` allocation).

  Behavior is identical and bisect-verified: the two preserved triggers —
  change-mode validation and post-failed-submit live error-correction — are
  exactly covered by existing specs (dropping the `submitCount.peek()` trigger
  fails 3 post-submit-revalidation tests; dropping the change-mode setup
  validation fails the change-mode test). change-mode forms still validate their
  initial values once at setup (a one-time `validateField` call in the field
  loop, replacing the effect's setup-run). All 206 tests pass.

  The `form.fieldEffectCreate` dev perf-counter is removed (the effect it
  measured no longer exists).

  **Also: an epoch-cached `values()` / `getValues()` snapshot.** Rebuilding the
  values object on every read was O(N) (~109ns/12 fields vs a plain store's
  ~7ns). It's now cached and rebuilt only when a value-mutation method
  (`setValue` / `reset` / `setInitialValues`) advances an internal epoch — a
  clean read is an integer compare + cached-object return (**read-all-values:
  109ns → ~6ns, now FASTER than TanStack's ~7ns**), and the write path pays only
  one integer increment (no signal/subscriber → the 43ns keystroke path is
  untouched). Contract: the snapshot reflects mutations through the form's
  methods; a direct `form.fields.x.value.set(...)` bypasses the epoch (same as it
  already bypasses dirty-tracking + auto-validation — use `setFieldValue`). 6 new
  bisect-verified specs lock the invalidation contract.

  Net result vs TanStack Form (headless `form-bench.ts`): Pyreon now wins
  **update ~83×**, **read ~1.3×**, **reset ~6×**, and **0 vs 10 re-renders** —
  losing only once-per-form `setup` (~1.3×), the deliberate price of per-field
  fine-grained signals (which buy the 83× write win). (A dirty-count-inline
  attempt to close `setup` was measured + reverted — it regressed the keystroke
  path ~2× via V8 deopt of a larger `setValue`; the dirty subscriber was already
  free on the hot path since it fires only on dirty transitions, not per
  keystroke.)

- [#1710](https://github.com/pyreon/pyreon/pull/1710) [`ac75935`](https://github.com/pyreon/pyreon/commit/ac7593520f4467cd7ba362178ee00ca7029794da) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `useFormState(form)` (no selector) `isValid` / `isDirty` not updating the
  rendered DOM.

  The no-selector summary's `isValid` / `isDirty` came from the count-based
  `form.isValid()` / `form.isDirty()` (backed by `_invalidCount` / `_dirtyCount`),
  but those counts are updated by a DEFERRED field-signal subscriber. The
  no-selector summary ALSO depends on the field signals (via the `errors` /
  `dirtyFields` atoms it materializes), so it re-derived on the field-signal
  change BEFORE the count caught up — rendering a STALE value. Symptom: a UI bound
  to `useFormState(form)().isDirty` / `.isValid` (e.g. a "Dirty" / "Invalid"
  badge) never flipped when a field changed.

  Fix: in the no-selector path, derive `isValid` / `isDirty` from the `errors` /
  `dirtyFields` atoms it already materializes (`Object.keys(errors).length === 0`
  / `Object.keys(dirtyFields).length > 0`) — the SAME field-signal dependency that
  triggers the recompute, so the value is always consistent. No added cost (the
  atoms were already read). The **selector** path is unchanged and keeps the O(1)
  count-based getters (it doesn't read the atoms, so it was never subject to the
  race — and remains the recommended pattern for hot UI).

  Pre-existing bug (not introduced by the perf changes in this release). Locked by
  mount-based regression specs + a real-Chromium form-interaction e2e
  (`e2e/fundamentals/form-interaction.spec.ts`).

- Updated dependencies [[`1f29c4b`](https://github.com/pyreon/pyreon/commit/1f29c4b9791e6ad96901ca0e2b90e5335b803895), [`02b77ae`](https://github.com/pyreon/pyreon/commit/02b77aed6b4383554b3458e408b462098fc3e708), [`35d440a`](https://github.com/pyreon/pyreon/commit/35d440a44d92ac913cf19f3f8e21b4603458a165)]:
  - @pyreon/core@0.35.0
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
  - @pyreon/core@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.32.0

### Patch Changes

- Updated dependencies [[`0e38332`](https://github.com/pyreon/pyreon/commit/0e3833212e93ec90994edfccb5f2966f9eb0e926), [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`e36bbe5`](https://github.com/pyreon/pyreon/commit/e36bbe52e7f1417a703b4e6ce23281c448d9132f), [`65ccdf2`](https://github.com/pyreon/pyreon/commit/65ccdf2ad95a16b676b58948acea51f957e5cf62), [`7f89196`](https://github.com/pyreon/pyreon/commit/7f89196dd3d99f61b0bba032481b9d389fdd8264)]:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.31.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.30.0

### Patch Changes

- Updated dependencies [[`6feb9d4`](https://github.com/pyreon/pyreon/commit/6feb9d4bc8cc873191bfe97fac0afb88d5135388), [`883e69b`](https://github.com/pyreon/pyreon/commit/883e69baed47d77eb79f4dd09b87da96a0b52894), [`4efa71b`](https://github.com/pyreon/pyreon/commit/4efa71b83af84b9310681ed213a331842248bb65), [`960bb0f`](https://github.com/pyreon/pyreon/commit/960bb0f139839de49508d836878b98556b1c7d07), [`b720267`](https://github.com/pyreon/pyreon/commit/b720267f0d9fbe260398c56d49834dc1dd2b09fb)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0

## 0.29.0

### Patch Changes

- [#1321](https://github.com/pyreon/pyreon/pull/1321) [`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix: derive the singleton-sentinel version from package.json (was a stale hardcoded `0.24.6`)

  Every `@pyreon/*` package called `registerSingleton('@pyreon/X', '0.24.6', import.meta.url)`
  with a hardcoded version literal that the release process never bumped — so the
  duplicate-instance sentinel reported `0.24.6` for packages actually shipping
  `0.28.x`. The version is diagnostic-only (detection keys on module location, not
  version), but its diagnostic VALUE is exactly to surface a version skew between
  two installed copies — which a frozen literal silently defeats.

  Name + version are now derived from each package's own `package.json`
  (`import { name, version } from '../package.json' with { type: 'json' }`), so the
  diagnostic is always accurate and can never drift on release. The build inlines
  the strings (no `package.json` bloat); dev reads the live file. No new tooling
  needed — drift is structurally impossible.

- Updated dependencies [[`c54ce0f`](https://github.com/pyreon/pyreon/commit/c54ce0f284dab0335d9b597488ba75c6dea92b43), [`6d3e085`](https://github.com/pyreon/pyreon/commit/6d3e085183ec42883a842967afe22f806f0ea21d), [`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0), [`e1139cc`](https://github.com/pyreon/pyreon/commit/e1139cc20447860a2c0e547e6fc0ed67f359e1fe)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0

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
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.27.1

## 0.27.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.26.3

## 0.26.2

## 0.26.1

## 0.26.0

### Patch Changes

- [#1117](https://github.com/pyreon/pyreon/pull/1117) [`fd3422c`](https://github.com/pyreon/pyreon/commit/fd3422cfec1d48c8b382f8512ed44f8256887931) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(form,dnd): batch() 6 multi-signal write sites surfaced by `pyreon/no-unbatched-updates`

  Lint follow-up to PR [#1110](https://github.com/pyreon/pyreon/issues/1110) (fundamentals R2/R3/R4 batch audit) — six sites in `use-form.ts` + `use-sortable.ts` were missed by the manual audit but caught by the `pyreon/no-unbatched-updates` lint rule.

  Each `batch()` wrap collapses N notify cycles to 1 per event:

  - **`@pyreon/form` `use-form.ts`** (4 sites):
    - `field.reset()` — 4 signal writes per call (value / error / touched / dirty).
    - `validate()` clear-all-errors loop — N writes per validate.
    - `validate()` schema-error apply loop — N writes per validate.
    - `setInitialValues()` per-field loop — 4×N writes per call (typical use is async-prefill landing post-mount).
  - **`@pyreon/dnd` `use-sortable.ts`** (3 sites):
    - Container `onDrop` reset (activeId/overId/overEdge) — 3 writes per drop.
    - Per-item `onDrop` reset in `queueMicrotask` — 3 writes per drop.
    - `onCleanup` final reset — 3 writes per sortable dispose.

  Bisect-proven via a real `@pyreon/reactivity` synthetic harness: 4 un-batched signal writes fire 4 effect re-runs; 4 batched writes fire 1. The optimization is observable subscriber-side; consumers reading 2+ form fields together (typical for validation hints) see one re-render per `field.reset()` instead of four.

  Also documents one lint false positive (`runValidation` — 3 `errorSig.set()` calls in 3 mutually exclusive branches) with an inline `pyreon-lint-disable-next-line` + rationale comment. The lint rule counts function-scope total writes, not per-branch fan-out.

  Lint count: `@pyreon/form` 4→0 (+1 documented exemption), `@pyreon/dnd` 3→0.

- [#945](https://github.com/pyreon/pyreon/pull/945) [`745fd63`](https://github.com/pyreon/pyreon/commit/745fd63c3ce97d0eb7bab37fa85ae40ed8c1c9bd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix two DX walls surfaced by [#942](https://github.com/pyreon/pyreon/issues/942)'s HN-clone audit:

  **W10 — `useForm({ schema, validateOn: 'blur' })` now actually validates on blur.**
  Previously `setTouched()` only ran the per-field `validators[name]` function;
  the form-level `schema` only fired in `validate()` on submit. So a schema-only
  form (the canonical zod / valibot / arktype shape) with `validateOn: 'blur'`
  silently behaved like `'submit'` — the option name lied. Fix: when a schema
  is configured and the field has no per-field validator, `setTouched()` now
  runs the schema and applies ONLY this field's resulting error (other fields
  are left untouched so users aren't surprised with errors on fields they
  haven't visited). Versioned to discard stale results from interleaved
  blurs. 5 new specs in `tests/schema-blur.test.tsx`; bisect-verified.

  **W12 — `@pyreon/charts` now fails LOUD when the tslib alias is missing.**
  ECharts imports `tslib` for TypeScript helpers (`__extends`, `__assign`, …);
  tslib's CJS factory shape causes the named-helper destructure to read
  `undefined` unless the consumer's vite.config has the `chartsViteAlias()`
  alias. Without it, charts silently rendered as empty divs — the error
  was buried in a signal nobody read, taking ~25 minutes to diagnose.
  Now: (a) `getCore()` detects the tslib helper name in the error message
  and rewraps with a prescriptive "Add `chartsViteAlias()` to your
  vite.config" hint with the actual code snippet, (b) `<Chart>` surfaces
  the error to `console.error` AND renders an inline error display in dev.
  5 new specs in `tests/tslib-alias-detection.test.ts`; bisect-verified.

- Updated dependencies [[`885d6d9`](https://github.com/pyreon/pyreon/commit/885d6d95f02b9dd1b462c1ba1114ecf94350671a), [`cc8e6ac`](https://github.com/pyreon/pyreon/commit/cc8e6ac08faaea4e486cbb09d1ea22404421e8b6), [`ba09525`](https://github.com/pyreon/pyreon/commit/ba09525e947ebff5573222332bd0f1548fcfae77), [`a31f7dd`](https://github.com/pyreon/pyreon/commit/a31f7dd8f8ddba6864c69bbf53117d36ddd477a3), [`71901d4`](https://github.com/pyreon/pyreon/commit/71901d4366e993542a0a8252647b7a4b0e8ec3d2), [`1921168`](https://github.com/pyreon/pyreon/commit/192116843a0547c777e884f0254ffc51a69bfae1), [`749c2f4`](https://github.com/pyreon/pyreon/commit/749c2f435909740ea43d528ebfc00a2155e64f74)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0

## 0.25.1

### Patch Changes

- [#902](https://github.com/pyreon/pyreon/pull/902) [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship source maps in published tarballs.

  Every `@pyreon/*` package now ships its `.js.map` and `.d.ts.map` files. The previous `!lib/**/*.map` exclusion in each package's `files` array left every emitted JS file pointing at a `//# sourceMappingURL=*.map` that wasn't actually published — causing Vite (and other bundlers) to log a "Failed to load source map" warning per file on every cold dev start. Real bug in shipped tarballs, not just dev-noise theory.

  The fix is shipping the maps. They make framework stack traces readable: `at mountChild (node_modules/@pyreon/runtime-dom/src/nodes.ts:147)` instead of `at e (node_modules/@pyreon/runtime-dom/lib/index.js:1:42857)`. This matters most when a user hits a framework bug, opens devtools, or sees an unreadable production error from a server-side render. Sentry / Bugsnag / Rollbar can also translate framework frames using the shipped maps; without them, the framework's part of every captured stack stays opaque.

  Cost: ~350KB-1MB per package in `node_modules`. Bundlers (Vite, Webpack, Rollup, esbuild) strip source maps from production builds automatically; they never reach end users. Every comparable library (React, Vue, Solid, Preact, Svelte, TanStack) does this.

  No API changes. The `check-distribution` CI gate inverts to enforce the new contract (maps must be present, not absent).

- Updated dependencies [[`c862965`](https://github.com/pyreon/pyreon/commit/c8629652a94ca7d1e8622cd2de5b4ac009874dbf), [`b87fbac`](https://github.com/pyreon/pyreon/commit/b87fbaced0cbeb7304bdc1d358040818e4b1491e)]:
  - @pyreon/reactivity@0.25.1
  - @pyreon/core@0.25.1

## 0.25.0

### Patch Changes

- [#883](https://github.com/pyreon/pyreon/pull/883) [`6075127`](https://github.com/pyreon/pyreon/commit/60751278894a6ff843c0f6f6c4894c76bcb6a720) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Singleton sentinel default-on across every `@pyreon/*` package with module-level state (PR A of the bullet-proof cross-module-instance plan, `.claude/plans/jaunty-herding-kazoo.md`).

  Each package's `src/index.ts` now calls `registerSingleton('@pyreon/<name>', <version>, import.meta.url)` at module load. The first registration records a marker on `globalThis`; a second registration with a DIFFERENT normalized location triggers detection. Default mode throws an actionable Error naming both file paths and three concrete fixes (Vite `resolve.dedupe`, `npm ls`, `bun ls`). `PYREON_SINGLE_INSTANCE=warn` demotes to `console.error`; `PYREON_SINGLE_INSTANCE=silent` opts out entirely (browser extensions, micro-frontends, nested SSR via `rocketstyle-collapse`).

  **HMR-aware.** Vite re-evaluates modules with the SAME path but possibly different query params (`?v=12345`, `?t=12345`, `?import`). The sentinel normalizes the location (strips query string) before comparing — same normalized location → HMR re-eval → silently allowed; different location → genuine dual-instance → throws.

  **Per-package detection.** The earlier prototype put the sentinel only in `@pyreon/reactivity` — insufficient because `@pyreon/core` (and every other package) has its own module-level state that can be silently corrupted under dual-load. The full plan requires per-package registration, which this PR ships.

  **Zero behavior change in correct setups.** Apps that already have a single instance of each `@pyreon/*` package (the overwhelmingly common case) see no runtime change. Apps with silently-tolerated duplicates today (sub-dep version mismatch, custom bundler config) will see their app throw at startup after upgrading with an error message naming the fix. `PYREON_SINGLE_INSTANCE=warn` is the immediate mitigation for any consumer surprised by the change.

  **Test coverage.** Contract tests at `packages/core/reactivity/src/tests/singleton-sentinel.test.ts` (57 specs) exercise the sentinel directly with synthetic `file://` URLs: default-mode throw + actionable error message, HMR re-eval allowance, `PYREON_SINGLE_INSTANCE=warn` / `=silent` escape hatches, per-package coverage across all 24 registered packages, and cross-package isolation. Bisect-verified — neutralizing the throw branch fails 49 positive-case tests; restored passes all 57. The synthetic-URL approach replaces the heavier filesystem dual-load reproducer (it's the sentinel's normalized-string comparison that matters, not Node's ESM loader behaviour).

- Updated dependencies [[`7da5b2b`](https://github.com/pyreon/pyreon/commit/7da5b2bcbc2aebd9600cb8fdefb763ace7f78c1a), [`bc145f3`](https://github.com/pyreon/pyreon/commit/bc145f3dd6ff8414ab3d36f7723d7f1217d19835), [`cddc592`](https://github.com/pyreon/pyreon/commit/cddc5926f2f23d1b600d01f60fa4e72513d2b6fe), [`6075127`](https://github.com/pyreon/pyreon/commit/60751278894a6ff843c0f6f6c4894c76bcb6a720), [`f71fb4c`](https://github.com/pyreon/pyreon/commit/f71fb4c1b219e19189a58afeadcd6a7c9f5957fb)]:
  - @pyreon/reactivity@0.25.0
  - @pyreon/core@0.25.0

## 0.24.6

### Patch Changes

- Updated dependencies [[`378efde`](https://github.com/pyreon/pyreon/commit/378efdeeba7236f7a07aadcd778d527002446777)]:
  - @pyreon/core@0.24.6
  - @pyreon/reactivity@0.24.6

## 0.24.5

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.5
  - @pyreon/reactivity@0.24.5

## 0.24.4

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.4
  - @pyreon/reactivity@0.24.4

## 0.24.3

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.3
  - @pyreon/reactivity@0.24.3

## 0.24.2

### Patch Changes

- Updated dependencies [[`1c1b135`](https://github.com/pyreon/pyreon/commit/1c1b135f3a5b5be626ff92149a4f5059024210e3)]:
  - @pyreon/core@0.24.2
  - @pyreon/reactivity@0.24.2

## 0.24.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.24.1
  - @pyreon/reactivity@0.24.1

## 0.24.0

### Patch Changes

- Updated dependencies [[`dfaefb8`](https://github.com/pyreon/pyreon/commit/dfaefb8e9e06eaff9039c001ad7731476b6b5732), [`67e1f37`](https://github.com/pyreon/pyreon/commit/67e1f371a20219481ee9564d2d7421ec2a0b5ddf), [`b8fb31c`](https://github.com/pyreon/pyreon/commit/b8fb31cf1a59578fc33f27d539695d2bc164b2f1), [`f400e85`](https://github.com/pyreon/pyreon/commit/f400e85282a370276d5ae0266ba501c41dce4f3e), [`891ca43`](https://github.com/pyreon/pyreon/commit/891ca4300727119dafd66ceaacd7cb39e68f3b4e), [`d4ec777`](https://github.com/pyreon/pyreon/commit/d4ec777643446ed2c51dedb1e74fbd8dce70bdfd), [`2abb672`](https://github.com/pyreon/pyreon/commit/2abb672d8a8bf7f4940af422bf8bf802aa129cdd)]:
  - @pyreon/core@0.24.0
  - @pyreon/reactivity@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [[`6571df8`](https://github.com/pyreon/pyreon/commit/6571df8209c5dc72619194ffe19359765b1d2d7f), [`af4d5d8`](https://github.com/pyreon/pyreon/commit/af4d5d83fc087d738dbe5084950476566d488d77), [`441b5df`](https://github.com/pyreon/pyreon/commit/441b5dfa64ae52002d3e6612ec68566344ae999d)]:
  - @pyreon/core@0.23.0
  - @pyreon/reactivity@0.23.0

## 0.22.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.22.0
  - @pyreon/reactivity@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.21.0
  - @pyreon/reactivity@0.21.0

## 0.20.0

### Patch Changes

- Updated dependencies [[`3499594`](https://github.com/pyreon/pyreon/commit/3499594585b7fcb650ac0f80be4bc355f741491b)]:
  - @pyreon/reactivity@0.20.0
  - @pyreon/core@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies [[`c3d0a70`](https://github.com/pyreon/pyreon/commit/c3d0a7017ed2ef4468ec3fb4e4c09ec869d2917a), [`ecd8e52`](https://github.com/pyreon/pyreon/commit/ecd8e526943a1e6b07957ff96f4410fa482baa0d), [`ac1d375`](https://github.com/pyreon/pyreon/commit/ac1d37542b11cd95451a2f0b0a51cc43603d001a), [`21e465c`](https://github.com/pyreon/pyreon/commit/21e465c7957c3e57c838af58ffa995682908c5f8), [`c4b6e9a`](https://github.com/pyreon/pyreon/commit/c4b6e9a5850196171c2197fc918163f736708aa8), [`fb40906`](https://github.com/pyreon/pyreon/commit/fb409066e49e44c42f77084a92a68103a4e6c5ef), [`9f03747`](https://github.com/pyreon/pyreon/commit/9f037478763d9f8cd2365feb63dc87fda2545e5d), [`3374150`](https://github.com/pyreon/pyreon/commit/33741500499dfb487d031bbffe77723d74b8f261), [`fa4e37f`](https://github.com/pyreon/pyreon/commit/fa4e37fa620cf0e3f240053bf789b84bd9668838)]:
  - @pyreon/reactivity@0.19.0
  - @pyreon/core@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.18.0
  - @pyreon/reactivity@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`35af0e2`](https://github.com/pyreon/pyreon/commit/35af0e22b670151052e0b1df5006977fca759128), [`8b1a982`](https://github.com/pyreon/pyreon/commit/8b1a982faa140e7e646293a47d6a4fbe70cac67c)]:
  - @pyreon/core@0.17.0
  - @pyreon/reactivity@0.17.0

## 0.16.0

### Minor Changes

- [#483](https://github.com/pyreon/pyreon/pull/483) [`7f26cd7`](https://github.com/pyreon/pyreon/commit/7f26cd78d74db8237aa6261a11965325d944f1ca) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Granular `useFormState` selectors + O(1) `form.isValid` / `form.isDirty`. Pre-fix, every `useFormState(form, selector)` call rebuilt the full summary on each invalidation — `s => s.isValid` triggered a 10k-field scan because `buildSummary()` always materialized `touchedFields` / `dirtyFields` / `errors` maps. And `form.isValid` / `form.isDirty` were themselves O(N) computeds iterating every field on each recompute. Post-fix:

  - `useFormState` returns a getter-backed summary; selectors only track the signals they actually read. A button gated on `s => s.isValid && !s.isSubmitting` no longer scans the field maps. Verified against the 10k-field stress benchmark: `form.formStateScan.fieldsRead` drops from 10000 to 0 on selector reads.
  - `form.isValid` and `form.isDirty` are now O(1) reads of incrementally-tracked `_invalidCount` / `_dirtyCount` signals, updated via per-field `signal.subscribe` listeners (lighter than effects). Cost: 2 extra signal-creates per form, 2 subscribers per field at mount; benefit: form-level reactive reads scale flat regardless of field count.
  - The 3 atomic computeds (touched/dirty/errors maps) are shared across all `useFormState()` calls on the same form via a per-form WeakMap cache — selector A reading `errors` reuses the same computed as selector B reading `errors`. A field's error flip invalidates only the errors map, not touched/dirty.

  No public API change. `useFormState(form)` (no selector) still returns the full summary snapshot. Bisect-verified: reverting either fix fails the new regression tests in `form-additional.test.tsx`.

### Patch Changes

- Updated dependencies [[`a4a4255`](https://github.com/pyreon/pyreon/commit/a4a42550835cb2706b99beed8ea582037d338ea8)]:
  - @pyreon/core@0.16.0
  - @pyreon/reactivity@0.16.0

## 0.14.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.14.0
  - @pyreon/reactivity@0.14.0

## 0.13.0

### Patch Changes

- [#261](https://github.com/pyreon/pyreon/pull/261) [`72b2023`](https://github.com/pyreon/pyreon/commit/72b2023609bf539e804f64dbefcf2586edf7162f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Triaged safe changes from architecture review PR [#260](https://github.com/pyreon/pyreon/issues/260):

  - **hotkeys**: detach global `keydown` listener when last hotkey unregisters (prevents listener accumulation across component remounts)
  - **code**: new `useEditorSignal()` hook — wraps `bindEditorToSignal` with `onUnmount` auto-cleanup (eliminates manual `dispose()` calls)
  - **form**: `ValidateFn` accepts optional `AbortSignal`; `useForm` creates per-cycle `AbortController` cancelled on unmount (prevents orphaned async validators)
  - **validation**: `zodSchema()` / `valibotSchema()` / `arktypeSchema()` return `TypedSchemaAdapter<TValues>` with `.validator` and phantom `_infer` type for compile-time field name validation. `useForm({ schema })` accepts both the new adapter and plain `SchemaValidateFn` (backward compatible).

  Dropped from the original PR: onCleanup LIFO ordering change (breaking behavioral change), circular effect detection (redundant with batch), SSR streaming backpressure (architecturally wrong implementation).

- Updated dependencies [[`a05c4ba`](https://github.com/pyreon/pyreon/commit/a05c4bab713f5168acd56eb233520102735bd80a)]:
  - @pyreon/core@0.13.0
  - @pyreon/reactivity@0.13.0

## 0.12.15

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.15
  - @pyreon/reactivity@0.12.15

## 0.12.14

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.14
  - @pyreon/reactivity@0.12.14

## 0.12.13

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.13
  - @pyreon/reactivity@0.12.13

## 0.12.12

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.12
  - @pyreon/reactivity@0.12.12

## 0.12.11

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.12.11
  - @pyreon/reactivity@0.12.11

## 0.9.0

### Minor Changes

- ### Improvements
  - Upgrade to pyreon 0.7.5 (jsx preset, all JSX types accept undefined)
  - Use @pyreon/typescript preset (no local jsx override needed)
  - Complete documentation: 18 package READMEs, 18 docs/ files, llms.txt
  - Update AI building rules with document generation patterns

## 0.8.0

### Minor Changes

- [`075dd4f`](https://github.com/pyreon/fundamentals/commit/075dd4fe4a325fe5a5637a68e209dffe665bb84e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ### Improvements
  - Upgrade to TypeScript 6.0 and pyreon 0.7.3
  - Switch to @pyreon/typescript for tsconfig presets
  - Full exactOptionalPropertyTypes compliance
  - Security: add sanitization across all document renderers (XSS, XML injection, protocol validation)
  - Fix WebSocket.send() type for TS 6.0
  - Clean up conditional spreading now that core 0.7.3 accepts undefined on JSX attrs

## 0.7.0

### Minor Changes

- [`deb9834`](https://github.com/pyreon/fundamentals/commit/deb983456472cc685d80e97b21196588af53b502) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ### New package

  - `@pyreon/document` — universal document rendering with 18 node primitives and 14 output formats (HTML, PDF, DOCX, XLSX, PPTX, email, Markdown, text, CSV, SVG, Slack, Teams, Discord, Telegram, Notion, Confluence/Jira, WhatsApp, Google Chat)

  ### Fixes
  - Fix DTS export paths — bump @vitus-labs/tools-rolldown to 1.15.4 (emitDtsOnly fix)
  - All packages now produce correct type declarations

## 0.6.0

### Minor Changes

- [`5610cdf`](https://github.com/pyreon/fundamentals/commit/5610cdffb69022aacd44419d7c71b97bdcf8403f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ### New packages

  - `@pyreon/flow` — reactive flow diagrams with signal-native nodes, edges, pan/zoom, auto-layout via elkjs
  - `@pyreon/code` — reactive code editor with CodeMirror 6, minimap, diff editor, lazy-loaded languages

  ### Improvements
  - Upgrade to pyreon 0.6.0
  - Use `provide()` for context providers (query, form, i18n, permissions)
  - Fix error message prefixes across packages

## 0.13.0

### Minor Changes

- Add @pyreon/permissions (reactive type-safe permissions) and @pyreon/machine (reactive state machines). Update AI building rules.

## 0.13.0

### Minor Changes

- Add @pyreon/storage (reactive localStorage, sessionStorage, cookies, IndexedDB) and @pyreon/hotkeys (keyboard shortcut management). Add useSubscription to @pyreon/query for WebSocket integration. Upgrade to pyreon core 0.5.4. Convert all tests and source to JSX.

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
