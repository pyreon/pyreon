import {
  renderApiReferenceEntries,
  renderLlmsFullSection,
  renderLlmsTxtLine,
} from '@pyreon/manifest'
import formManifest from '../manifest'

// Snapshot of the exact rendered llms.txt line + llms-full.txt section
// for @pyreon/form. Mirrors the flow + query references so a manifest
// edit surfaces as a failing inline snapshot locally (fast) in addition
// to the CI `Docs Sync` gate.
//
// Update intentionally via `bun run test -- -u` after a deliberate
// manifest change.

describe('gen-docs — form snapshot', () => {
  it('renders @pyreon/form to its expected llms.txt bullet', () => {
    expect(renderLlmsTxtLine(formManifest)).toMatchInlineSnapshot(`"- [@pyreon/form](https://pyreon.dev/docs/reference/form): Signal-based form management with fields, validation, arrays, and cross-field watchers. Fields validate on blur by default so users aren't scolded mid-keystroke. Use \`validateOn: "change"\` for instant feedback (often paired with \`debounceMs: 300\` to avoid thrashing async validators), or \`validateOn: "submit"\` for zero-feedback-until-submit forms. \`showError\` (from \`useField\`) gates on \`touched\`, so even with \`validateOn: "change"\` errors won't appear until the user has blurred at least once — this is intentional."`)
  })

  it('renders @pyreon/form to its expected llms-full.txt section — full body snapshot', () => {
    expect(renderLlmsFullSection(formManifest)).toMatchInlineSnapshot(`
      "## @pyreon/form — Form Management

      Signal-based form management for Pyreon. Each field (\`value\`, \`error\`, \`touched\`, \`dirty\`) is its own \`Signal<T>\` so templates only re-run for the slice they read. First-class schema validation — pass a RAW Standard Schema (zod / valibot / arktype / \`@pyreon/validate\`) straight to \`schema\` with no adapter and no cast, or a \`zodSchema\` / \`valibotSchema\` / \`arktypeSchema\` typed adapter from \`@pyreon/validation\`. Dot-path field keys (\`"address.city"\`) declare first-class LEAF fields whose per-field-validator / schema errors route to the exact leaf — a REAL nested declarative schema (\`z.object({ address: z.object({ city }) })\`) is fed the nested value shape and its per-leaf-path errors auto-split to the leaf fields; a nested error with no leaf field routes to the nearest ancestor object field, and a key matching no field invalidates rather than being silently dropped. Per-field \`validateOn: blur | change | submit\`, async validators with optional \`debounceMs\` and version-based stale-result discarding, cross-field validation via \`(value, allValues) => …\`, type-aware input bindings (\`register({ type: "checkbox" | "number" | "file" })\`), runtime field registration (\`registerField\` / \`unregisterField\`) for data-driven forms, focus-first-error on failed submit (\`focusOnError\`, default on), reset ergonomics (\`reset(values, { keep* })\` + \`resetField(field, { keepError })\`), dynamic \`useFieldArray\` with stable keys for keyed rendering, and typed \`useWatch\` overloads for single / multi / all-field reactive watchers.

      \`\`\`typescript
      import { useForm, useField, useFieldArray, useWatch, useFormState, FormProvider } from '@pyreon/form'
      import { zodSchema } from '@pyreon/validation/zod'
      import { z } from 'zod'

      // 1. useForm — entry point. initialValues is the single source of truth
      //    for field keys + types. onSubmit receives validated values.
      const form = useForm({
        initialValues: { email: '', password: '', remember: false, tags: [] as string[] },
        validators: {
          email: (v) => (!v ? 'Required' : undefined),
          // Cross-field: validator receives (value, allValues)
          password: (v, all) =>
            v.length < 8 ? 'Too short' : v === all.email ? 'Password must differ from email' : undefined,
        },
        schema: zodSchema(z.object({
          email: z.string().email(),
          password: z.string().min(8),
        })),
        validateOn: 'blur',    // 'blur' (default) | 'change' | 'submit'
        debounceMs: 300,       // optional — stale async results are discarded via version counter
        onSubmit: async (values) => { await api.login(values) },
      })

      // 2. register() — bind an input. Returns { value, onInput, onBlur } and,
      //    for type: 'checkbox', also a \`checked\` accessor.
      <form method="post" onSubmit={form.handleSubmit}>
        <input {...form.register('email')} />
        <input type="password" {...form.register('password')} />
        <input type="checkbox" {...form.register('remember', { type: 'checkbox' })} />
      </form>

      // 3. useField — extract one field's state for isolated components.
      //    \`hasError\` / \`showError\` are computeds so you don't recompute
      //    the touched-AND-error condition at every call site.
      function EmailField({ form }: { form: typeof form }) {
        const field = useField(form, 'email')
        return (
          <>
            <input {...field.register()} />
            {() => field.showError() && <span class="error">{field.error()}</span>}
          </>
        )
      }

      // 4. useFieldArray — dynamic arrays with stable keys for <For>.
      const tags = useFieldArray<string>(['typescript'])
      tags.append('pyreon')
      tags.prepend('signals')
      tags.insert(1, 'reactive')
      tags.move(0, 2)
      tags.swap(0, 1)
      tags.remove(0)
      // tags.items() → FieldArrayItem<string>[] — { key, value: Signal<T> }
      // Use the stable key in <For by={i => i.key}> so re-renders don't thrash.

      // 5. useWatch — typed overloads: single field → Signal<T>,
      //    multiple fields → [Signal<A>, Signal<B>], no args → Computed<TValues>.
      const email = useWatch(form, 'email')          // Signal<string>
      const [first, last] = useWatch(form, ['firstName', 'lastName'])
      const everything = useWatch(form)              // Computed<TValues>

      // 6. useFormState — derived form-level summary. Pass a selector to avoid
      //    re-rendering when unrelated fields move.
      const canSubmit = useFormState(form, (s) => s.isValid && !s.pending && s.isDirty)

      // 7. FormProvider / useFormContext — skip prop-drilling across deep trees.
      <FormProvider form={form}>
        <DeepInputs />
      </FormProvider>
      // Inside DeepInputs: const form = useFormContext<MyValues>()

      // 8. Server errors — setFieldError / setErrors / clearErrors after a
      //    failed submit. Does NOT touch touched state, so the error shows
      //    regardless of blur status.
      form.setErrors({ email: 'Already registered' })
      // Or route FieldIssues (from validation, validate, http, a zero action) by
      // path, with @pyreon/form/issues (outside the main entry — free when unused):
      import { fieldIssues, formMessage, setIssues } from '@pyreon/form/issues'
      setIssues(form, [{ path: 'email', message: 'Already registered', code: 'taken' }])
      // useForm({ issues: fieldIssues() }) routes what onSubmit throws or returns.
      // One line for the whole form: the server's message, or your text when the submit broke.
      <p role="alert">{() => formMessage(form, 'Could not save. Please try again.')}</p>

      // 9. Raw Standard Schema — pass zod/valibot/arktype straight to \`schema\`,
      //    no zodSchema() adapter and no \`as never\` cast.
      import { z } from 'zod'
      const typed = useForm({
        initialValues: { email: '', age: 0 },
        schema: z.object({ email: z.string().email(), age: z.number().min(13) }),
        onSubmit: async (v) => { await api.save(v) },
      })

      // 10. File input — a value-less bag; onInput writes the FileList.
      //     field.value() is \`FileList | null\`; read \`files?.[0]\` for one file.
      <input type="file" {...form.register('avatar', { type: 'file' })} />

      // 11. Dynamic fields — add/remove first-class fields at runtime.
      form.registerField('phone', '', (v) => (v ? undefined : 'Required'))
      form.setFieldValue('phone', '555-0100')   // reaches values()/onSubmit/validity
      form.unregisterField('phone')             // cleanly drops its invalid/dirty contribution

      // 12. Reset to freshly-saved server data + keep-options.
      form.reset(await api.save(form.values()))          // named fields = new baseline; isDirty() → false
      form.reset(undefined, { keepErrors: true })        // also keepTouched / keepDirty / keepSubmitCount

      // 13. Focus-first-error — on by default on a failed submit; also manual.
      if (!(await form.validate())) form.focusFirstError()
      \`\`\`

      > **validateOn default is \`blur\`, not \`change\`**: Fields validate on blur by default so users aren't scolded mid-keystroke. Use \`validateOn: "change"\` for instant feedback (often paired with \`debounceMs: 300\` to avoid thrashing async validators), or \`validateOn: "submit"\` for zero-feedback-until-submit forms. \`showError\` (from \`useField\`) gates on \`touched\`, so even with \`validateOn: "change"\` errors won't appear until the user has blurred at least once — this is intentional.
      >
      > **Field signals are independent**: Every \`FieldState<T>\` field (\`value\`, \`error\`, \`touched\`, \`dirty\`) is independently reactive (\`error\` is a read-only accessor) — reading \`field.value()\` does not subscribe to \`field.error()\`. Pair with \`useField\` so \`hasError\` / \`showError\` are computed once per field instead of recomputed at every call site.
      >
      > **Stable keys in \`useFieldArray\`**: \`FieldArrayItem<T>.key\` is a monotonically increasing number assigned at insert time — NOT the array index. Use \`<For each={items()} by={(item) => item.key}>\` so move / insert / remove preserve component identity and input focus. Index-based keys defeat the stable-key design and cause children to remount on every reorder.
      >
      > **Async validators + stale results**: Async validators are version-tracked: if the user types faster than the validator resolves, the stale result is discarded when it finally returns. Combine with \`debounceMs\` to also cut down the number of in-flight requests. The \`isValidating\` signal is true while any field has a pending async validation — use it to gate the submit button.
      >
      > **Server errors via \`setFieldError\` / \`setErrors\` / \`@pyreon/form/issues\`**: \`FieldState.error\` is read-only (an accessor, no \`.set\`): the form owns what a field's error is. After a failed submit, attach a message with \`form.setFieldError(name, msg)\` / \`form.setErrors({ email: "Taken" })\`, or route \`FieldIssue\`s with \`setIssues(form, issues)\` from \`@pyreon/form/issues\` — or pass \`issues: fieldIssues()\` to \`useForm\` and simply return/throw the server's failed answer from \`onSubmit\` (one without readable issues is an \`error\`, also when returned). The issue routing lives in that subpath so an app that never uses it pays no bytes for it. These do NOT touch \`touched\` state, so errors display immediately regardless of blur status. They stay when the visitor leaves the field, and go when its value changes, on the next submit and on a reset; \`clearErrors()\` removes them at once.
      >
      > **Raw Standard Schema — no adapter, no cast**: \`schema\` accepts a raw Standard Schema (zod ≥ 3.24 / valibot ≥ 1 / arktype ≥ 2 / \`@pyreon/validate\`'s \`s\`) DIRECTLY — pass \`z.object({...})\` with no \`zodSchema()\` wrapper and no \`as never\` cast. It also still accepts a plain \`SchemaValidateFn\` and a \`@pyreon/validation\` typed adapter (reach for the adapter when you want the schema's field names checked against \`TValues\` at compile time). The \`~standard\` contract + bridge live in \`@pyreon/validation\`; form re-exports \`FieldError\` / \`ValidateFn\` / \`SchemaValidateFn\`, so \`import { FieldError } from "@pyreon/form"\` works without importing \`@pyreon/validation\`.
      >
      > **Dot-path leaf fields + nested schema-error routing**: A field key containing a dot (\`"address.city"\`) declares a FIRST-CLASS leaf field, addressable exactly like a top-level one — \`register("address.city")\`, \`useField("address.city")\`, \`setFieldValue\`, \`validators: { "address.city": … }\`, and a schema/validator error keyed \`"address.city"\` route to it. The value model is FLAT: \`values()\` / \`getValues()\` / \`onSubmit\` return the flat keys (\`{ "address.city": … }\`) so field-name types stay honest; convert to a nested API payload with \`nestValues(form.values())\` and back with \`flattenValues(serverData)\`. Two error-routing modes: (1) per-field validators or a FLAT-keyed schema (\`s.object({ "address.city": … })\`) route to the exact LEAF field; (2) a NESTED schema whose value is a single OBJECT field (\`{ address: { city } }\` → field \`address\`) routes its dot-path error to that ANCESTOR object field. A schema-error key matching NO field (a shape mismatch, or the path-less \`""\` whole-form key) marks the form invalid, sets \`error\`, and dev-warns — never silently dropped. Declaring BOTH an object field \`address\` AND a leaf \`address.city\` dev-warns (the error would show on both). Field-level errors win over schema errors on the same field.
      >
      > **Echo is per field and never for a password**: \`formEcho(form, source)\` alone echoes nothing: a field takes its posted value back only when bound through the binder it returns (text, number, textarea, select). Bind every field of the form with it: it also writes the \`name\`. A checkbox, a file and a secret get their name only. A secret is what the page writes as \`<input type="password">\`, a field bound with \`{ type: "password" }\`, a name that reads like one (\`password\`, \`pin\`, \`token\`, \`heslo\`), and what the action declares (\`defineAction(handler, { secrets: ["iban"] })\` in \`@pyreon/zero/actions\`). The form needs \`method="post"\`. When several rows post one action, pass the submission only to the row it belongs to: \`formEcho(form, sub.echo("id") === props.id ? sub : undefined)\`.
      >
      > **A field that is not on the page can refuse a submit**: Then \`form.error()\` is set and \`formMessage(form, failed)\` returns \`failed\`, so the user gets an answer; the console names the field in development. What the server says about such a field becomes the message of the form. On the page means: bound with \`register()\`, \`errorProps()\` or \`labelProps()\`, or its \`error\` read through \`useField()\` or \`form.fields.x.error\`. Reading \`form.errors()\` does not count. A form that binds none of its fields is left alone.
      >
      > **File inputs are value-less**: \`register(field, { type: "file" })\` returns a bag WITHOUT \`value\` or \`checked\` — a file input can't be value-controlled (\`<input type="file" value=…>\` is rejected). Its \`onInput\` writes the input's \`FileList\` (\`target.files\`) to the field, so \`field.value()\` is \`FileList | null\` — read \`files?.[0]\` for a single file, or iterate for a \`multiple\` input. The value flows into \`values()\` / \`onSubmit\` like any field.
      >
      > **Dynamic fields need explicit \`registerField\` — no auto-registration**: \`@pyreon/form\` never lazily registers a field on first \`setFieldValue\` / \`register\` — that would silently drop data. Add a runtime field with \`form.registerField(name, initial?, validator?)\` (idempotent: re-registering keeps the current value, refreshes the validator) and remove it with \`form.unregisterField(name)\` (cleanly zeroes its \`isValid()\` / \`isDirty()\` contribution). Dynamic fields are runtime-typed — not part of the static \`TValues\` — so read them via \`getValues()[name]\` / \`fields[name]\`.
      >
      > **Focus-first-error is on by default**: On a failed \`handleSubmit\`, focus moves to the first errored field (declaration order) that was bound via \`register()\` — accessible error recovery. Opt out with \`focusOnError: false\`. A field never passed through \`register()\` has no known id and is skipped. \`form.focusFirstError()\` is exposed for custom submit flows; both are SSR-safe no-ops on the server.
      "
    `)
  })

  it('renders @pyreon/form to MCP api-reference entries — one per api[] item', () => {
    const record = renderApiReferenceEntries(formManifest)
    expect(Object.keys(record).length).toBe(14)
    expect(Object.keys(record)).toContain('form/useForm')
    expect(Object.keys(record)).toContain('form/useField')
    expect(Object.keys(record)).toContain('form/useFieldArray')
    expect(Object.keys(record)).toContain('form/useWatch')
    expect(Object.keys(record)).toContain('form/useFormState')
    expect(Object.keys(record)).toContain('form/FormProvider')
    expect(Object.keys(record)).toContain('form/useFormContext')

    const useForm = record['form/useForm']!
    expect(useForm.mistakes?.split('\n').length).toBe(7)
    expect(useForm.notes).toContain('validateOn')

    const useField = record['form/useField']!
    expect(useField.mistakes?.split('\n').length).toBe(3)
    expect(useField.notes).toContain('showError')

    const useFormContext = record['form/useFormContext']!
    expect(useFormContext.mistakes?.split('\n').length).toBe(2)
  })
})
