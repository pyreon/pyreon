import { effect } from '@pyreon/reactivity'
import { describe, expect, it } from 'vitest'
import { useForm } from '../use-form'

/**
 * A validator or an effect may remove a field while the form walks its fields.
 * The walk goes on with the next field, and the removed one no longer counts.
 */
describe('a field that is removed while the form walks its fields', () => {
  function setup() {
    const validated: string[] = []
    const submitted: unknown[] = []
    const form = useForm<{ a: string; b: string; c: string }>({
      initialValues: { a: '1', b: '', c: '' },
      validators: {
        a: () => {
          validated.push('a')
          form.unregisterField('a')

          return undefined
        },
        b: (value) => {
          validated.push('b')

          return value ? undefined : 'b is required'
        },
        c: () => {
          validated.push('c')

          return undefined
        },
      },
      onSubmit: (values) => {
        submitted.push(values)
      },
    })

    return { form, validated, submitted }
  }

  it('validates the next field, and does not submit when that one is invalid', async () => {
    const { form, validated, submitted } = setup()

    await form.handleSubmit()
    expect(validated).toEqual(['a', 'b', 'c'])
    expect(form.errors()).toEqual({ b: 'b is required' })
    expect(submitted).toEqual([])

    form.setFieldValue('b', '2')
    await form.handleSubmit()
    expect(submitted).toEqual([{ b: '2', c: '' }])
  })

  it('trigger() does not count the removed field as invalid', async () => {
    const { form } = setup()
    form.setFieldValue('b', '2')
    expect(await form.trigger(['a', 'b'])).toBe(true)
    // Now the name is unknown.
    expect(await form.trigger(['a', 'b'])).toBe(false)
  })

  it('trigger() reports the next field when that one is invalid', async () => {
    const { form } = setup()
    expect(await form.trigger(['a', 'b'])).toBe(false)
    expect(form.errors()).toEqual({ b: 'b is required' })
  })

  it('clearErrors() clears every error when an effect removes a field', () => {
    const { form } = setup()
    form.setErrors({ a: 'x', b: 'x', c: 'x' })
    let hadError = false
    const { dispose } = effect(() => {
      const error = form.fields.a?.error()
      if (error) hadError = true
      else if (hadError) form.unregisterField('a')
    })

    form.clearErrors()
    expect(form.errors()).toEqual({})
    expect(Object.keys(form.fields)).toEqual(['b', 'c'])
    expect(form.isValid()).toBe(true)
    dispose()
  })
})
