import { name as __pkgName, version as __pkgVersion } from '../package.json' with { type: 'json' }
import { registerSingleton } from '@pyreon/reactivity'

// Singleton sentinel — fail-loud detection of duplicate @pyreon/form
// instances in the same heap. See @pyreon/reactivity/singleton-sentinel for
// full rationale. Hardcoded version is acceptable here — it's a diagnostic
// aid, not a load-bearing identity check.
registerSingleton(__pkgName, __pkgVersion, import.meta.url)

export { FormProvider, useFormContext } from './context'
export type { FormProps, SubmitProps } from './form-component'
export { Form, Submit } from './form-component'
export { flattenValues, nestValues } from './path'
export type {
  Accessor,
  FieldError,
  FieldIssue,
  FieldNames,
  FieldRegisterCheckboxProps,
  FieldRegisterFileProps,
  FieldRegisterProps,
  FieldRegisterSensitiveProps,
  FormEchoSource,
  FieldState,
  FieldValue,
  FormState,
  FormValues,
  NestValues,
  RegisterOptions,
  SchemaValidateFn,
  SensitiveRegisterOptions,
  SubmitOptions,
  UseFormOptions,
  ValidateFn,
} from './types'
export type { UseFieldResult } from './use-field'
export { useField } from './use-field'
export type { FieldArrayItem, UseFieldArrayResult } from './use-field-array'
export { useFieldArray } from './use-field-array'
export { useForm } from './use-form'
export type { FormStateSummary } from './use-form-state'
export { useFormState } from './use-form-state'
export { useWatch } from './use-watch'
