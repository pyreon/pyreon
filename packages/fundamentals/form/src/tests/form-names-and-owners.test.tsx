/**
 * Two contracts that only show through mounted components:
 *  - a field's `error` / `hasError` / `showError` belong to no component, so
 *    they keep working after the first one that read them unmounts;
 *  - `register()` names an element only below `<Form of={form}>` (`method="post"`);
 *    in any other form the app writes the `name` itself.
 */
import { h, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
import type { FormState } from '../index'
import { Form, FormProvider, useField, useForm } from '../index'

type Values = { email: string; password: string; ok: boolean; avatar: FileList | null }

let dispose: (() => void) | undefined
let host: HTMLDivElement

afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.innerHTML = ''
})

function render(view: () => unknown): HTMLDivElement {
  host = document.body.appendChild(document.createElement('div'))
  dispose = mount(h(view as never, null), host)

  return host
}

const makeForm = () =>
  useForm<Values>({ initialValues: { email: '', password: '', ok: false, avatar: null }, onSubmit: () => {} })

function Fields(props: { form: FormState<Values> }) {
  const form = props.form

  return (
    <>
      <input class="email" {...form.register('email')} />
      <input class="password" type="password" {...form.register('password')} />
      <input class="ok" type="checkbox" {...form.register('ok', { type: 'checkbox' })} />
      <input class="avatar" type="file" {...form.register('avatar', { type: 'file' })} />
    </>
  )
}

const names = () => [...host.querySelectorAll('input')].map((el) => el.getAttribute('name'))

describe('a field error belongs to no component', () => {
  it('stays live after the child that read it first unmounts', () => {
    const open = signal(true)
    let form!: FormState<Values>
    function Child() {
      const field = useField(form, 'email')

      return (
        <p>
          {() => `${field.error() ?? 'none'}|${field.hasError()}|${field.showError()}`}
        </p>
      )
    }
    render(() => {
      form = makeForm()

      return <Show when={() => open()}>{() => <Child />}</Show>
    })
    const text = () => host.querySelector('p')?.textContent
    // Touch first: it runs the (empty) blur validation, which clears the error.
    form.fields.email.setTouched()
    form.setFieldError('email', 'Required')
    expect(text()).toBe('Required|true|true')

    open.set(false)
    expect(text()).toBeUndefined()
    form.setFieldError('email', undefined)
    open.set(true)
    expect(form.errors()).toEqual({})
    expect(text()).toBe('none|false|false')
    form.setFieldError('email', 'Taken')
    expect(text()).toBe('Taken|true|true')
  })

  it('register() bindings stay live too: they are cached for the next component', () => {
    const open = signal(true)
    let form!: FormState<Values>
    render(() => {
      form = makeForm()

      return <Show when={() => open()}>{() => <Fields form={form} />}</Show>
    })
    const input = (kind: string) => host.querySelector<HTMLInputElement>(`.${kind}`)!
    open.set(false)
    open.set(true)
    form.setFieldValue('ok', true)
    form.setFieldValue('email', 'a@b.c')
    form.setFieldError('email', 'Taken')
    form.fields.password.disabled.set(true)
    form.fields.email.readOnly.set(true)
    expect(input('ok').checked).toBe(true)
    expect(input('email').value).toBe('a@b.c')
    expect(input('email').getAttribute('aria-invalid')).toBe('true')
    expect(input('email').getAttribute('aria-describedby')).toBe(form.errorProps('email').id)
    expect(input('email').readOnly).toBe(true)
    expect(input('password').disabled).toBe(true)
  })

  it('is one stable function per field', () => {
    render(() => {
      const form = makeForm()
      expect(form.fields.email.error).toBe(form.fields.email.error)

      return null
    })
  })
})

describe('register() names a field only where the form posts', () => {
  it('<Form of> renders method="post", and every kind of field below it has its name', () => {
    render(() => {
      const form = makeForm()

      return (
        <Form of={form}>
          <Fields form={form} />
        </Form>
      )
    })
    expect(host.querySelector('form')!.getAttribute('method')).toBe('post')
    expect(names()).toEqual(['email', 'password', 'ok', 'avatar'])
  })

  it('adds no name in a plain <form>, below a FormProvider, or below another form\'s <Form of>', () => {
    const cases = [
      (form: FormState<Values>) => (
        <form>
          <Fields form={form} />
        </form>
      ),
      (form: FormState<Values>) => (
        <FormProvider form={form}>
          <form>
            <Fields form={form} />
          </form>
        </FormProvider>
      ),
      (form: FormState<Values>) => (
        <Form of={makeForm()}>
          <Fields form={form} />
        </Form>
      ),
    ]
    for (const view of cases) {
      render(() => view(makeForm()))
      expect(names()).toEqual([null, null, null, null])
      dispose?.()
      dispose = undefined
      host.remove()
    }
  })

  it('<Form of> names inputs written inline in the component that renders it: the element reads the context', () => {
    render(() => {
      const form = makeForm()

      return (
        <Form of={form}>
          <input {...form.register('email')} />
          <textarea {...form.register('password')} />
        </Form>
      )
    })
    expect([...host.querySelectorAll('[name]')].map((el) => el.getAttribute('name'))).toEqual(['email', 'password'])
  })

  it('one cached bag serves both places, and a name written after the spread wins', () => {
    render(() => {
      const form = makeForm()

      return (
        <>
          <form method="post">
            <input {...form.register('email')} name="own" />
          </form>
          <Form of={form}>
            <Fields form={form} />
          </Form>
          <form>
            <Fields form={form} />
          </form>
        </>
      )
    })
    expect(names()).toEqual(['own', 'email', 'password', 'ok', 'avatar', null, null, null, null])
  })

  it('a name before the spread is a type error, not a lost name', () => {
    const view = (form: FormState<Values>) => (
      // @ts-expect-error — 'name' is specified more than once, so this usage will be overwritten
      <input name="own" {...form.register('email')} />
    )
    expect(typeof view).toBe('function')
  })
})
