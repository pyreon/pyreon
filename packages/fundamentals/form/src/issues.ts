/**
 * `@pyreon/form/issues` — field issues from a server or a thrown error, on
 * the fields of a form.
 *
 * Outside the main entry on purpose: an app that only uses `useForm` +
 * `register` + `handleSubmit` pays nothing for the issue reader
 * (`fieldIssuesOf`), the routing or the form's message.
 *
 * @example
 * import { fieldIssues, formMessage } from '@pyreon/form/issues'
 *
 * const form = useForm({
 *   initialValues: { email: '', password: '' },
 *   issues: fieldIssues(),          // a thrown 422 ClientError → the fields (after carryFieldIssues())
 *   onSubmit: (values) => api.post('/login', { json: values }).json(),
 * })
 * // "Wrong email or password", or the text for a submit that broke:
 * // <p role="alert">{() => formMessage(form, 'Could not log in. Please try again.')}</p>
 */
import type { Signal } from '@pyreon/reactivity'
import { batch, signal } from '@pyreon/reactivity'
import type { FieldError, FieldIssue } from '@pyreon/validation'
import { FIELD_ISSUES, fieldIssuesOf } from '@pyreon/validation/issues'
import type { FormState } from './types'
import type { FormInternals } from './use-form'
import { FORM_INTERNALS, matchSchemaErrorForField, orphanSchemaErrorKeys } from './use-form'

export type { FieldIssue }

/** Options of {@link setIssues} and {@link fieldIssues}. */
export interface FieldIssuesOptions {
  /**
   * The text an issue shows as its field's error. Default: `issue.message`.
   * Translate with it: `(i) => (i.key ? t(i.key, i.params) : i.message)`.
   */
  formatIssue?: ((issue: FieldIssue) => string) | undefined
  /** Move focus to the first errored field. Default: the form's `focusOnError` (`true`). */
  focus?: boolean | undefined
}

function internalsOf(form: object): FormInternals {
  return (form as { [FORM_INTERNALS]: FormInternals })[FORM_INTERNALS]
}

/** The form's message signal, created on first use. It lives on the form, so the core can clear it. */
function formMessageOf(form: object): Signal<FieldError> {
  return (internalsOf(form).error ??= signal<FieldError>(undefined))
}

/**
 * Show a list of `FieldIssue`s on a form: REPLACES every field's error. Each
 * issue routes to the most specific field its `path` names (a dot-path leaf,
 * else the nearest object field — the same routing as schema errors); the
 * first issue per field wins. An issue that matches no field (`path: ''`, or a
 * name the form does not have) becomes {@link formMessage}.
 */
export function setIssues<TValues extends Record<string, unknown>>(
  form: FormState<TValues>,
  issues: readonly FieldIssue[],
  options?: FieldIssuesOptions,
): void {
  const format = options?.formatIssue
  const byPath = Object.create(null) as Record<string, FieldError>
  for (const issue of issues) {
    if (byPath[issue.path] === undefined) byPath[issue.path] = format ? format(issue) : issue.message
  }
  const names = new Set(Object.keys(form.fields))
  batch(() => {
    for (const name of names) {
      form.setFieldError(name as keyof TValues, matchSchemaErrorForField(byPath, name, names))
    }
    const orphans = orphanSchemaErrorKeys(byPath, names)
    formMessageOf(form).set(orphans.length > 0 ? byPath[orphans[0]!] : undefined)
  })
  if (options?.focus ?? internalsOf(form).focus) form.focusFirstError()
}

/**
 * The text to show for the whole form after a failed submit, or `undefined`:
 *
 * - what the server says about the input as a whole ("Wrong email or
 *   password"): the first issue {@link setIssues} could not put on a field,
 *   or put on a field that is not on the page; and the same of the form's own
 *   schema, for a rule without a path ("Passwords must match");
 * - else `failed`, when the submit itself broke (offline, a 500, a throw), or
 *   the schema refused a field that is not on the page.
 *
 * `failed` is required, so neither case leaves the visitor without an answer.
 * It is your text, or a function of `form.error()`: the raw error is
 * never shown on its own, because its message can hold internals. Reactive.
 * Cleared by the next submit and by `form.reset()` (unless `keepErrors`).
 *
 * @example
 * <p role="alert">{() => formMessage(form, 'Could not save. Please try again.')}</p>
 */
export function formMessage<TValues extends Record<string, unknown>>(
  form: FormState<TValues>,
  failed: string | ((error: unknown) => string),
): FieldError {
  const message = formMessageOf(form)()
  const error = form.error()
  if (message || (message === undefined && error === undefined)) return message

  return typeof failed === 'function' ? failed(error) : failed
}

/** Does `value` say about itself that it is a failed answer with field issues? */
function carriesIssues(value: unknown): boolean {
  return typeof (value as { [FIELD_ISSUES]?: unknown } | null | undefined)?.[FIELD_ISSUES] === 'function'
}

/**
 * The `issues` option of `useForm`: what `onSubmit` THROWS or RETURNS goes to
 * the fields when it is a failed answer with field issues (`fieldIssuesOf`
 * reads it), and the submit fails without an `error`: a `@pyreon/http`
 * `ClientError` for a 400 / 422 `{ issues }` body (after `carryFieldIssues()`
 * from `@pyreon/http/schema`), zero's `fail(422, …)` result.
 *
 * A failed answer whose issues cannot be read (`fail(409, { error })`, an empty
 * list, one over a bound) is an `error`, returned or thrown, so
 * {@link formMessage} has a text for it. Nothing else counts — a plain
 * `{ issues }` object, a zod error or a thrown `@pyreon/validate`
 * `ValidationError` (which may come from parsing RESPONSE data) stays a normal
 * result or an `error`.
 */
export function fieldIssues(
  options?: FieldIssuesOptions,
): <TValues extends Record<string, unknown>>(outcome: unknown, thrown: boolean, form: FormState<TValues> | undefined) => boolean {
  return (outcome, thrown, form) => {
    const issues = fieldIssuesOf(outcome)
    if (issues === undefined || form === undefined) {
      // A returned failure must not pass for a success: it fails like a thrown one.
      if (!thrown && carriesIssues(outcome)) throw outcome

      return false
    }
    setIssues(form, issues, options)

    return true
  }
}
