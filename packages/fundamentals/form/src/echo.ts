/**
 * `@pyreon/form/echo` — keep what was typed after a failed form post made
 * without JavaScript.
 *
 * The server re-renders the page after a rejected no-JS post; without echo
 * every field comes back empty. `formEcho(form, source)` returns a binder that
 * works like `form.register`, and fills each field it binds with the value that
 * was posted for it. Bind every field of the form with it: it also writes the
 * field's `name`, without which nothing is posted. A field that is not bound
 * through it is never echoed.
 *
 * What may never come back is not this module's decision, except for a field
 * bound with `{ type: 'password' }`: the server drops the posted values of the
 * action's secrets, declared (`defineAction(handler, { secrets: ['tax_id'] })` in
 * zero) or named like one, before the page renders, and takes a value out of an
 * `<input type="password">`. Such a field is bound like the others and stays empty.
 *
 * Outside the main entry on purpose: an app without no-JS posts pays nothing.
 *
 * @example
 * import { formEcho } from '@pyreon/form/echo'
 *
 * const sub = useSubmission(action)   // zero: a FormEchoSource
 * const form = useForm({ initialValues: { email: '', password: '' }, onSubmit })
 * const echoed = formEcho(form, sub)
 *
 * <input {...echoed('email')} />
 * <input type="password" {...echoed('password')} />   // comes back empty
 */
import { untrack } from '@pyreon/reactivity'
import type {
  FieldRegisterCheckboxProps,
  FieldRegisterFileProps,
  FieldRegisterProps,
  FormState,
  RegisterOptions,
} from './types'

/**
 * Where posted values come from: `echo(name)` answers the string posted under
 * `name` in the failed submission being re-rendered, or `undefined`. zero's
 * `useSubmission(action)` is one; it records which names were read, so only
 * those reach the page's hydration data, and it answers `undefined` for a name
 * the action declared secret.
 */
export interface FormEchoSource {
  echo(name: string): string | undefined
}

/** What the binder returns: the bag of `form.register`, always with the field's name. */
type Named<TBag> = Omit<TBag, 'name'> & { name: string }

/** Binds a field like `form.register(field, options)`, filled with its posted value and always named. */
export interface FormEchoBinder<TValues extends Record<string, unknown>> {
  <K extends keyof TValues & string>(field: K, options: { type: 'checkbox' }): Named<FieldRegisterCheckboxProps>
  <K extends keyof TValues & string>(field: K, options: { type: 'file' }): Named<FieldRegisterFileProps>
  /** Never filled, whatever the field is called. */
  <K extends keyof TValues & string>(field: K, options: { type: 'password' }): Named<FieldRegisterProps<TValues[K]>>
  <K extends keyof TValues & string>(field: K, options?: RegisterOptions): Named<FieldRegisterProps<TValues[K]>>
}

/** A posted string as the value a `number` binding stores (`undefined` for an empty or invalid one). */
function postedNumber(posted: string): number | undefined {
  const num = posted.trim() === '' ? Number.NaN : Number(posted)

  return Number.isNaN(num) ? undefined : num
}

/**
 * A binder for the fields of a form that posts without JavaScript. A text-like
 * field (`<input>`, `<textarea>`, `<select>`; `type: 'number'` parses) takes
 * the value posted in a failed submission; it is read once per field, when the
 * field is first bound — on the server and again in the browser, so both render
 * the same value and hydration matches. A checkbox, a file,
 * a `type: 'password'` and a secret get their name only and come back as the
 * form starts them.
 */
export function formEcho<TValues extends Record<string, unknown>>(
  form: FormState<TValues>,
  source: FormEchoSource | undefined,
): FormEchoBinder<TValues> {
  const applied = new Set<string>()

  function bind<K extends keyof TValues & string>(field: K, options?: { type?: string | undefined }): unknown {
    const type = options?.type
    if (form.fields[field] !== undefined && !applied.has(field) && (type === undefined || type === 'number')) {
      applied.add(field)
      const posted = source?.echo(field)
      if (posted !== undefined) {
        // An error that is already there (`setIssues` before the field was
        // bound) is about this very value, so the value must not clear it.
        const error = untrack(() => form.fields[field].error())
        form.setFieldValue(field, (type === 'number' ? postedNumber(posted) : posted) as TValues[K])
        if (error) form.setFieldError(field, error)
      }
    }

    // A password is bound like any text; it is only never filled.
    return { ...form.register(field, type === 'password' ? undefined : (options as RegisterOptions)), name: field }
  }

  return bind as FormEchoBinder<TValues>
}
