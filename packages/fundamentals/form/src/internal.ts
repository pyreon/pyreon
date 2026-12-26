/**
 * `@pyreon/form/internal` — NOT public API.
 *
 * Test-reset helpers, and what `@pyreon/feature` asks of a form. Nothing here
 * carries a semver promise. See "What counts as public API" on the stability page.
 */
import { FORM_INTERNALS, type FormInternals } from './use-form'

export { _resetDevtools } from './devtools-registry'

/** Has something on the page been bound to this field of the form (`isOnPage` in `use-form.ts`)? */
export function _isOnPage(form: object, field: string): boolean {
  return (form as { [FORM_INTERNALS]: FormInternals })[FORM_INTERNALS].isOnPage(field)
}
