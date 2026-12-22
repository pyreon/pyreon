/**
 * `@pyreon/form/issues` — field issues from a server or a thrown error, on
 * the fields of a form.
 *
 * Outside the main entry on purpose: an app that only uses `useForm` +
 * `register` + `handleSubmit` pays nothing for the issue reader
 * (`fieldIssuesOf`), the routing or the form-level error.
 *
 * @example
 * import { fieldIssues, formError } from '@pyreon/form/issues'
 *
 * const form = useForm({
 *   initialValues: { email: '', password: '' },
 *   issues: fieldIssues(),          // a thrown 422 / ValidationError → the fields
 *   onSubmit: (values) => api.post('/login', { json: values }).json(),
 * })
 * // <p>{() => formError(form)}</p>  — "Wrong email or password"
 */
import type { Signal } from '@pyreon/reactivity'
import { batch, signal } from '@pyreon/reactivity'
import type { FieldError, FieldIssue } from '@pyreon/validation'
import { FIELD_ISSUES, fieldIssuesOf } from '@pyreon/validation/issues'
import type { FormState } from './types'
import { matchSchemaErrorForField, orphanSchemaErrorKeys } from './use-form'

export type { FieldIssue }

/** Options of {@link setIssues} and {@link fieldIssues}. */
export interface FieldIssuesOptions {
  /**
   * The text an issue shows as its field's error. Default: `issue.message`.
   * Translate with it: `(i) => (i.key ? t(i.key, i.params) : i.message)`.
   */
  formatIssue?: ((issue: FieldIssue) => string) | undefined
  /** Move focus to the first errored field. Default `true`. */
  focus?: boolean | undefined
}

/** The form-level error of a form, with the submit it belongs to. */
interface FormLevelError {
  readonly submit: number
  readonly text: FieldError
}

// One slot per form, keyed weakly by the form object: a form that is gone
// leaves no entry (nothing to evict, no cleanup contract to keep).
const formErrors = new WeakMap<object, Signal<FormLevelError | undefined>>()

function slotOf(form: object): Signal<FormLevelError | undefined> {
  let slot = formErrors.get(form)
  if (slot === undefined) {
    slot = signal<FormLevelError | undefined>(undefined)
    formErrors.set(form, slot)
  }

  return slot
}

/**
 * Show a list of `FieldIssue`s on a form: REPLACES every field's error. Each
 * issue routes to the most specific field its `path` names (a dot-path leaf,
 * else the nearest object field — the same routing as schema errors); the
 * first issue per field wins. An issue that matches no field (`path: ''`, or a
 * name the form does not have) becomes {@link formError}.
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
    slotOf(form).set(
      orphans.length > 0 ? { submit: form.submitCount.peek(), text: byPath[orphans[0]!] } : undefined,
    )
  })
  if (options?.focus !== false) form.focusFirstError()
}

/**
 * The form-level error: the text of the first issue {@link setIssues} could not
 * put on a field ("Wrong email or password"). Reactive. Cleared by the next
 * submit and by `setIssues(form, [])`.
 */
export function formError<TValues extends Record<string, unknown>>(form: FormState<TValues>): FieldError {
  const current = slotOf(form)()

  return current !== undefined && current.submit === form.submitCount() ? current.text : undefined
}

/** Does `value` implement the field-issue protocol (an explicit carrier)? */
function isIssueCarrier(value: unknown): boolean {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as Record<symbol, unknown>)[FIELD_ISSUES] === 'function'
  )
}

/**
 * The `issues` option of `useForm`: what `onSubmit` THROWS or RETURNS goes to
 * the fields when it carries field issues, and the submit fails without a
 * `submitError`.
 *
 *  - Thrown: anything `fieldIssuesOf` recognises — a `@pyreon/http`
 *    `ClientError` with a 4xx `{ issues }` body, a `@pyreon/validate`
 *    `ValidationError`, a zod error, a plain `{ issues }`.
 *  - Returned: only a value implementing the field-issue protocol (zero's
 *    `fail(422, …)` result), so a successful result that merely has an
 *    `issues` field (a list of tickets) is never mistaken for a failure.
 */
export function fieldIssues(
  options?: FieldIssuesOptions,
): <TValues extends Record<string, unknown>>(outcome: unknown, thrown: boolean, form: FormState<TValues>) => boolean {
  return (outcome, thrown, form) => {
    const issues = thrown || isIssueCarrier(outcome) ? fieldIssuesOf(outcome) : undefined
    if (issues === undefined) return false
    setIssues(form, issues, options)

    return true
  }
}
