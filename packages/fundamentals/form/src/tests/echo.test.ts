/**
 * `formEcho(form, source)` (`@pyreon/form/echo`): a field takes the value
 * posted in a failed no-JS submission only when it is bound through the
 * binder. Which names are secret is the source's decision (zero's
 * `defineAction(…, { secrets })`, tested in zero's `form-echo.test.ts`): the
 * source answers nothing for such a field, and the binder names it.
 */
import { describe, expect, it, vi } from 'vitest'
import { useForm } from '../index'
import type { FormEchoSource } from '../echo'
import { formEcho } from '../echo'

const source = (posted: Record<string, string>) => {
  const echo = vi.fn((name: string) => posted[name])

  return { source: { echo } satisfies FormEchoSource, echo }
}

const make = () =>
  useForm({
    initialValues: { email: '', age: 0 as number | undefined, password: '', nick: '', agree: false },
    onSubmit: () => {},
  })

describe('formEcho', () => {
  it('names the fields it binds: a field that is not posted has nothing to echo', () => {
    const form = useForm({ initialValues: { email: '', age: 0, agree: false, cv: null }, onSubmit: () => {} })
    const echoed = formEcho(form, undefined)
    expect(echoed('email').name).toBe('email')
    expect(echoed('age', { type: 'number' }).name).toBe('age')
    expect(echoed('agree', { type: 'checkbox' }).name).toBe('agree')
    expect(echoed('cv', { type: 'file' }).name).toBe('cv')
    expect(form.register('email').name()).toBeUndefined()
  })

  it('fills only fields bound through the binder, once per field', () => {
    const { source: src, echo } = source({ email: 'ada@example.com', nick: 'n' })
    const form = make()
    const echoed = formEcho(form, src)
    const bag = echoed('email')
    expect(bag).toEqual({ ...form.register('email'), name: 'email' })
    expect(form.fields.email.value()).toBe('ada@example.com')
    expect(form.fields.email.dirty()).toBe(true)
    form.register('nick')
    expect(form.fields.nick.value()).toBe('')
    echoed('email')
    expect(echo).toHaveBeenCalledTimes(1)
  })

  it('names a field the source has no value for (a secret)', () => {
    const { source: src } = source({})
    const form = make()
    const bag = formEcho(form, src)('password')
    expect(bag.name).toBe('password')
    expect(form.fields.password.value()).toBe('')
    expect(form.fields.password.dirty()).toBe(false)
  })

  it('parses a number field, and an empty or invalid number is undefined', () => {
    const form = make()
    formEcho(form, source({ age: '42' }).source)('age', { type: 'number' })
    expect(form.fields.age.value()).toBe(42)
    for (const raw of ['', ' ', 'abc']) {
      const f = make()
      formEcho(f, source({ age: raw }).source)('age', { type: 'number' })
      expect(f.fields.age.value()).toBeUndefined()
    }
  })

  it('leaves the field alone when nothing was posted for it, or when no source is given', () => {
    const form = make()
    formEcho(form, source({}).source)('email')
    expect(form.fields.email.value()).toBe('')
    formEcho(form, undefined)('nick')
    expect(form.fields.nick.value()).toBe('')
  })

  it('names a checkbox and a file without asking for a value', () => {
    const { source: src, echo } = source({ agree: 'on', nick: 'n' })
    const form = make()
    const bag = formEcho(form, src)('agree', { type: 'checkbox' })
    expect(bag.name).toBe('agree')
    expect(bag.checked()).toBe(false)
    expect(echo).not.toHaveBeenCalled()
    // @ts-expect-error — a checkbox has no `value`
    expect(bag.value).toBeUndefined()
  })

  it('keeps an error that was put on the field before it was bound: it is about the posted value', () => {
    const form = useForm({ initialValues: { email: '' }, onSubmit: () => {} })
    form.setFieldError('email', 'Taken')
    formEcho(form, source({ email: 'ada@example.com' }).source)('email')
    expect(form.fields.email.value()).toBe('ada@example.com')
    expect(form.fields.email.error()).toBe('Taken')
    form.setFieldValue('email', 'new@example.com')
    expect(form.fields.email.error()).toBeUndefined()
  })

  it("a field bound with { type: 'password' } is never asked for", () => {
    const form = useForm({ initialValues: { tajne: '' }, onSubmit: () => {} })
    const echo = vi.fn(() => 'typed')
    const bag = formEcho(form, { echo })('tajne', { type: 'password' })
    expect(echo).not.toHaveBeenCalled()
    expect(form.fields.tajne.value()).toBe('')
    expect(bag.name).toBe('tajne')
    expect(bag).not.toHaveProperty('type')
  })
})
