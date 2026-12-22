/**
 * `useForm({ echo })` + `register(name, { echo: true })`: a field takes the
 * value posted in a failed no-JS submission only when it is registered as
 * echoable, and a password or sensitive field never asks for one — whatever
 * the options say (the runtime ignores a forced `echo: true` on them too).
 *
 * Bisect: remove `!sensitive &&` from the `echo` condition in register() and
 * the "never asks for a secret" case fails (the source is called for
 * `password` and `pin`).
 */
import { describe, expect, it, vi } from 'vitest'
import type { FormEchoSource } from '../index'
import { useForm } from '../index'

const source = (posted: Record<string, string>) => {
  const echo = vi.fn((name: string) => posted[name])
  return { source: { echo } satisfies FormEchoSource, echo }
}

const make = (echo: FormEchoSource | undefined) =>
  useForm({
    initialValues: { email: '', age: 0 as number | undefined, password: '', pin: '', nick: '', agree: false },
    echo,
    onSubmit: () => {},
  })

describe('echo', () => {
  it('fills only fields registered with echo: true', () => {
    const { source: src } = source({ email: 'ada@example.com', nick: 'n' })
    const form = make(src)
    form.register('email', { echo: true })
    form.register('nick')
    expect(form.fields.email.value()).toBe('ada@example.com')
    expect(form.fields.email.dirty()).toBe(true)
    expect(form.fields.nick.value()).toBe('')
  })

  it('never asks for a password or sensitive field, even when forced', () => {
    const { source: src, echo } = source({ password: 'hunter2', pin: '1234', agree: 'on' })
    // A forced option (through an untyped object) is ignored for a secret or a checkbox.
    const forced = (o: object) => o as never
    const form = make(src)
    form.register('password', forced({ type: 'password', echo: true }))
    form.register('pin', forced({ sensitive: true, echo: true }))
    form.register('agree', forced({ type: 'checkbox', echo: true }))
    expect(echo).not.toHaveBeenCalled()
    expect(form.fields.password.value()).toBe('')
    expect(form.fields.pin.value()).toBe('')
    expect(form.fields.agree.value()).toBe(false)
  })

  it('parses a number field, and an empty or invalid number is undefined', () => {
    expect((() => {
      const form = make(source({ age: '42' }).source)
      form.register('age', { type: 'number', echo: true })
      return form.fields.age.value()
    })()).toBe(42)
    for (const raw of ['', ' ', 'abc']) {
      const form = make(source({ age: raw }).source)
      form.register('age', { type: 'number', echo: true })
      expect(form.fields.age.value()).toBeUndefined()
    }
  })

  it('leaves the field alone when nothing was posted for it, or when no source is given', () => {
    const form = make(source({}).source)
    form.register('email', { echo: true })
    expect(form.fields.email.value()).toBe('')
    const plain = make(undefined)
    plain.register('email', { echo: true })
    expect(plain.fields.email.value()).toBe('')
  })

  it('types: echo is not an option of a secret', () => {
    const form = make(undefined)
    // @ts-expect-error — a password is never echoed
    expect(() => form.register('password', { type: 'password', echo: true })).not.toThrow()
    // @ts-expect-error — a sensitive field is never echoed
    expect(() => form.register('pin', { sensitive: true, echo: true })).not.toThrow()
  })
})
