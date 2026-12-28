/**
 * An error set from outside the form's own validators (`setIssues`,
 * `setFieldError`, `setErrors`, an upload adapter) stays until the field's
 * value changes, the next submit or a reset. Leaving the field used to clear
 * it: blur validates, and the validators knew nothing about it.
 *
 * And a submit that a reset overtook shows nothing on the form.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FormState, UseFormOptions } from '../index'
import { useForm } from '../index'
import { fieldIssues, formMessage, setIssues } from '../issues'

type Values = { email: string; password: string }
const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

const make = (options: Partial<UseFormOptions<Values>> = {}) =>
  useForm<Values>({ initialValues: { email: 'a@b.c', password: 'x' }, onSubmit: () => {}, ...options })

const errors = (form: FormState<Values>) => [form.fields.email.error(), form.fields.password.error()]
const carrierOf = (list: unknown) => ({ [Symbol.for('pyreon.fieldIssues')]: () => list })

const SETTERS: [string, (form: FormState<Values>) => void][] = [
  ['setIssues', (form) => setIssues(form, [{ path: 'email', message: 'Taken' }, { path: 'password', message: 'Leaked' }])],
  ['setErrors', (form) => form.setErrors({ email: 'Taken', password: 'Leaked' })],
  ['setFieldError', (form) => (['email', 'password'] as const).forEach((name, i) => form.setFieldError(name, ['Taken', 'Leaked'][i]))],
]

const FORMS: [string, Partial<UseFormOptions<Values>>][] = [
  ['no validators', {}],
  ['validators that pass', { validators: { email: () => undefined, password: async () => undefined } }],
  ['a validator that fails', { validators: { email: () => 'Own', password: () => 'Own' } }],
  ['a schema that passes', { schema: () => ({}) }],
  ['a schema that throws nothing and finds something', { schema: () => ({ email: 'Own', password: 'Own' }) }],
  ['a debounced validator', { debounceMs: 1, validators: { email: () => undefined, password: () => undefined } }],
]

describe('an error from outside', () => {
  const cases = SETTERS.flatMap(([setter, set]) => FORMS.map(([name, options]) => [setter, name, set, options] as const))
  it.each(cases)('%s, %s: survives leaving the field, goes with the value', async (_setter, _name, set, options) => {
    const form = make(options)
    set(form)
    form.fields.email.setTouched()
    form.fields.password.setTouched()
    await settle()
    expect(errors(form)).toEqual(['Taken', 'Leaked'])
    // The same value again is no change.
    form.setFieldValue('email', 'a@b.c')
    expect(errors(form)).toEqual(['Taken', 'Leaked'])
    form.setFieldValue('email', 'new@b.c')
    expect(errors(form)).toEqual([undefined, 'Leaked'])
    expect(form.isValid()).toBe(false)
  })

  it.each<[string, (form: FormState<Values>) => unknown]>([
    ['the next submit', (form) => form.handleSubmit()],
    ['validate()', (form) => form.validate()],
    ['trigger(field)', (form) => form.trigger(['email', 'password'])],
    ['reset()', (form) => form.reset()],
    ['reset(values)', (form) => form.reset({ email: 'saved', password: 'y' })],
    ['clearErrors()', (form) => form.clearErrors()],
    ['setIssues(form, [])', (form) => setIssues(form, [])],
    ['setFieldError(field, undefined)', (form) => (['email', 'password'] as const).forEach((name) => form.setFieldError(name, undefined))],
  ])('goes on %s, and blur validates again', async (_name, clear) => {
    const form = make({ validators: { email: (value) => (value === '' ? 'Required' : undefined) } })
    form.setErrors({ email: 'Taken', password: 'Leaked' })
    await clear(form)
    expect(errors(form)).toEqual([undefined, undefined])
    form.fields.email.value.set('')
    form.fields.email.setTouched()
    await settle()
    expect(form.fields.email.error()).toBe('Required')
  })

  it('is kept by reset({ keepErrors }) and resetField({ keepError }) as what it is', async () => {
    const form = make()
    form.setErrors({ email: 'Taken', password: 'Leaked' })
    form.reset(undefined, { keepErrors: true })
    form.resetField('password', { keepError: true })
    form.fields.email.setTouched()
    form.fields.password.setTouched()
    await settle()
    expect(errors(form)).toEqual(['Taken', 'Leaked'])
  })

  it('is not overwritten by a validation that was already running', async () => {
    let finish = (_error: string | undefined) => {}
    const form = make({ validators: { email: () => new Promise((resolve) => (finish = resolve)) } })
    form.fields.email.setTouched()
    form.setFieldError('email', 'Taken')
    finish(undefined)
    await settle()
    expect(form.fields.email.error()).toBe('Taken')
  })

  it('a field registered again starts without it', async () => {
    const form = make()
    form.setFieldError('email', 'Taken')
    form.unregisterField('email')
    form.registerField('email', '', () => 'Own')
    form.fields.email.setTouched()
    await settle()
    expect(form.fields.email.error()).toBe('Own')
  })

  it('in the page: setIssues moves the focus away from the second field, whose error stays', async () => {
    let form!: FormState<Values>
    const Page = () => {
      form = make({ issues: fieldIssues(), onSubmit: () => carrierOf([{ path: 'email', message: 'Taken' }, { path: 'password', message: 'Leaked' }]) })

      return h('form', null, h('input', { ...form.register('email'), name: 'email' }), h('input', { ...form.register('password'), name: 'password' }))
    }
    const container = document.body.appendChild(document.createElement('div'))
    const unmount = mount(h(Page, null), container)
    container.querySelector<HTMLInputElement>('[name=password]')!.focus()
    await form.handleSubmit()
    expect(document.activeElement).toBe(container.querySelector('[name=email]'))
    await settle()
    expect(errors(form)).toEqual(['Taken', 'Leaked'])
    unmount()
    container.remove()
  })
})

describe('a returned failure without readable issues', () => {
  const issue = { path: 'email', message: 'x' }
  it.each([
    ['none (fail(409, { error }))', undefined],
    ['an empty list', []],
    ['more than 1,000', Array.from({ length: 1001 }, () => issue)],
    ['a message over 2,000 characters', [{ path: 'email', message: 'x'.repeat(2001) }]],
  ])('fails like a thrown one: %s', async (_name, list) => {
    const failure = carrierOf(list)
    for (const onSubmit of [() => failure, () => Promise.reject(failure)]) {
      const form = make({ issues: fieldIssues(), onSubmit })
      await form.handleSubmit()
      expect(form.isSubmitSuccessful()).toBe(false)
      expect(form.error()).toBe(failure)
      expect(formMessage(form, 'Could not save')).toBe('Could not save')
      await expect(form.handleSubmit({ rethrow: true })).rejects.toBe(failure)
    }
  })
})

describe('a submit that a reset overtook', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** A form whose submits wait for `answers[n]`. */
  function slow() {
    const answers: { resolve: (value?: unknown) => void; reject: (error: unknown) => void }[] = []
    const form = make({ issues: fieldIssues(), onSubmit: () => new Promise((resolve, reject) => answers.push({ resolve, reject })) })

    return { form, answers }
  }

  it.each(['resolve', 'reject'] as const)('its failure (%s) is not shown on the new form, only logged', async (how) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { form, answers } = slow()
    const submit = form.handleSubmit()
    await settle()
    expect(form.pending()).toBe(true)
    form.reset()
    expect(form.pending()).toBe(false)
    answers[0]![how](carrierOf([{ path: 'email', message: 'Taken' }, { path: '', message: 'Whole form' }]))
    await submit
    expect(errors(form)).toEqual([undefined, undefined])
    expect(formMessage(form, 'Could not save')).toBeUndefined()
    expect(form.error()).toBeUndefined()
    expect(warn.mock.calls.flat().some((m) => String(m).includes('failed after form.reset()'))).toBe(true)
  })

  it('the next submit runs on its own, and the old one does not end it', async () => {
    const { form, answers } = slow()
    const first = form.handleSubmit()
    await settle()
    form.reset()
    const second = form.handleSubmit()
    await settle()
    expect(answers).toHaveLength(2)
    answers[0]!.resolve()
    await first
    expect(form.pending()).toBe(true)
    // Still guarded against a double submit.
    void form.handleSubmit()
    await settle()
    expect(answers).toHaveLength(2)
    answers[1]!.resolve(carrierOf([{ path: 'email', message: 'Taken' }]))
    await second
    expect(form.pending()).toBe(false)
    expect(form.fields.email.error()).toBe('Taken')
  })

  it('a reset during the validation stops the submit: onSubmit does not get the reset values', async () => {
    const onSubmit = vi.fn()
    const form = make({ onSubmit, validators: { email: () => settle().then(() => undefined) } })
    const submit = form.handleSubmit()
    form.reset()
    await submit
    expect(onSubmit).not.toHaveBeenCalled()
  })

  // [what the schema does once the form was reset]
  it.each<[string, () => Record<string, string>]>([
    ['finds errors', () => ({ email: 'Own', '': 'Whole' })],
    ['finds an error for no field', () => ({ other: 'Own' })],
    ['throws', () => {
      throw new Error('schema broke')
    }],
  ])('a schema that answers after the reset and %s leaves the form clean', async (_name, answer) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const start of ['handleSubmit', 'validate'] as const) {
      const form = make({ schema: async () => (await settle(), answer()) })
      const running = form[start]()
      form.reset()
      await running
      expect(errors(form)).toEqual([undefined, undefined])
      expect(form.error()).toBeUndefined()
      expect(formMessage(form, 'Failed')).toBeUndefined()
      expect(form.isValid()).toBe(true)
    }
  })

  it('that succeeds late does not make a newer submit a success, running or failed', async () => {
    const ends: ((value: unknown) => void)[] = []
    const form = make({ issues: fieldIssues(), onSubmit: () => new Promise((resolve) => ends.push(resolve)) as never })
    const old = form.handleSubmit()
    await settle()
    form.reset()
    const next = form.handleSubmit()
    await settle()
    ends[0]!(undefined)
    await old
    expect(form.isSubmitSuccessful()).toBe(false)
    expect(form.pending()).toBe(true)
    ends[1]!(carrierOf([{ path: 'email', message: 'Taken' }]))
    await next
    expect(form.isSubmitSuccessful()).toBe(false)

    const again = make({ issues: fieldIssues(), onSubmit: () => new Promise((resolve) => ends.push(resolve)) as never })
    const slow = again.handleSubmit()
    await settle()
    again.reset()
    const failed = again.handleSubmit()
    await settle()
    ends[3]!(carrierOf([{ path: 'email', message: 'Taken' }]))
    await failed
    ends[2]!(undefined)
    await slow
    expect(again.isSubmitSuccessful()).toBe(false)
  })

  it('reset() inside onSubmit, once the save succeeded, still ends as a success', async () => {
    const form = make({
      issues: fieldIssues(),
      onSubmit: async () => {
        await settle()
        form.reset()
      },
    })
    await form.handleSubmit()
    expect(form.isSubmitSuccessful()).toBe(true)
    expect(form.pending()).toBe(false)
  })
})

describe("the message of the form's own schema", () => {
  it('a rule about the whole form shows its own text, like one from the server, until the next submit', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    let ok = false
    const form = make({ schema: (() => (ok ? {} : { '': 'Passwords must match' })) as never })
    await form.handleSubmit()
    expect(formMessage(form, 'Failed')).toBe('Passwords must match')
    ok = true
    await form.handleSubmit()
    expect(formMessage(form, 'Failed')).toBeUndefined()
  })

  it('validate() starts over: one that passes leaves no message, one that fails has its own', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    let found: Record<string, string> = { '': 'Passwords must match' }
    const form = make({ schema: (() => found) as never })
    await form.handleSubmit()
    found = { '': 'Too similar' }
    await form.validate()
    expect(formMessage(form, 'Failed')).toBe('Too similar')
    found = {}
    expect(await form.validate()).toBe(true)
    expect(formMessage(form, 'Failed')).toBeUndefined()
    expect(form.error()).toBeUndefined()
  })

  it('a key the form has no field for is a mistake in the schema: the visitor gets the text for a failed submit', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const form = make({ schema: (() => ({ emial: 'Required' })) as never })
    await form.handleSubmit()
    expect(formMessage(form, 'Failed')).toBe('Failed')
  })
})
