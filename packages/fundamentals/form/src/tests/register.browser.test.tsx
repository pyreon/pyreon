/**
 * `register()` in real Chromium: a password input bound both ways and posted
 * under the name written next to it, and the dev warning for a text input that replaces a
 * `Date` with a string (which a wrapper that converts the value never sees).
 */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FormState } from '../index'
import { useField, useForm } from '../index'

type Values = { password: string; born: Date }

let dispose: (() => void) | undefined
let host: HTMLDivElement | undefined

afterEach(() => {
  dispose?.()
  host?.remove()
  dispose = undefined
  host = undefined
  vi.restoreAllMocks()
})

function render(date: 'plain' | 'converted'): { form: FormState<Values>; input: (name: string) => HTMLInputElement } {
  let form: FormState<Values> | undefined
  function View() {
    form = useForm<Values>({ initialValues: { password: '', born: new Date(0) }, onSubmit: () => {} })
    const born = useField(form, 'born')
    const base = born.register() as unknown as Record<string, unknown>
    const own = {
      value: () => born.value().toISOString().slice(0, 10),
      onInput: (e: Event) => born.setValue(new Date((e.target as HTMLInputElement).value)),
    }

    return (
      <form method="post">
        <input type="password" {...form.register('password')} name="password" />
        <input type="date" {...base} {...(date === 'converted' ? own : {})} name="born" />
      </form>
    )
  }
  host = document.body.appendChild(document.createElement('div'))
  dispose = mount(h(View, null), host)

  return { form: form!, input: (name) => host!.querySelector<HTMLInputElement>(`input[name="${name}"]`)! }
}

function typeInto(input: HTMLInputElement, text: string): void {
  input.focus()
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('register() in the browser', () => {
  it('binds a password input both ways and posts it under its name', () => {
    const { form, input } = render('converted')
    typeInto(input('password'), 'hunter2')
    expect(form.fields.password.value()).toBe('hunter2')
    form.setFieldValue('password', 'changed')
    expect(input('password').value).toBe('changed')
    expect(new FormData(input('password').form!).get('password')).toBe('changed')
  })

  it('warns when typing replaces a Date with a string, and not when a wrapper converts it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ours = () => warn.mock.calls.filter((c) => String(c[0]).includes('register("born")'))

    const plain = render('plain')
    typeInto(plain.input('born'), '2026-01-31')
    await Promise.resolve()
    expect(ours()).toHaveLength(1)
    dispose?.()
    host?.remove()

    warn.mockClear()
    const converted = render('converted')
    expect(converted.input('born').value).toBe('1970-01-01')
    typeInto(converted.input('born'), '2026-01-31')
    await Promise.resolve()
    expect(ours()).toHaveLength(0)
    expect(converted.form.fields.born.value().toISOString()).toBe('2026-01-31T00:00:00.000Z')
  })
})

describe('a file input in the browser', () => {
  it.each(['a sign-out', 'reset()'])('%s takes the chosen file out of the input and out of a real post', async (how) => {
    let form!: FormState<{ doc: FileList | null }>
    function Upload() {
      form = useForm({ initialValues: { doc: null as FileList | null }, onSubmit: () => {} })

      return (
        <form method="post">
          <input type="file" {...form.register('doc', { type: 'file' })} name="doc" />
        </form>
      )
    }
    host = document.body.appendChild(document.createElement('div'))
    dispose = mount(h(Upload, null), host)
    const input = host.querySelector('input')!
    const posted = () => (new FormData(input.form!).get('doc') as File).name
    const choose = (name: string) => {
      const files = new DataTransfer()
      files.items.add(new File(['x'], name))
      input.files = files.files
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    choose('first.pdf')
    choose('passport.pdf')
    expect(form.values().doc?.[0]?.name).toBe('passport.pdf')
    expect(posted()).toBe('passport.pdf')
    const uploading = form.values().doc
    if (how === 'reset()') form.reset()
    else await resetScope('user', { tabs: false })
    expect(form.values().doc).toBeNull()
    expect(input.files).toHaveLength(0)
    // The app may still be sending it: `(values) => { form.reset(); return upload(values.doc) }`.
    expect(uploading?.[0]?.name).toBe('passport.pdf')
    expect(posted()).toBe('')
  })
})

describe('a sign-out and what the page shows', () => {
  it('takes back text the field was never told of, and a wrapper shows its value in its own way', async () => {
    const { input } = render('converted')
    expect(input('born').value).toBe('1970-01-01')
    // As when the browser brings a page back: no event.
    input('password').value = 'hunter2'
    input('born').value = '1990-05-05'
    await resetScope('user', { tabs: false })
    expect(input('password').value).toBe('')
    expect(input('born').value).toBe('1970-01-01')
  })
})
