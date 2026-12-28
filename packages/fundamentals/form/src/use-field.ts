import type { Computed, ReadonlySignal, Signal } from '@pyreon/reactivity'
import { computed } from '@pyreon/reactivity'
import { useFormContext } from './context'
import { isRealError } from './use-form'
import type {
  FieldErrorProps,
  FieldLabelProps,
  FieldRegisterCheckboxProps,
  FieldRegisterFileProps,
  FieldRegisterProps,
  RegisterOptions,
  FieldState,
  FormState,
  FieldError,
} from './types'

export interface UseFieldResult<T> {
  /** Current field value (reactive signal). */
  value: Signal<T>
  /** Field error message (read-only, reactive). Write it with `form.setFieldError`. */
  error: ReadonlySignal<FieldError>
  /** Whether the field has been touched (reactive signal). */
  touched: Signal<boolean>
  /** Whether the field value differs from initial (reactive signal). */
  dirty: Signal<boolean>
  /** Whether this field is disabled (reactive signal). */
  disabled: Signal<boolean>
  /** Whether this field is read-only (reactive signal). */
  readOnly: Signal<boolean>
  /** Set the field value. */
  setValue: (value: T) => void
  /** Mark the field as touched. */
  setTouched: () => void
  /** Reset the field to its initial value. */
  reset: () => void
  /**
   * Register props for input binding (includes disabled/readOnly).
   * For checkbox-typed fields use the `{ type: 'checkbox' }` overload —
   * returns `FieldRegisterCheckboxProps` (omits `value`, includes
   * `checked`) so the spread type-checks cleanly onto a checkbox input.
   */
  register: {
    (options: { type: 'checkbox' }): FieldRegisterCheckboxProps
    (options: { type: 'file' }): FieldRegisterFileProps
    (options?: RegisterOptions): FieldRegisterProps<T>
  }
  /** Whether the field has an error (computed). */
  hasError: Computed<boolean>
  /** Whether the field should show its error (touched + has error). */
  showError: Computed<boolean>
  /** Props for this field's error element — `id` matches the input's
   * `aria-describedby`, `role="alert"`. Spread: `<span {...field.errorProps()}>`. */
  errorProps: () => FieldErrorProps
  /** Props for this field's label element — `for` matches the input id.
   * Spread: `<label {...field.labelProps()}>`. */
  labelProps: () => FieldLabelProps
}

/**
 * Extract a single field's state from the nearest `<Form>` / `<FormProvider>` context.
 * No form prop needed — reads from context automatically.
 *
 * The context does not know the form's type, so `value()` is `unknown` unless
 * you name it (`useField<string>('email')`) or pass the form
 * (`useField(form, 'email')`). `register()` spreads onto an input either way.
 *
 * @example
 * ```tsx
 * function EmailInput() {
 *   const f = useField('email')
 *   return <>
 *     <input {...f.register()} />
 *     {f.showError() && <span>{f.error()}</span>}
 *   </>
 * }
 * ```
 */
export function useField<T = unknown>(name: string): UseFieldResult<T>
/**
 * Extract a single field's state from an explicit form instance.
 *
 * @example
 * ```tsx
 * function EmailField({ form }: { form: FormState<{ email: string }> }) {
 *   const field = useField(form, 'email')
 *   return <input {...field.register()} />
 * }
 * ```
 */
export function useField<TValues extends Record<string, unknown>, K extends keyof TValues & string>(
  form: FormState<TValues>,
  name: K,
): UseFieldResult<TValues[K]>
export function useField(
  formOrName: FormState<Record<string, unknown>> | string,
  maybeName?: string,
): UseFieldResult<unknown> {
  let form: FormState<Record<string, unknown>>
  let name: string

  if (typeof formOrName === 'string') {
    // Context mode — read form from nearest FormProvider
    form = useFormContext()
    name = formOrName
  } else {
    // Explicit mode — form passed directly
    form = formOrName
    name = maybeName!
  }

  const fieldState: FieldState<unknown> = form.fields[name]!

  if (!fieldState) {
    throw new Error(
      `[Pyreon] useField("${name}"): field "${name}" not found. ` +
        `Available fields: ${Object.keys(form.fields).join(', ')}. ` +
        `Declare "${name}" in useForm({ initialValues: { "${name}": … } }) — ` +
        `@pyreon/form does not auto-register fields on first use.`,
    )
  }

  // NOT gated with `{ equals }`, despite looking like the ideal candidate (a
  // boolean over a churning string). Measured: `form.validate()` CLEARS the
  // error before re-setting it, so the boolean genuinely flips true→false→true
  // per validation — 8 notifications over 4 attempts either way. There is
  // nothing for an equality gate to suppress here.
  // `''` is a VALID result (see isRealError) — it must not light up the error UI.
  const hasError = computed(() => isRealError(fieldState.error()))
  const showError = computed(() => fieldState.touched() && hasError())

  return {
    value: fieldState.value,
    error: fieldState.error,
    touched: fieldState.touched,
    dirty: fieldState.dirty,
    disabled: fieldState.disabled,
    readOnly: fieldState.readOnly,
    setValue: fieldState.setValue,
    setTouched: fieldState.setTouched,
    reset: fieldState.reset,
    // Delegate the runtime to `form.register(name, ...)` and let the
    // typed wrapper pick the right overload. The narrow `unknown` cast
    // is needed because TS can't prove the union narrowing through a
    // function-typed delegation otherwise.
    register: ((opts?: RegisterOptions | { type: 'checkbox' | 'file' }) =>
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      (form.register as (f: string, o?: unknown) => unknown)(name, opts)) as UseFieldResult<unknown>['register'],
    hasError,
    showError,
    errorProps: () => form.errorProps(name),
    labelProps: () => form.labelProps(name),
  }
}
