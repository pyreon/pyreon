/** Compile-time tests: the values of a form can be an `interface`. */
import { describe, expect, expectTypeOf, it } from 'vitest'
import { useForm } from '../use-form'
import type { FormState, UseFormOptions } from '../types'

interface Login {
  email: string
  remember: boolean
}

describe('the values of a form as an interface', () => {
  it('are taken by useForm, and the fields keep their types', () => {
    const form = (): FormState<Login> =>
      useForm<Login>({
        initialValues: { email: '', remember: false },
        validators: { email: (value, values) => (values.remember && value === '' ? 'Required' : undefined) },
        onSubmit: (values) => {
          expectTypeOf(values).toEqualTypeOf<Login>()
        },
      })

    expect(typeof form).toBe('function')
    expectTypeOf<ReturnType<FormState<Login>['values']>>().toEqualTypeOf<Login>()
  })

  it('refuse a wrong start value, an unknown field and a value that is no object', () => {
    type Start = UseFormOptions<Login>['initialValues']

    expectTypeOf<{ email: string; remember: boolean }>().toExtend<Start>()
    expectTypeOf<{ email: number; remember: boolean }>().not.toExtend<Start>()
    // @ts-expect-error no field `name`
    void ((form: FormState<Login>) => form.setFieldValue('name', 'x'))
    // @ts-expect-error a text is no set of values
    void (() => useForm<string>({ initialValues: 'x', onSubmit: () => {} }))
  })
})
