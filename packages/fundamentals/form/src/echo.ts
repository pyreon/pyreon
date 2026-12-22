/**
 * `@pyreon/form/echo` — keep what was typed after a failed form post made
 * without JavaScript.
 *
 * The server re-renders the page after a rejected no-JS post; without echo
 * every field comes back empty. `formEcho(form, source)` returns a binder that
 * works like `form.register`, and fills each field it binds with the value that
 * was posted for it. Only fields bound through the binder are echoed: zero
 * configuration means zero echo. A field bound with `registerSensitive` is
 * never echoed.
 *
 * Outside the main entry on purpose: an app without no-JS posts pays nothing.
 *
 * @example
 * import { formEcho } from '@pyreon/form/echo'
 * import { registerSensitive } from '@pyreon/form/sensitive'
 *
 * const sub = useSubmission(action)   // zero: a FormEchoSource
 * const form = useForm({ initialValues: { email: '', password: '' }, onSubmit })
 * const echoed = formEcho(form, sub)
 *
 * <input {...echoed('email')} />
 * <input {...registerSensitive(form, 'password')} />   // never echoed
 */
import { echoedFields, sensitiveFields } from './sensitive-marks'
import type { FieldRegisterProps, FormState, RegisterOptions } from './types'

/**
 * Where posted values come from: `echo(name)` answers the string posted under
 * `name` in the failed submission being re-rendered, or `undefined`. zero's
 * `useSubmission(action)` is one; it records which names were read, so only
 * those reach the page's hydration data.
 */
export interface FormEchoSource {
  echo(name: string): string | undefined
}

/** Binds a field like `form.register(field, options)`, filled with its posted value. */
export type FormEchoBinder<TValues extends Record<string, unknown>> = <K extends keyof TValues & string>(
  field: K,
  options?: RegisterOptions,
) => FieldRegisterProps<TValues[K]>

/** A posted string as the value a `number` binding stores (`undefined` for an empty or invalid one). */
function postedNumber(posted: string): number | undefined {
  const num = posted.trim() === '' ? Number.NaN : Number(posted)

  return Number.isNaN(num) ? undefined : num
}

/**
 * A binder for text-like fields (`<input>`, `<textarea>`, `<select>`; `type:
 * 'number'` parses) that echoes the value posted in a failed submission. The
 * value is read once per field, when the field is first bound — on the server
 * and again in the browser, so both render the same value and hydration
 * matches. A field already bound with `registerSensitive` is never read from
 * the source. Checkboxes and files are not echoed: the binder only takes the
 * text and number options.
 */
export function formEcho<TValues extends Record<string, unknown>>(
  form: FormState<TValues>,
  source: FormEchoSource | undefined,
): FormEchoBinder<TValues> {
  const applied = new Set<string>()

  return (field, options) => {
    const state = form.fields[field]
    const type = (options as { type?: string } | undefined)?.type
    // Text and number bindings only, even when a checkbox / file option is forced past the type.
    if (state !== undefined && !applied.has(field) && (type === undefined || type === 'number')) {
      applied.add(field)
      const posted = sensitiveFields.has(state) ? undefined : source?.echo(field)
      if (posted !== undefined) {
        echoedFields.add(state)
        form.setFieldValue(field, (type === 'number' ? postedNumber(posted) : posted) as TValues[typeof field])
      }
    }

    return form.register(field, options)
  }
}
