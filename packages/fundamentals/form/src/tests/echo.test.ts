/**
 * `formEcho(form, source)` (`@pyreon/form/echo`): a field takes the value
 * posted in a failed no-JS submission only when it is bound through the
 * binder, and a secret never does. Each guard has its own test, which fails
 * when that guard alone is removed:
 *
 *  - formEcho never READS a field already bound with `registerSensitive`
 *    (bisect: drop the `sensitiveFields.has(state)` check in echo.ts);
 *  - `registerSensitive` refuses a field formEcho already read, so a misordered
 *    page fails loudly instead of rendering the secret into the hydration data
 *    (bisect: drop the `echoedFields.has(...)` throw in sensitive.ts);
 *  - the server never renders a sensitive field's value: `sensitive-ssr.test.tsx`.
 */
import { describe, expect, it, vi } from 'vitest'
import { useForm } from '../index'
import type { FormEchoSource } from '../echo'
import { formEcho } from '../echo'
import { registerSensitive } from '../sensitive'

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
  it('fills only fields bound through the binder, once per field', () => {
    const { source: src, echo } = source({ email: 'ada@example.com', nick: 'n' })
    const form = make()
    const echoed = formEcho(form, src)
    const bag = echoed('email')
    expect(bag).toBe(form.register('email'))
    expect(form.fields.email.value()).toBe('ada@example.com')
    expect(form.fields.email.dirty()).toBe(true)
    form.register('nick')
    expect(form.fields.nick.value()).toBe('')
    echoed('email')
    expect(echo).toHaveBeenCalledTimes(1)
  })

  it('never reads a field bound with registerSensitive', () => {
    const { source: src, echo } = source({ password: 'hunter2' })
    const form = make()
    registerSensitive(form, 'password')
    const echoed = formEcho(form, src)
    echoed('password')
    expect(echo).not.toHaveBeenCalled()
    expect(form.fields.password.value()).toBe('')
  })

  it('registerSensitive refuses a field formEcho already read', () => {
    const form = make()
    formEcho(form, source({ password: 'hunter2' }).source)('password')
    expect(() => registerSensitive(form, 'password')).toThrow(/\[Pyreon\] registerSensitive\(form, "password"\)/)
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

  it('types: the binder takes text and number options only', () => {
    const echoed = formEcho(make(), undefined)
    // @ts-expect-error — a checkbox is never echoed
    expect(() => echoed('agree', { type: 'checkbox' })).not.toThrow()
  })
})
