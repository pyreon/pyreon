# @pyreon/form

## API

- `useForm({ initialValues, validators, onSubmit })` is the one option shape; `initialValues` infers `FormState` (the `field()` + `fields` shape was removed in 0.55). Also `useField('name')` (from context), `<Form of={form}>`, `<Submit>` (auto-disables), `useFieldArray()` (stable `.key` — render with `<For by={(i) => i.key}>`), `useWatch`, `useFormState`, `trigger`, `getValues`, `dirtyFields`, `touchedFields`, `getFieldState`.
- Type helpers `FormValues`/`FieldNames`/`FieldValue`, and standalone `NestValues<T>` (not threaded through `useForm`).
- `validateOn` defaults to `'blur'`. Async validators are version-tracked. Server errors go through `setFieldError`/`setErrors`/`setIssues` (they do not touch `touched`).
- The form owns field errors: `FieldState.error` is a read-only `Computed` over an internal signal (`fields[name][ERR]`, module symbol in `src/use-form.ts`). Write it only through the form.
- Issue routing is the `@pyreon/form/issues` subpath, not in the core. `setIssues(form, FieldIssue[])` routes by path with the schema-error routing below (first issue per path wins; text through `formatIssue`); orphans go to `formMessage(form, failed)`, which returns the required `failed` (a text, or a function of the error) when only the form's `error` is set, so a form that shows this one call is never silent; it never returns the raw error's message. `useForm({ issues: fieldIssues() })` routes what `onSubmit` throws OR returns, only when it is a failed answer with field issues (implements `Symbol.for('pyreon.fieldIssues')`); a plain `{ issues }` object is data. One whose issues cannot be read is the form's `error`, returned or thrown.
- An error set from outside (`setIssues`, `setFieldError`, `setErrors`, `bindFileField`) is about the value the field had: the form's own validators write through `setOwnError` and never touch it. It goes when the value changes, on the next submit / `validate()` / `trigger()`, and on a reset (`outsideErrors` in `use-form.ts`). A new write path for validator results must use `setOwnError`.
- `reset()` counts up `resets`; a submit that started before it shows nothing on the form, and `submitInFlight` is dropped so the next submit is not joined to it.
- `reset(values?, { keepErrors?, keepTouched?, keepDirty?, keepSubmitCount? })` resets to new values (named values become the new baseline; the rest revert). `resetField(field, { keepError?, keepTouched? })`.
- Dynamic fields: `registerField(name, initial, validator?)` / `unregisterField(name)` add and remove first-class fields at runtime. Fields are never registered silently.

## Accessibility

- `register(field)` returns an id, a `name` accessor (the field name below `<Form of={form}>`, else `undefined`; the ELEMENT reads it, because `register()` often runs before `<Form>`) plus reactive `aria-invalid`/`aria-describedby`. Options: `{ type: 'checkbox' }` → `checked`; `{ type: 'number' }` → `valueAsNumber`; `{ type: 'file' }` → a value-less bag whose `onInput` writes the `FileList`.
- `formEcho` (`@pyreon/form/echo`) holds no rule about secrets, and must not grow one: a mark on a form's field object can come after the render, and a second form or a re-registered field does not have it. Two layers in zero decide. (1) Type: `echo-fields.ts` follows the finished HTML of the re-render and takes an echoed value out of an `<input type="password">` (or a secret `autocomplete`); the hydration JSON gets a value only when a field with that name, and none for a secret, was written, so an unknown case is closed. (2) Name: `action-secrets.ts` (`looksLikeSecret` plus the action's `secrets`) drops values before rendering, so `echo` answers `undefined`. `{ type: 'password' }` on the binder never asks. Setting the posted value keeps an error that is already on the field.
- `FieldRegisterProps<T>['value']` is `Signal<T>`; for an UNKNOWN field type (`useField('email')`, an untyped `useFormContext()`) it is `Signal<T> & Accessor<string>`, so the bag spreads onto an input. It must stay an intersection: a conditional type loses the signal for `any` fields and does not resolve for `T[K]` in a generic wrapper. A known boolean / `Date` / array field stays a type error on a text input. For the unknown case `warnIfRetyped` warns in development, from `onInput` and only when the field really ended up a string: `register()` itself cannot tell, because a wrapper may replace `value` and `onInput` after the spread (feature's date field does).
- `errorProps`/`labelProps` produce matching ids.
- A failed `handleSubmit` focuses the first errored `register()`-bound field (`focusOnError`, default on). `form.focusFirstError()` is exposed and SSR-safe.

## Schemas

- `schema` accepts a plain `SchemaValidateFn`, a `@pyreon/validation` adapter (`zodSchema(…)`), or a raw Standard Schema (zod, valibot, arktype, `s`).
- `resolveSchemaValidator` checks `isStandardSchema` before the bare-function fallback, so a callable schema (raw ArkType) is treated as a schema; a plain function without `~standard` is a `SchemaValidateFn`.
- Error routing never drops an error (`matchSchemaErrorForField(schemaErrors, name, fieldNames)`, `orphanSchemaErrorKeys` in `src/use-form.ts`):
  - A dot-path key (`address.city`) goes to the most specific registered field: the leaf `address.city` if registered, else the nearest ancestor object field (`address`).
  - A key matching no field (a typo, or the path-less `""` whole-form error) marks the form invalid, sets `error` and dev-warns; the text of a `""` error is also the `formMessage`.
  - A key whose field is not on the page (`isOnPage`: nothing was bound with `register`/`errorProps`/`labelProps`, and nobody took its public `error`) does the same after a refused submit (`sayUnseen`); an issue from the server becomes the form's message instead. A form that binds no field is left alone.
- Dot-path leaf fields: a key with a dot (`'address.city'`) is a first-class leaf field for `register`, `useField`, `setFieldValue`, `validators`, `errors()`.
  - A declarative schema (Standard Schema or adapter, never a plain function) receives the nested value shape rebuilt with `nestValues`, and its per-leaf errors route to the leaf.
  - A plain `SchemaValidateFn` always receives the flat values.
  - `values()`/`onSubmit` stay flat (dot-path keys). Convert with `nestValues(form.values())` / `flattenValues(serverData)`.
  - Declaring both `address` and `address.city` dev-warns; the leaf wins.
- Limitation: types are flat dot-path keys, not a nested shape, so a nested declarative schema needs an `as never` cast.

## Performance

- The keystroke path has no per-field `effect()`: validation runs inline from `setValue`. Public `values()`/`getValues()` is one lazy memoised computed (`valuesComputed`) over every value signal and `_fieldsVersion`; internal reads (validators, schema input, submit) use the untracked epoch cache.
- Every PUBLIC read accessor tracks (`values()`, `getValues()`, `getValues(name)`, `errors()`, `dirtyFields()`, `touchedFields()`, `useFieldArray().values()`), including the registered field set via `_fieldsVersion`. Internal callers (validators, schema input, submit payload, `reset({ keepErrors })`) use the untracked `getValues`/`getErrors` so the form never subscribes a caller's effect. Never `.peek()` inside a public accessor (#4824); never make `values()` an O(fields) scan per read — a clean read must stay a cached return. `useFormState`'s atoms delegate to these accessors so the two cannot disagree.
