import { h, type VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { provideForm, useForm, useFormContext } from '../index'

test('provideForm in a component is what <FormProvider> is around one', () => {
  const Email = () => h('b', null, () => useFormContext<{ email: string }>().values().email)
  const Layout = (props: { children?: VNodeChild }) => {
    provideForm(useForm({ initialValues: { email: 'a@b.cz' }, onSubmit: () => {} }))

    return h('section', null, props.children)
  }
  const Outside = () => {
    expect(() => useFormContext()).toThrow('<FormProvider>')

    return null
  }
  const el = document.createElement('div')
  const unmount = mount(h('div', null, h(Layout, null, h(Email, null)), h(Outside, null)), el)
  expect(el.querySelector('b')!.textContent).toBe('a@b.cz')
  unmount()
})
