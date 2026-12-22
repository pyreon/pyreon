/**
 * `registerSensitive` (`@pyreon/form/sensitive`) in real Chromium: the
 * server-side guarantee (no `value` in server HTML) is covered by
 * `sensitive-ssr.test.tsx`; this file checks that in the browser the binding
 * still behaves like a text field — the input is a real password input, typing
 * reaches the field, a value set by the app reaches the input, and a native
 * form post carries it under its name. It also checks the dev warning fires
 * for a plain `register()` typed into a password input, and not for this one.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FormState } from '../index'
import { useForm } from '../index'
import { registerSensitive } from '../sensitive'

type Values = { email: string; password: string }

let dispose: (() => void) | undefined
let host: HTMLDivElement | undefined

afterEach(() => {
  dispose?.()
  host?.remove()
  dispose = undefined
  host = undefined
})

function render(sensitive: boolean): { form: FormState<Values>; el: HTMLFormElement } {
  let form: FormState<Values> | undefined
  function Login() {
    form = useForm<Values>({ initialValues: { email: '', password: '' }, onSubmit: () => {} })

    return (
      <form>
        <input {...form.register('email')} />
        {sensitive ? (
          <input {...registerSensitive(form, 'password')} />
        ) : (
          <input type="password" {...form.register('password')} />
        )}
      </form>
    )
  }
  host = document.body.appendChild(document.createElement('div'))
  dispose = mount(h(Login, null), host)

  return { form: form!, el: host.querySelector('form')! }
}

function typeInto(input: HTMLInputElement, text: string): void {
  input.focus()
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('registerSensitive in the browser', () => {
  it('is a real password input bound both ways, posted under its name', () => {
    const { form, el } = render(true)
    const input = el.querySelector<HTMLInputElement>('input[name="password"]')!
    expect(input.type).toBe('password')

    typeInto(input, 'hunter2')
    expect(form.fields.password.value()).toBe('hunter2')

    form.setFieldValue('password', 'changed')
    expect(input.value).toBe('changed')

    expect(new FormData(el).get('password')).toBe('changed')
  })

  it('a plain register() typed into a password input dev-warns once; the sensitive binding never does', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ours = () => warn.mock.calls.filter((c) => String(c[0]).includes('<input type="password">'))

    const plain = render(false)
    const plainInput = plain.el.querySelector<HTMLInputElement>('input[name="password"]')!
    typeInto(plainInput, 'a')
    typeInto(plainInput, 'ab')
    expect(ours()).toHaveLength(1)
    dispose?.()
    host?.remove()

    warn.mockClear()
    const marked = render(true)
    typeInto(marked.el.querySelector<HTMLInputElement>('input[name="password"]')!, 'a')
    expect(ours()).toHaveLength(0)
    warn.mockRestore()
  })
})
