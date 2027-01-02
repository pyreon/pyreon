/** `<Form>` and `<Submit>` follow a signal behind their props (`@pyreon/test-utils/follows`). */
import { h, mergeProps } from '@pyreon/core'
import type { Props } from '@pyreon/core'
import { follows, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import type { FormProps } from '../form-component'
import { Form, Submit, type SubmitProps, useForm } from '../index'

interface Values {
  email: string
}

/** A form with one field. Its state is new for every page. */
const Page = (props: Props) => {
  const form = useForm<Values>({ initialValues: { email: '' }, onSubmit: () => {} })

  return h(Form<Values>, mergeProps(props, { of: form }) as unknown as FormProps<Values>, h('input', { ...form.register('email') }), h(Submit, null))
}

it('Form', async () => {
  const found = await follows<FormProps<Values>>(Page, {
    class: ['login', 'login wide'],
    disabled: [false, true],
    readOnly: { values: [false, true], probe: (root) => root.querySelector('input')!.readOnly },
  })
  expect(summary(found)).toEqual([])
})

it('Submit', async () => {
  const found = await follows<SubmitProps>(Submit, { class: ['button', 'button wide'], children: { values: ['Send', 'Save'], optional: false } }, { around: (page) => h(Around, null, page) })
  expect(summary(found)).toEqual([])
})

const Around = (props: Props) => h(Form<Values>, { of: useForm<Values>({ initialValues: { email: '' }, onSubmit: () => {} }), children: props.children } as unknown as FormProps<Values>)
