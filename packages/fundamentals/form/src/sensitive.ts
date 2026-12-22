/**
 * `@pyreon/form/sensitive` — bind a secret (a password, a card number, a
 * one-time code) so the server never renders its value.
 *
 * Outside the main entry on purpose: an app without such a field pays nothing
 * for it.
 *
 * @example
 * import { registerSensitive } from '@pyreon/form/sensitive'
 *
 * <input {...form.register('email')} />
 * <input {...registerSensitive(form, 'password')} />
 */
import { isServer } from '@pyreon/reactivity'
import { echoedFields, sensitiveFields } from './sensitive-marks'
import type { FieldRegisterSensitiveProps, FormState } from './types'

export type { FieldRegisterSensitiveProps }

/** Options of {@link registerSensitive}. */
export interface SensitiveOptions {
  /** The input type. Default `'password'`; `'text'` for a secret shown as typed (a one-time code). */
  type?: 'password' | 'text' | undefined
}

/**
 * The props of a SENSITIVE field. In the browser it binds exactly like
 * `form.register(field)`. In server rendering the props carry NO `value`, so
 * no `value` attribute reaches the HTML whatever the field holds (an initial
 * value, a restored one). `formEcho` never echoes the field. No option turns
 * either off.
 */
export function registerSensitive<TValues extends Record<string, unknown>, K extends keyof TValues & string>(
  form: FormState<TValues>,
  field: K,
  options?: SensitiveOptions,
): FieldRegisterSensitiveProps<TValues[K]> {
  // `register` first: an undeclared field throws its actionable error.
  const { value, ...bound } = form.register(field)
  const state = form.fields[field]
  if (echoedFields.has(state)) {
    throw new Error(
      `[Pyreon] registerSensitive(form, "${field}"): the field was already bound through formEcho, so its posted value is in the page. Bind it only with registerSensitive (never through the formEcho binder).`,
    )
  }
  sensitiveFields.add(state)
  const type = options?.type ?? 'password'

  return isServer ? { ...bound, type } : { ...bound, type, value }
}
